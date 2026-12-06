package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"commerce-platform/backend/internal/auth"
	"commerce-platform/backend/internal/storefront"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestStorefrontPublishingIsolationAndPermissions(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	db, e := pgxpool.New(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	one := func(query string, args ...any) string {
		t.Helper()
		var id string
		if e := db.QueryRow(ctx, query, args...).Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	tokens := auth.NewTokenService(strings.Repeat("a", 32), strings.Repeat("b", 32), time.Hour, time.Hour)
	suffix := time.Now().UnixNano()
	actor := func(readOnly bool, designer bool) string {
		id := one(`INSERT INTO users(phone) VALUES($1) RETURNING id::text`, fmt.Sprintf("+987%09d", (time.Now().UnixNano())%1000000000))
		role := one(`INSERT INTO roles(code,title) VALUES($1,'Storefront test') RETURNING id::text`, fmt.Sprintf("sf-%d", time.Now().UnixNano()))
		permission := "content.write"
		if readOnly {
			permission = "content.read"
		}
		if _, e := db.Exec(ctx, `INSERT INTO role_permissions(role_id,permission_id) SELECT $1,id FROM permissions WHERE code IN ('content.read',$2)`, role, permission); e != nil {
			t.Fatal(e)
		}
		if _, e := db.Exec(ctx, `INSERT INTO user_roles(user_id,role_id) VALUES($1,$2)`, id, role); e != nil {
			t.Fatal(e)
		}
		if designer {
			if _, e := db.Exec(ctx, `INSERT INTO role_permissions(role_id,permission_id) SELECT $1,id FROM permissions WHERE code='settings.write'`, role); e != nil {
				t.Fatal(e)
			}
		}
		access, _, e := tokens.Pair(id, "customer")
		if e != nil {
			t.Fatal(e)
		}
		return access
	}
	editor, reader, designer := actor(false, false), actor(true, false), actor(false, true)
	server := &Server{db: db, tokens: tokens, permissions: auth.NewPermissionService(db), development: true}
	router := server.Router("https://shop.test")
	call := func(token, method, path string, body any) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(string(raw)))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}
	check := func(rec *httptest.ResponseRecorder, status int) {
		t.Helper()
		if rec.Code != status {
			t.Fatalf("status=%d want=%d body=%s", rec.Code, status, rec.Body)
		}
	}
	readTemplate := func(rec *httptest.ResponseRecorder) storefrontTemplate {
		t.Helper()
		var body struct{ Data storefrontTemplate }
		if e := json.Unmarshal(rec.Body.Bytes(), &body); e != nil {
			t.Fatal(e)
		}
		return body.Data
	}
	key := fmt.Sprintf("guide-%d", suffix)
	doc := storefront.Document{Version: 1, Theme: "reference", SEO: storefront.SEO{Title: "Published guide", Description: "Server rendered guide"}, Sections: []storefront.Section{{ID: "intro", Type: "hero", Settings: map[string]string{"title": "First public title", "text": "{{store.name}}"}}}}
	check(call("", "GET", "/admin/storefront/templates", nil), 401)
	check(call(reader, "POST", "/admin/storefront/templates", map[string]any{}), 403)
	check(call(editor, "POST", "/admin/storefront/templates", map[string]any{}), 403)
	created := call(designer, "POST", "/admin/storefront/templates", map[string]any{"kind": "page", "key": key, "name": "Test guide", "document": doc})
	check(created, 201)
	tpl := readTemplate(created)
	resolve := "/storefront/templates/resolve?kind=page&resource=" + key
	check(call("", "GET", resolve, nil), 404)
	check(call(designer, "POST", "/admin/storefront/templates", map[string]any{"kind": "page", "key": key, "name": "Duplicate", "document": doc}), 409)
	path := "/admin/storefront/templates/" + tpl.ID
	check(call(reader, "POST", path+"/publish", map[string]any{"revision": tpl.Revision}), 403)
	signed := call(reader, "POST", path+"/preview", nil)
	check(signed, 200)
	var preview struct {
		Data struct {
			Token string `json:"token"`
		}
	}
	json.Unmarshal(signed.Body.Bytes(), &preview)
	check(call("", "GET", "/storefront/previews/"+tpl.ID+"?token="+preview.Data.Token, nil), 200)
	check(call("", "GET", "/storefront/previews/"+tpl.ID+"?token="+preview.Data.Token+"x", nil), 404)
	check(call(editor, "POST", path+"/publish", map[string]any{"revision": tpl.Revision}), 200)
	published := call("", "GET", resolve, nil)
	check(published, 200)
	if !strings.Contains(published.Body.String(), "First public title") {
		t.Fatal("published content missing")
	}
	check(call(editor, "PUT", path, map[string]any{"revision": tpl.Revision, "document": doc}), 403)
	doc.Sections[0].Hidden = true
	check(call(editor, "PUT", path+"/content", map[string]any{"revision": tpl.Revision, "document": doc}), 422)
	doc.Sections[0].Hidden = false
	doc.Sections[0].Settings["title"] = "Unpublished title"
	saved := call(editor, "PUT", path+"/content", map[string]any{"revision": tpl.Revision, "document": doc})
	check(saved, 200)
	next := readTemplate(saved)
	check(call(editor, "PUT", path+"/content", map[string]any{"revision": tpl.Revision, "document": doc}), 409)
	check(call(editor, "POST", path+"/publish", map[string]any{"revision": tpl.Revision}), 409)
	check(call("", "GET", "/storefront/previews/"+tpl.ID+"?token="+preview.Data.Token, nil), 404)
	published = call("", "GET", resolve, nil)
	check(published, 200)
	if strings.Contains(published.Body.String(), "Unpublished title") {
		t.Fatal("draft leaked to public page")
	}
	check(call(editor, "POST", path+"/publish", map[string]any{"revision": next.Revision}), 200)
	published = call("", "GET", resolve, nil)
	if !strings.Contains(published.Body.String(), "Unpublished title") {
		t.Fatal("new publication missing")
	}
	releases := call(reader, "GET", path+"/releases", nil)
	check(releases, 200)
	var history struct {
		Data []struct {
			ID       string
			Revision int64
		}
	}
	json.Unmarshal(releases.Body.Bytes(), &history)
	if len(history.Data) != 2 {
		t.Fatalf("releases=%s", releases.Body)
	}
	restored := call(editor, "POST", path+"/restore", map[string]any{"revision": next.Revision, "release_id": history.Data[1].ID})
	check(restored, 200)
	next = readTemplate(restored)
	if next.Document.Sections[0].Settings["title"] != "First public title" {
		t.Fatal("restore did not recover old draft")
	}
	if !strings.Contains(call("", "GET", resolve, nil).Body.String(), "Unpublished title") {
		t.Fatal("restore changed publication before publish")
	}
	// Two editors cannot silently overwrite the same draft revision.
	var wg sync.WaitGroup
	codes := make(chan int, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			codes <- call(editor, "PUT", path+"/content", map[string]any{"revision": next.Revision, "document": next.Document}).Code
		}()
	}
	wg.Wait()
	close(codes)
	successes, conflicts := 0, 0
	for status := range codes {
		if status == 200 {
			successes++
		} else if status == 409 {
			conflicts++
		} else {
			t.Fatalf("concurrent status=%d", status)
		}
	}
	if successes != 1 || conflicts != 1 {
		t.Fatalf("success=%d conflict=%d", successes, conflicts)
	}
	check(call(reader, "GET", "/admin/storefront/assignments", nil), 200)
	latest := readTemplate(call(editor, "GET", path, nil))
	latest.Document.SEO.Noindex = true
	updated := call(editor, "PUT", path+"/content", map[string]any{"revision": latest.Revision, "document": latest.Document})
	check(updated, 200)
	latest = readTemplate(updated)
	check(call(editor, "POST", path+"/publish", map[string]any{"revision": latest.Revision}), 200)
	pages := call("", "GET", "/storefront/pages", nil)
	check(pages, 200)
	if strings.Contains(pages.Body.String(), key) {
		t.Fatal("noindex page included in sitemap source")
	}
	check(call("", "GET", "/storefront/index-policy", nil), 200)
	bad := doc
	bad.Theme = "unknown-code"
	check(call(editor, "PUT", path+"/content", map[string]any{"revision": next.Revision + 1, "document": bad}), 422)
}

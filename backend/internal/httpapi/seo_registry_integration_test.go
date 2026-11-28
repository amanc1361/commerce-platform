package httpapi

import (
	"commerce-platform/backend/internal/auth"
	"commerce-platform/backend/internal/catalog"
	"context"
	"encoding/json"
	"fmt"
	"github.com/jackc/pgx/v5/pgxpool"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestIndependentThemeSEOAndCommittedCache(t *testing.T) {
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
	one := func(sql string, args ...any) string {
		t.Helper()
		var out string
		if e := db.QueryRow(ctx, sql, args...).Scan(&out); e != nil {
			t.Fatal(e)
		}
		return out
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, e := db.Exec(ctx, sql, args...); e != nil {
			t.Fatal(e)
		}
	}
	tokens := auth.NewTokenService(strings.Repeat("q", 32), strings.Repeat("w", 32), time.Hour, time.Hour)
	actor := func(admin bool) string {
		id := one(`INSERT INTO users(username,password_hash)VALUES($1,'not-used-in-token-tests')RETURNING id::text`, fmt.Sprintf("seo-%d", time.Now().UnixNano()))
		if admin {
			exec(`INSERT INTO user_roles(user_id,role_id)SELECT $1,id FROM roles WHERE code='administrator'`, id)
		}
		token, _, e := tokens.Pair(id, "customer")
		if e != nil {
			t.Fatal(e)
		}
		return token
	}
	token, outsider := actor(true), actor(false)
	server := &Server{repo: catalog.NewRepository(db), db: db, tokens: tokens, permissions: auth.NewPermissionService(db), development: true}
	router := server.Router("https://store.test")
	call := func(token, method, path string, body any) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(body)
		r := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(string(raw)))
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		return w
	}
	check := func(w *httptest.ResponseRecorder, status int) {
		t.Helper()
		if w.Code != status {
			t.Fatalf("status %d wanted %d: %s", w.Code, status, w.Body)
		}
	}
	manifest := map[string]any{"id": "studio-test", "version": "1.0.0", "label": "External", "contract_version": 1, "inherits": "commerce:v1", "sections": []any{map[string]any{"type": "size-guide", "label": "Sizes", "kinds": []string{"product"}, "fields": []any{map[string]any{"key": "unit", "label": "Unit", "type": "select", "options": []string{"cm", "inch"}}}}}}
	check(call(outsider, "POST", "/admin/storefront/themes", manifest), 403)
	check(call(token, "POST", "/admin/storefront/themes", manifest), 200)
	check(call(token, "POST", "/admin/storefront/themes", manifest), 200)
	manifest["label"] = "Changed"
	check(call(token, "POST", "/admin/storefront/themes", manifest), 409)
	check(call("", "GET", "/storefront/themes/studio-test/1.0.0", nil), 200)
	suffix := fmt.Sprintf("seo-next-%d", time.Now().UnixNano())
	product := one(`INSERT INTO products(slug,name)VALUES($1,'SEO next product')RETURNING id::text`, suffix)
	revision := func() int64 {
		var n int64
		if e := db.QueryRow(ctx, `SELECT catalog_revision FROM storefront_state`).Scan(&n); e != nil {
			t.Fatal(e)
		}
		return n
	}
	before := revision()
	tx, e := db.Begin(ctx)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = tx.Exec(ctx, `UPDATE products SET name='Uncommitted' WHERE id=$1`, product); e != nil {
		t.Fatal(e)
	}
	if revision() != before {
		t.Fatal("cache changed before commit")
	}
	tx.Rollback(ctx)
	if revision() != before {
		t.Fatal("rollback invalidated cache")
	}
	tx, e = db.Begin(ctx)
	if e != nil {
		t.Fatal(e)
	}
	for i := 0; i < 3; i++ {
		if _, e = tx.Exec(ctx, `UPDATE products SET name=$2 WHERE id=$1`, product, fmt.Sprintf("SEO product %d", i)); e != nil {
			t.Fatal(e)
		}
	}
	if e = tx.Commit(ctx); e != nil {
		t.Fatal(e)
	}
	if revision() != before+1 {
		t.Fatal("expected once per committed transaction")
	}
	report := func() seoResource {
		w := call(token, "GET", "/admin/seo/report?kind=product&q="+suffix, nil)
		check(w, 200)
		var body struct{ Data struct{ Items []seoResource } }
		if e := json.Unmarshal(w.Body.Bytes(), &body); e != nil {
			t.Fatal(e)
		}
		if len(body.Data.Items) != 1 {
			t.Fatalf("report %s", w.Body)
		}
		return body.Data.Items[0]
	}
	preview := func(row seoResource, title string) string {
		w := call(token, "POST", "/admin/seo/preview", map[string]any{"kind": row.Kind, "items": []any{map[string]any{"id": row.ID, "fingerprint": row.Fingerprint, "after": seoValues{Title: title, Description: "SEO description"}}}})
		check(w, 200)
		var body struct{ Data struct{ ID string } }
		json.Unmarshal(w.Body.Bytes(), &body)
		return body.Data.ID
	}
	check(call(outsider, "GET", "/admin/seo/report", nil), 403)
	plan := preview(report(), "Updated title")
	check(call(outsider, "POST", "/admin/seo/plans/"+plan+"/apply", nil), 403)
	exec(`INSERT INTO seo_metadata(product_id,title)VALUES($1,'Concurrent change')`, product)
	check(call(token, "POST", "/admin/seo/plans/"+plan+"/apply", nil), 409)
	if report().SEO.Title != "Concurrent change" {
		t.Fatal("stale plan overwrote change")
	}
	plan = preview(report(), "Safe title")
	check(call(token, "POST", "/admin/seo/plans/"+plan+"/apply", nil), 200)
	check(call(token, "POST", "/admin/seo/plans/"+plan+"/apply", nil), 200)
	if report().SEO.Title != "Safe title" {
		t.Fatal("SEO not persisted")
	}
	parent := one(`INSERT INTO categories(slug,name)VALUES($1,'Parent')RETURNING id::text`, suffix+"parent")
	child := one(`INSERT INTO categories(slug,name,parent_id)VALUES($1,'Child',$2)RETURNING id::text`, suffix+"child", parent)
	exec(`UPDATE products SET primary_category_id=$2 WHERE id=$1`, product, child)
	document := map[string]any{"version": 1, "theme": "studio-test", "theme_version": "1.0.0", "seo": map[string]any{"title": "", "description": ""}, "sections": []any{map[string]any{"id": "main", "type": "product-main", "settings": map[string]string{}}, map[string]any{"id": "sizes", "type": "size-guide", "settings": map[string]string{"unit": "cm"}}}}
	w := call(token, "POST", "/admin/storefront/templates", map[string]any{"kind": "product", "key": suffix, "name": "Category product", "document": document})
	check(w, 201)
	var made struct{ Data storefrontTemplate }
	json.Unmarshal(w.Body.Bytes(), &made)
	check(call(token, "POST", "/admin/storefront/templates/"+made.Data.ID+"/publish", map[string]any{"revision": made.Data.Revision}), 200)
	check(call(token, "PUT", "/admin/storefront/rules", map[string]any{"category_id": parent, "template_id": made.Data.ID, "include_descendants": true, "priority": 50}), 200)
	resolved := one(`SELECT storefront_template_for('product',$1)::text`, suffix)
	if resolved != made.Data.ID {
		t.Fatal("ancestor rule not resolved")
	}
	check(call(token, "PUT", "/admin/storefront/rules", map[string]any{"category_id": parent, "template_id": made.Data.ID, "include_descendants": false, "priority": 50}), 200)
	if one(`SELECT COALESCE(storefront_template_for('product',$1)::text,'')`, suffix) == made.Data.ID {
		t.Fatal("descendants=false ignored")
	}
	w = call(token, "GET", "/admin/seo/report?kind=category&q="+suffix+"child", nil)
	check(w, 200)
	var categoryReport struct{ Data struct{ Items []seoResource } }
	if e := json.Unmarshal(w.Body.Bytes(), &categoryReport); e != nil {
		t.Fatal(e)
	}
	if len(categoryReport.Data.Items) != 1 {
		t.Fatalf("category report %s", w.Body)
	}
	categoryPlan := preview(categoryReport.Data.Items[0], "Category SEO title")
	check(call(token, "POST", "/admin/seo/plans/"+categoryPlan+"/apply", nil), 200)
	categories := call("", "GET", "/categories", nil)
	check(categories, 200)
	var categoryResult struct{ Data []catalog.Category }
	if e := json.Unmarshal(categories.Body.Bytes(), &categoryResult); e != nil {
		t.Fatal(e)
	}
	found := false
	for _, category := range categoryResult.Data {
		if category.ID == child {
			found = true
			if category.SEO.Title != "Category SEO title" {
				t.Fatalf("category SEO not public: %+v", category.SEO)
			}
		}
	}
	if !found {
		t.Fatal("public category missing")
	}

	other := one(`INSERT INTO products(slug,name)VALUES($1,'Related fixture')RETURNING id::text`, suffix+"related")
	before = revision()
	exec(`INSERT INTO related_products(product_id,related_product_id,relation_type)VALUES($1,$2,'accessory')`, product, other)
	if revision() != before+1 {
		t.Fatal("related product change did not invalidate public catalog")
	}

}

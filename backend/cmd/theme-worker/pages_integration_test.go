package main

import (
	"commerce-platform/backend/internal/storefront"
	"encoding/json"
	"fmt"
	"github.com/jackc/pgx/v5/pgxpool"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestPageActivationAndRollback(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	var err error
	db, err = pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	guideKey := fmt.Sprintf("worker-guide-%d", time.Now().UnixNano())
	var actor string
	if err = db.QueryRow(ctx, "INSERT INTO users(phone) VALUES($1) RETURNING id::text", fmt.Sprintf("+98%d", time.Now().UnixNano()%10000000000)).Scan(&actor); err != nil {
		t.Fatal(err)
	}
	var homeID string
	var original storefront.Document
	if err = db.QueryRow(ctx, "SELECT id::text,draft FROM storefront_templates WHERE kind='home' AND key='default'").Scan(&homeID, &original); err != nil {
		t.Fatal(err)
	}
	original.Sections[0].Settings["title"] = "Public merchant title"
	exec("INSERT INTO storefront_releases(template_id,draft_revision,document,actor_id) SELECT id,revision+1,$2,$3 FROM storefront_templates WHERE id=$1", homeID, original, actor)
	exec("UPDATE storefront_templates SET published_release_id=(SELECT id FROM storefront_releases WHERE template_id=$1 AND draft_revision=revision+1),revision=revision+1 WHERE id=$1", homeID)
	privateRaw, _ := json.Marshal(original)
	var privateDraft storefront.Document
	_ = json.Unmarshal(privateRaw, &privateDraft)
	privateDraft.Sections[0].Settings["title"] = "Private draft title"
	exec("UPDATE storefront_templates SET draft=$2,revision=revision+1 WHERE id=$1", homeID, privateDraft)
	m := storefront.Manifest{ID: fmt.Sprintf("pages-test-%d", time.Now().UnixNano()), Version: "2.0.0", Label: "Pages", ContractVersion: 1, Inherits: "commerce:v1", Sections: []storefront.Definition{}}
	onlyDraft := storefront.Document{Version: 1, Theme: "reference", Sections: []storefront.Section{{ID: "copy", Type: "text", Settings: map[string]string{"title": "Unpublished only"}}}}
	var onlyID string
	if err = db.QueryRow(ctx, `INSERT INTO storefront_templates(kind,key,name,draft) VALUES('page',$1,'Private',$2) RETURNING id::text`, guideKey+"-private", onlyDraft).Scan(&onlyID); err != nil {
		t.Fatal(err)
	}
	assertPrivate := func(theme string) {
		t.Helper()
		var safe bool
		err := db.QueryRow(ctx, `SELECT published_release_id IS NULL AND draft->>'theme'=$2 AND draft#>>'{sections,0,settings,title}'='Unpublished only' AND NOT EXISTS (SELECT 1 FROM storefront_releases WHERE template_id=$1) FROM storefront_templates WHERE id=$1`, onlyID, theme).Scan(&safe)
		if err != nil || !safe {
			t.Fatal("unpublished page changed visibility or lost content", err)
		}
	}
	home := original
	home.Theme = m.ID
	home.ThemeVersion = m.Version
	guide := storefront.Document{Version: 1, Theme: m.ID, ThemeVersion: m.Version, SEO: storefront.SEO{}, Sections: []storefront.Section{{ID: "copy", Type: "text", Settings: map[string]string{"title": "New guide"}}}}
	definitions := []storefront.PageDefinition{{Kind: "home", Key: "default", Name: "Home", Document: home}, {Kind: "page", Key: guideKey, Name: "Guide", Document: guide}}
	pkg := descriptor{Image: "registry.example.com/shop:2.0.0", Digest: "sha256:" + strings.Repeat("a", 64), Pages: definitions}
	var id string
	if err = db.QueryRow(ctx, "INSERT INTO storefront_theme_imports(package,manifest,actor,state) VALUES($1,$2,$3,'ready') RETURNING id::text", pkg, m, actor).Scan(&id); err != nil {
		t.Fatal(err)
	}
	runtime := runtimeManifest{Features: []string{"scoped-preview-v1"}, Manifest: m, Pages: definitions, Themes: []string{"reference", m.ID}, Versions: map[string]string{"reference": "1.0.0", m.ID: m.Version}}
	for _, d := range m.Definitions() {
		runtime.Sections = append(runtime.Sections, d.Type)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/commerce/manifest" {
			_ = json.NewEncoder(w).Encode(runtime)
		} else {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte("<!doctype html><html><body>Fixture page</body></html>"))
		}
	}))
	defer server.Close()
	t.Setenv("PUBLIC_URL", server.URL)
	dir := t.TempDir()
	cwd, _ := os.Getwd()
	if err = os.Chdir(dir); err != nil {
		t.Fatal(err)
	}
	defer os.Chdir(cwd)
	if err = os.MkdirAll(".store/theme-"+id, 0700); err != nil {
		t.Fatal(err)
	}
	for _, file := range []string{"store.lock.env", ".store/active"} {
		if err = os.WriteFile(file, []byte("STOREFRONT_IMAGE=registry.example.com/old:1.0.0\n"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err = os.WriteFile("compose.storefront.yaml", []byte(`{"services":{"storefront":{"image":"registry.example.com/old:1.0.0","environment":{}}}}`), 0600); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(".store/trusted-theme-images", []byte("repository:registry.example.com/shop"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = save(filepath.Join(".store", "theme-"+id, "candidate-pages.json"), definitions); err != nil {
		t.Fatal(err)
	}
	oldRun := run
	defer func() { run = oldRun }()
	run = func(args ...string) (string, error) {
		if args[0] == "port" {
			return "127.0.0.1:" + strings.TrimPrefix(server.URL, "http://127.0.0.1:"), nil
		}
		all := strings.Join(args, " ")
		if strings.Contains(all, "ps -q") {
			return "storefront", nil
		}
		if strings.Contains(all, "config --images") {
			return "registry.example.com/old:1.0.0", nil
		}
		if args[0] == "inspect" || args[0] == "image" {
			return "sha256:old", nil
		}
		if args[0] == "compose" || args[0] == "rm" {
			return "", nil
		}
		return "", fmt.Errorf("unexpected Docker call: %v", args)
	}
	j := job{id: id, actor: actor, action: "activate", pkg: pkg, manifest: m, scope: []string{"home", "page:" + guideKey, onlyID}}
	if err = save(filepath.Join(".store", "theme-"+id, "candidate-selection.json"), previewSelection{Scope: j.scope, Templates: []previewTemplate{}}); err != nil {
		t.Fatal(err)
	}
	exec("UPDATE storefront_theme_imports SET operation='activate',scope=$2 WHERE id=$1", id, j.scope)
	if err = switchTheme(j); err != nil {
		t.Fatal(err)
	}
	assertPrivate(m.ID)
	var count int
	var theme string
	if err = db.QueryRow(ctx, "SELECT count(*) FROM storefront_templates WHERE kind='page' AND key=$1 AND published_release_id IS NOT NULL", guideKey).Scan(&count); err != nil || count != 1 {
		t.Fatal("new page missing", err)
	}
	if err = db.QueryRow(ctx, "SELECT draft->>'theme' FROM storefront_templates WHERE id=$1", homeID).Scan(&theme); err != nil || theme != m.ID {
		t.Fatal("upgrade failed", err)
	}
	var draftTitle, publishedTitle string
	if err = db.QueryRow(ctx, `SELECT t.draft#>>'{sections,0,settings,title}',r.document#>>'{sections,0,settings,title}' FROM storefront_templates t JOIN storefront_releases r ON r.id=t.published_release_id WHERE t.id=$1`, homeID).Scan(&draftTitle, &publishedTitle); err != nil {
		t.Fatal(err)
	}
	if draftTitle != "Private draft title" || publishedTitle != "Public merchant title" {
		t.Fatal("private draft leaked into published page")
	}
	var activatedDraft json.RawMessage
	if err = db.QueryRow(ctx, "SELECT draft FROM storefront_templates WHERE id=$1", homeID).Scan(&activatedDraft); err != nil {
		t.Fatal(err)
	}
	exec(`UPDATE storefront_templates SET draft=jsonb_set(draft,'{seo,title}','"edited after activation"') WHERE id=$1`, homeID)
	j.action = "rollback"
	exec("UPDATE storefront_theme_imports SET operation='rollback' WHERE id=$1", id)
	if err = switchTheme(j); err == nil {
		t.Fatal("rollback overwrote newer merchant content")
	}
	var kept json.RawMessage
	if err = db.QueryRow(ctx, "SELECT draft FROM storefront_templates WHERE id=$1", homeID).Scan(&kept); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(kept), "edited after activation") {
		t.Fatal("conflicting merchant edit was changed")
	}
	exec("UPDATE storefront_templates SET draft=$2 WHERE id=$1", homeID, activatedDraft)
	// Reproduce a process stopped after writing deployment files but before SQL commit.
	// The pending journal holds the still-active deployment and must be restored first.
	prior, err := snapshot()
	if err != nil {
		t.Fatal(err)
	}
	journal := filepath.Join(".store", "theme-"+id, "rollback-pending")
	if err = save(journal, prior); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile("store.lock.env", []byte("INTERRUPTED=1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	j.action = "rollback"
	workingRun := run
	run = func(args ...string) (string, error) {
		if args[0] == "compose" {
			return "", fmt.Errorf("fixture: deployment unavailable")
		}
		return workingRun(args...)
	}
	if err = switchTheme(j); err != errRecovery {
		t.Fatal("failed recovery must remain retryable", err)
	}
	if _, err = os.Stat(journal); err != nil {
		t.Fatal("pending journal lost after failed recovery", err)
	}
	var afterFailedRecovery json.RawMessage
	if err = db.QueryRow(ctx, "SELECT draft FROM storefront_templates WHERE id=$1", homeID).Scan(&afterFailedRecovery); err != nil {
		t.Fatal(err)
	}
	if string(afterFailedRecovery) != string(activatedDraft) {
		t.Fatal("database changed before recovery succeeded")
	}
	run = workingRun
	if err = switchTheme(j); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, "SELECT count(*) FROM storefront_templates WHERE kind='page' AND key=$1", guideKey).Scan(&count); err != nil || count != 0 {
		t.Fatal("new page not rolled back", err)
	}
	if _, err = os.Stat(journal); !os.IsNotExist(err) {
		t.Fatal("recovered journal was not cleared", err)
	}
	if lock, err := os.ReadFile("store.lock.env"); err != nil || strings.Contains(string(lock), "INTERRUPTED") {
		t.Fatal("interrupted deployment file remained", err)
	}
	assertPrivate("reference")
	if err = db.QueryRow(ctx, "SELECT draft->>'theme' FROM storefront_templates WHERE id=$1", homeID).Scan(&theme); err != nil || theme != original.Theme {
		t.Fatal("previous theme not restored", err)
	}
}

func TestInstalledThemeVersions(t *testing.T) {
	r := runtimeManifest{Themes: []string{"reference", "missing"}, Versions: map[string]string{"reference": "1.0.0", "unused": "2.0.0"}}
	if got := r.installedVersions(); len(got) != 1 || got["reference"] != "1.0.0" {
		t.Fatal(got)
	}
}

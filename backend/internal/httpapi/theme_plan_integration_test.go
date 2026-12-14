package httpapi

import (
	"commerce-platform/backend/internal/storefront"
	"context"
	"encoding/json"
	"fmt"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"net/http/httptest"
	"os"
	"testing"
	"time"
)

func TestPagePlanPostgreSQL(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	pool, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var actor, id string
	if err = pool.QueryRow(context.Background(), "INSERT INTO users(phone) VALUES($1) RETURNING id::text", fmt.Sprintf("+97%d", time.Now().UnixNano()%10000000000)).Scan(&actor); err != nil {
		t.Fatal(err)
	}
	m := storefront.Manifest{ID: fmt.Sprintf("plan-%d", time.Now().UnixNano()), Version: "1.0.0", Label: "Plan", ContractVersion: 1, Inherits: "commerce:v1", Sections: []storefront.Definition{}}
	document := storefront.Document{Version: 1, Theme: m.ID, ThemeVersion: m.Version, SEO: storefront.SEO{}, Sections: []storefront.Section{{ID: "new-copy", Type: "text", Settings: map[string]string{"title": "About"}}}}
	pkg := themePackage{ID: m.ID, Version: m.Version, Pages: []storefront.PageDefinition{{Kind: "page", Key: "plan-about", Name: "About", Document: document}, {Kind: "home", Key: "default", Name: "Home", Document: document}}}
	if err = pool.QueryRow(context.Background(), "INSERT INTO storefront_theme_imports(package,manifest,actor) VALUES($1,$2,$3) RETURNING id::text", pkg, m, actor).Scan(&id); err != nil {
		t.Fatal(err)
	}
	server := Server{db: pool}
	req := httptest.NewRequest("GET", "/plan", nil)
	routes := chi.NewRouteContext()
	routes.URLParams.Add("id", id)
	req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, routes))
	result := httptest.NewRecorder()
	server.themeImportPlan(result, req)
	if result.Code != 200 {
		t.Fatal(result.Code, result.Body.String())
	}
	var body struct{ Data []themePlanPage }
	if err = json.Unmarshal(result.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	foundNew, foundConflict := false, false
	for _, p := range body.Data {
		if p.Scope == "page:plan-about" {
			foundNew = p.New && p.Compatible
		}
		if p.Scope == "home" {
			foundConflict = !p.Compatible
		}
	}
	for _, page := range body.Data {
		if page.Required {
			t.Fatal("unknown preview marked required", page)
		}
	}
	for _, versions := range []string{`{"reference":"1.0.0"}`, `{"reference":"2.0.0"}`, `{}`} {
		if _, err = pool.Exec(req.Context(), "UPDATE storefront_theme_imports SET state='ready',preview_versions=$2::jsonb WHERE id=$1", id, versions); err != nil {
			t.Fatal(err)
		}
		pages, err := server.planThemePages(req.Context(), id)
		if err != nil {
			t.Fatal(err)
		}
		for _, page := range pages {
			if page.New && page.Required {
				t.Fatal("new page marked mandatory")
			}
			if page.Scope == "home" && page.Required != (versions != `{"reference":"1.0.0"}`) {
				t.Fatal(versions, page)
			}
		}
	}
	if !foundNew || !foundConflict {
		t.Fatal(body.Data)
	}
}

func TestThemeSelection(t *testing.T) {
	pages := []themePlanPage{{Scope: "home", Name: "خانه", Required: true, Compatible: true}, {Scope: "product", Compatible: true}, {Scope: "category", Compatible: false}}
	for _, scope := range [][]string{{"product"}, {"home", "category"}, {"home", "missing"}} {
		if validateThemeSelection(pages, scope) == nil {
			t.Errorf("accepted %v", scope)
		}
	}
	if err := validateThemeSelection(pages, []string{"home"}); err != nil {
		t.Fatal(err)
	}
	pages[2].Required = true
	if validateThemeSelection(pages, []string{"home"}) == nil {
		t.Fatal("mandatory conflict ignored")
	}
}

func TestThemePlanPublishedVersion(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	m := storefront.Manifest{ID: fmt.Sprintf("preview-%d", time.Now().UnixNano()), Version: "1.0.0", Label: "Preview", ContractVersion: 1, Inherits: "commerce:v1"}
	var id, page string
	err = pool.QueryRow(ctx, `WITH actor AS (INSERT INTO users(phone) VALUES($1) RETURNING id)
 INSERT INTO storefront_theme_imports(package,manifest,actor,state,preview_versions)
 SELECT $2,$3,id,'ready','{"reference":"1.0.0"}' FROM actor RETURNING id::text`,
		fmt.Sprintf("+97%d", time.Now().UnixNano()%10000000000), themePackage{ID: m.ID, Version: m.Version}, m).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	err = pool.QueryRow(ctx, `INSERT INTO storefront_templates(kind,key,name,draft)
 SELECT 'category',$1,'test',draft FROM storefront_templates WHERE kind='category' AND key='default' RETURNING id::text`, m.ID).Scan(&page)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		for _, sql := range []string{"UPDATE storefront_templates SET published_release_id=NULL WHERE id=$1", "DELETE FROM storefront_releases WHERE template_id=$1", "DELETE FROM storefront_templates WHERE id=$1"} {
			if _, err := pool.Exec(ctx, sql, page); err != nil {
				t.Error(err)
			}
		}
	}()
	_, err = pool.Exec(ctx, `WITH published AS (INSERT INTO storefront_releases(template_id,draft_revision,document)
 SELECT id,revision,jsonb_set(draft,'{theme}','"previous"') FROM storefront_templates WHERE id=$1 RETURNING id)
 UPDATE storefront_templates SET published_release_id=published.id FROM published WHERE storefront_templates.id=$1`, page)
	if err != nil {
		t.Fatal(err)
	}
	server := Server{db: pool}
	for _, required := range []bool{true, false} {
		if !required {
			if _, err = pool.Exec(ctx, `UPDATE storefront_theme_imports SET preview_versions=preview_versions||'{"previous":"1.0.0"}' WHERE id=$1`, id); err != nil {
				t.Fatal(err)
			}
		}
		plans, err := server.planThemePages(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		found := false
		for _, plan := range plans {
			if plan.Scope == page {
				found = true
				if plan.Required != required {
					t.Fatal(plan)
				}
			}
		}
		if !found {
			t.Fatal("missing test page")
		}
	}
}

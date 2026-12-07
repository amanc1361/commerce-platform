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
	if !foundNew || !foundConflict {
		t.Fatal(body.Data)
	}
}

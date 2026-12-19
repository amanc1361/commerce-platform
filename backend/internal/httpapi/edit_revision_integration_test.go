package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"commerce-platform/backend/internal/catalog"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAdminStaleEditsAreRejected(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	server := &Server{db: db, catalogAdmin: catalog.NewAdminService(db)}
	router := chi.NewRouter()
	router.Patch("/products/{id}", server.adminUpdateProductDetails)
	router.Put("/products/{id}/seo", server.adminUpdateProductSEO)
	router.Put("/profile", server.updateStoreProfile)
	var id string
	if err = db.QueryRow(ctx, `INSERT INTO products(slug,name) VALUES($1,'Initial') RETURNING id::text`, fmt.Sprintf("revision-%d", time.Now().UnixNano())).Scan(&id); err != nil {
		t.Fatal(err)
	}
	var revision int64
	if err = db.QueryRow(ctx, `SELECT COALESCE((SELECT revision FROM store_profile WHERE singleton),0)`).Scan(&revision); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		method, path string
		body         map[string]any
	}{
		{"PATCH", "/products/" + id, map[string]any{"name": "First editor", "slug": "revision-edited-" + id, "state": "draft", "revision": 0}},
		{"PUT", "/products/" + id + "/seo", map[string]any{"title": "First editor", "revision": 0}},
		{"PUT", "/profile", map[string]any{"name": "First editor", "revision": revision}},
	}
	for _, tc := range cases {
		t.Run(tc.path, func(t *testing.T) {
			for i, want := range []int{200, 409, 428} {
				if i == 2 {
					delete(tc.body, "revision")
				}
				body, _ := json.Marshal(tc.body)
				response := httptest.NewRecorder()
				router.ServeHTTP(response, httptest.NewRequest(tc.method, tc.path, bytes.NewReader(body)))
				if response.Code != want {
					t.Fatalf("attempt %d: status=%d want=%d body=%s", i, response.Code, want, response.Body)
				}
			}
		})
	}
}

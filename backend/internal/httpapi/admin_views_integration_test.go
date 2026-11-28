package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"commerce-platform/backend/internal/auth"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestSavedViewsArePrivateAndPermissionChecked(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var role, userA, userB string
	suffix := time.Now().UnixNano()
	if err = db.QueryRow(ctx, "INSERT INTO roles(code,title) VALUES($1,'View test') RETURNING id::text", fmt.Sprintf("views-%d", suffix)).Scan(&role); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, "INSERT INTO role_permissions(role_id,permission_id) SELECT $1,id FROM permissions WHERE code='catalog.read'", role); err != nil {
		t.Fatal(err)
	}
	for i, dest := range []*string{&userA, &userB} {
		if err = db.QueryRow(ctx, "INSERT INTO users(phone) VALUES($1) RETURNING id::text", fmt.Sprintf("+985%09d", (suffix+int64(i))%1_000_000_000)).Scan(dest); err != nil {
			t.Fatal(err)
		}
		if _, err = db.Exec(ctx, "INSERT INTO user_roles(user_id,role_id) VALUES($1,$2)", *dest, role); err != nil {
			t.Fatal(err)
		}
	}
	server := &Server{db: db, permissions: auth.NewPermissionService(db)}
	router := chi.NewRouter()
	router.Get("/views/{section}", server.adminSavedViews)
	router.Post("/views/{section}", server.adminSavedViews)
	router.Delete("/views/{section}/{id}", server.adminSavedViews)
	request := func(user, method, path, body string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req = req.WithContext(context.WithValue(req.Context(), authContextKey{}, auth.Claims{UserID: user}))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}
	saved := request(userA, http.MethodPost, "/views/inventory", `{"name":"کم‌موجودی","filters":{"low_stock":"true"}}`)
	if saved.Code != 200 {
		t.Fatalf("save status=%d body=%s", saved.Code, saved.Body)
	}
	var result struct{ Data struct{ ID string } }
	if err = json.Unmarshal(saved.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	other := request(userB, http.MethodGet, "/views/inventory", "")
	if other.Code != 200 || !strings.Contains(other.Body.String(), `"data":[]`) {
		t.Fatalf("other user saw view: %s", other.Body)
	}
	own := request(userA, http.MethodGet, "/views/inventory", "")
	if own.Code != 200 || !strings.Contains(own.Body.String(), result.Data.ID) {
		t.Fatalf("own view missing: %s", own.Body)
	}
	if rec := request(userB, http.MethodDelete, "/views/inventory/"+result.Data.ID, ""); rec.Code != 404 {
		t.Fatalf("other user delete=%d", rec.Code)
	}
	if rec := request(userA, http.MethodPost, "/views/inventory", `{"name":"bad","filters":{"unknown":"true"}}`); rec.Code != 422 {
		t.Fatalf("invalid filter status=%d", rec.Code)
	}
	if rec := request(userA, http.MethodPost, "/views/inventory", `{"name":"missing filters"}`); rec.Code != 422 {
		t.Fatalf("missing filter status=%d", rec.Code)
	}
	if rec := request(userA, http.MethodGet, "/views/orders", ""); rec.Code != 403 {
		t.Fatalf("missing orders permission status=%d", rec.Code)
	}
	if _, err = db.Exec(ctx, "DELETE FROM user_roles WHERE user_id=$1", userA); err != nil {
		t.Fatal(err)
	}
	if rec := request(userA, http.MethodGet, "/views/inventory", ""); rec.Code != 403 {
		t.Fatalf("revoked permission status=%d", rec.Code)
	}
}

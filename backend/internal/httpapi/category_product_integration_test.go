package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/go-chi/chi/v5"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"commerce-platform/backend/internal/auth"
	"commerce-platform/backend/internal/catalog"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestCreateWithCategoryValues(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	id := func(query string, args ...any) string {
		t.Helper()
		var result string
		if err := db.QueryRow(ctx, query, args...).Scan(&result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	actor := id("INSERT INTO users(phone) VALUES($1) RETURNING id", fmt.Sprintf("+98%010d", time.Now().UnixNano()%10000000000))
	ctx = context.WithValue(ctx, authContextKey{}, auth.Claims{UserID: actor})
	category := id("INSERT INTO categories(name,slug) VALUES('sample',gen_random_uuid()::text) RETURNING id")
	capacity := id("INSERT INTO attributes(name,code,data_type) VALUES('capacity',gen_random_uuid()::text,'number') RETURNING id")
	battery := id("INSERT INTO attributes(name,code,data_type) VALUES('battery',gen_random_uuid()::text,'boolean') RETURNING id")
	if _, err = db.Exec(ctx, "INSERT INTO category_attributes(category_id,attribute_id) VALUES ($1,$2),($1,$3)", category, capacity, battery); err != nil {
		t.Fatal(err)
	}
	s := Server{db: db}
	post := func(value string, want int) {
		t.Helper()
		body := fmt.Sprintf(`{"name":"Sample","slug":"item-%s","sku":"sku-%s","category_id":"%s","price_rial":12345,"attributes":[{"attribute_id":"%s","number_value":2.5},{"attribute_id":"%s",%s}]}`, category, category, category, capacity, battery, value)
		req := httptest.NewRequest("POST", "/products", strings.NewReader(body)).WithContext(ctx)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		s.adminCreateProduct(w, req)
		if w.Code != want {
			t.Fatalf("%d: %s", w.Code, w.Body.String())
		}
	}
	post(`"text_value":"invalid"`, 422)
	post(`"bool_value":false`, 201)
	productID := id("SELECT id FROM products WHERE slug=$1", "item-"+category)
	product, err := catalog.NewAdminService(db).Product(ctx, productID)
	if err != nil {
		t.Fatal(err)
	}
	if len(product.Attributes) != 2 || len(product.Variants) != 1 {
		t.Fatalf("incomplete product: %+v", product)
	}
	for _, v := range product.Attributes {
		if v.AttributeID == battery && (v.BoolValue == nil || *v.BoolValue) {
			t.Fatal("false lost")
		}
		if v.AttributeID == capacity && (v.NumberValue == nil || *v.NumberValue != 2.5) {
			t.Fatal("number lost")
		}
	}
	service := catalog.NewAdminService(db)
	if _, err = db.Exec(ctx, "UPDATE category_attributes SET required=true WHERE category_id=$1", category); err != nil {
		t.Fatal(err)
	}
	input := catalog.ProductUpdate{Name: "Sample", Slug: "item-" + category, State: "active", PrimaryCategoryID: &category}
	if err = service.SetProductAttributes(ctx, productID, nil); err != nil {
		t.Fatal(err)
	}
	if err = service.UpdateProduct(ctx, productID, input); !errors.Is(err, catalog.ErrMissingFeatures) {
		t.Fatalf("missing features: %v", err)
	}
	if err = service.SetProductAttributes(ctx, productID, product.Attributes); err != nil {
		t.Fatal(err)
	}
	if err = service.UpdateProduct(ctx, productID, input); err != nil {
		t.Fatal(err)
	}
	if err = service.SetProductAttributes(ctx, productID, nil); !errors.Is(err, catalog.ErrMissingFeatures) {
		t.Fatalf("removed required: %v", err)
	}

}

func TestPresetAdditive(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	s := Server{db: db}
	router := chi.NewRouter()
	router.Post("/categories/{id}/presets", s.addCategoryPreset)
	for _, preset := range categoryPresets {
		var category string
		if err := db.QueryRow(ctx, "INSERT INTO categories(name,slug) VALUES($1,gen_random_uuid()::text) RETURNING id", preset.Name).Scan(&category); err != nil {
			t.Fatal(err)
		}
		codes := []string{}
		for _, f := range preset.Fields {
			codes = append(codes, f.Code)
		}
		post := func(fields []string, want int) {
			t.Helper()
			payload, _ := json.Marshal(map[string]any{"preset": preset.ID, "codes": fields})
			req := httptest.NewRequest("POST", "/categories/"+category+"/presets", bytes.NewReader(payload))
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			if rec.Code != want {
				t.Fatalf("%s: %d %s", preset.ID, rec.Code, rec.Body.String())
			}
		}
		post(codes[:1], 200)
		if _, err := db.Exec(ctx, "UPDATE category_attributes SET required=true WHERE category_id=$1", category); err != nil {
			t.Fatal(err)
		}
		post(codes, 200)
		post(codes, 200)
		post([]string{"unknown"}, 422)
		var count, required int
		if err := db.QueryRow(ctx, "SELECT count(*),count(*) FILTER (WHERE required) FROM category_attributes WHERE category_id=$1", category).Scan(&count, &required); err != nil || count != len(codes) || required != 1 {
			t.Fatalf("%s: %d %d %v", preset.ID, count, required, err)
		}
	}
}

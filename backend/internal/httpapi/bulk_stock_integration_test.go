package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestBulkStockExactPackagePrice(t *testing.T) {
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
	var id string
	if err = db.QueryRow(ctx, `WITH p AS (INSERT INTO products(slug,name) VALUES(gen_random_uuid()::text,'Weighted test') RETURNING id)
 INSERT INTO product_variants(product_id,sku,title) SELECT id,gen_random_uuid()::text,'250g' FROM p RETURNING id::text`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	server := &Server{db: db}
	router := chi.NewRouter()
	router.Put("/{id}", server.bulkStock)
	router.Get("/{id}", server.bulkStock)
	check := func(method string, price, previous, previousPrice, grams, status int) {
		t.Helper()
		body := fmt.Sprintf(`{"step":250,"price_per_kg":%d,"grams":%d,"previous":%d,"previous_price":%d}`, price, grams, previous, previousPrice)
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, "/"+id, strings.NewReader(body)))
		if w.Code != status {
			t.Fatalf("status=%d body=%s", w.Code, w.Body)
		}
		if status != 200 {
			return
		}
		var result struct {
			Data struct{ Price, Step, Grams int }
		}
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		if result.Data.Price != 251 || result.Data.Step != 250 || result.Data.Grams != 1000 {
			t.Fatalf("unexpected package %+v", result.Data)
		}
	}
	check("PUT", 1001, 0, 0, 1000, 422)
	check("PUT", 1004, 0, 0, 1000, 200)
	check("PUT", 2000, 0, 251, 1000, 409)
	check("PUT", 2000, 1000, 250, 2000, 409)
	check("PUT", 1004, 1000, 251, 1000, 200)
	check("GET", 0, 0, 0, 0, 200)
	var history int
	if err = db.QueryRow(ctx, "SELECT count(*) FROM price_history WHERE variant_id=$1", id).Scan(&history); err != nil || history != 1 {
		t.Fatalf("history=%d err=%v", history, err)
	}
	var units int
	if err := db.QueryRow(ctx, "SELECT on_hand FROM inventory WHERE variant_id=$1", id).Scan(&units); err != nil || units != 4 {
		t.Fatalf("units=%d err=%v", units, err)
	}
}

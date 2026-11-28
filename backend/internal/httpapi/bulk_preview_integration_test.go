package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestBulkPreviewAndAtomicPriceValidation(t *testing.T) {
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
	var product string
	if err = db.QueryRow(ctx, "INSERT INTO products(slug,name) VALUES($1,'Bulk preview test') RETURNING id::text", fmt.Sprintf("bulk-preview-%d", time.Now().UnixNano())).Scan(&product); err != nil {
		t.Fatal(err)
	}
	ids := []string{}
	for i := 0; i < 2; i++ {
		var id string
		if err = db.QueryRow(ctx, "INSERT INTO product_variants(product_id,sku,title) VALUES($1,gen_random_uuid()::text,'Default') RETURNING id::text", product).Scan(&id); err != nil {
			t.Fatal(err)
		}
		if _, err = db.Exec(ctx, "INSERT INTO variant_prices(variant_id,price_rial,compare_at_rial) VALUES($1,1000,$2)", id, 2000+i*1000); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, id)
	}
	server := &Server{db: db}
	router := chi.NewRouter()
	router.Get("/bulk/preview", server.previewBulkCatalog)
	router.Post("/bulk", server.bulkCatalog)
	preview := httptest.NewRecorder()
	router.ServeHTTP(preview, httptest.NewRequest("GET", "/bulk/preview?ids="+strings.Join(ids, ",")+"&price_rial=2500", nil))
	if preview.Code != 200 {
		t.Fatalf("preview status=%d body=%s", preview.Code, preview.Body)
	}
	var result struct{ Data []bulkPreviewRow }
	if err = json.Unmarshal(preview.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	blocked := 0
	for _, row := range result.Data {
		if row.Error != "" {
			blocked++
		}
	}
	if len(result.Data) != 2 || blocked != 1 {
		t.Fatalf("preview rows=%+v", result.Data)
	}
	apply := func(price int64, expected map[string]bulkCatalogExpected) int {
		t.Helper()
		payload, _ := json.Marshal(bulkCatalogInput{IDs: ids, Price: &price, Expected: expected})
		req := httptest.NewRequest("POST", "/bulk", strings.NewReader(string(payload)))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec.Code
	}
	if status := apply(2500, nil); status != 409 {
		t.Fatalf("conflict status=%d", status)
	}
	var unchanged int
	if err = db.QueryRow(ctx, "SELECT count(*) FROM variant_prices WHERE variant_id=ANY($1::uuid[]) AND price_rial=1000", ids).Scan(&unchanged); err != nil || unchanged != 2 {
		t.Fatalf("partial writes=%d error=%v", unchanged, err)
	}
	expected := map[string]bulkCatalogExpected{}
	for _, row := range result.Data {
		expected[row.ID] = bulkCatalogExpected{Price: row.Price, CompareAt: row.CompareAt, State: row.State}
	}
	if _, err = db.Exec(ctx, "UPDATE variant_prices SET price_rial=1200 WHERE variant_id=$1", ids[0]); err != nil {
		t.Fatal(err)
	}
	if status := apply(1500, expected); status != 409 {
		t.Fatalf("stale preview status=%d", status)
	}
	var preserved int
	if err = db.QueryRow(ctx, "SELECT count(*) FROM variant_prices WHERE (variant_id=$1 AND price_rial=1200) OR (variant_id=$2 AND price_rial=1000)", ids[0], ids[1]).Scan(&preserved); err != nil || preserved != 2 {
		t.Fatalf("stale preview changed prices: %d %v", preserved, err)
	}
	if status := apply(1500, nil); status != 204 {
		t.Fatalf("valid apply status=%d", status)
	}
}

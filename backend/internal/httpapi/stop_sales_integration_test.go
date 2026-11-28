package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"commerce-platform/backend/internal/catalog"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestProductStopSales(t *testing.T) {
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
	var id, slug string
	err = db.QueryRow(ctx, `INSERT INTO products(name,slug,state) VALUES('Stock test',gen_random_uuid()::text,'active') RETURNING id,slug`).Scan(&id, &slug)
	if err != nil {
		t.Fatal(err)
	}
	exec := func(query string) {
		t.Helper()
		if _, err := db.Exec(ctx, query, id); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO product_variants(product_id,sku) SELECT $1, gen_random_uuid()::text FROM generate_series(1,2)`)
	exec(`INSERT INTO variant_prices(variant_id,price_rial) SELECT id,1000 FROM product_variants WHERE product_id=$1`)
	exec(`INSERT INTO inventory(variant_id,on_hand,reserved) SELECT id,2,1 FROM product_variants WHERE product_id=$1`)
	repo := catalog.NewRepository(db)
	check := func(status string, units int) {
		t.Helper()
		product, err := repo.BySlug(ctx, slug)
		if err != nil || product.SaleStatus != status || product.AvailableUnits != units {
			t.Fatalf("status=%q units=%d err=%v", product.SaleStatus, product.AvailableUnits, err)
		}
	}
	exec(`SELECT refresh_catalog_listing($1)`)
	check("purchasable", 2)
	exec(`UPDATE inventory SET reserved=on_hand WHERE variant_id IN (SELECT id FROM product_variants WHERE product_id=$1)`)
	exec(`SELECT refresh_catalog_listing($1)`)
	check("unavailable", 0)
	exec(`UPDATE inventory SET reserved=1 WHERE variant_id IN (SELECT id FROM product_variants WHERE product_id=$1)`)
	exec(`SELECT refresh_catalog_listing($1)`)
	check("purchasable", 2)
	router := chi.NewRouter()
	router.Post("/products/{id}/stop-sales", (&Server{db: db}).adminStopProductSales)
	for i := 0; i < 2; i++ {
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/products/"+id+"/stop-sales", nil))
		if rec.Code != http.StatusNoContent {
			t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
		}
		check("unavailable", 0)
	}
	var preserved int
	err = db.QueryRow(ctx, `SELECT count(*) FROM inventory i JOIN product_variants v ON v.id=i.variant_id WHERE v.product_id=$1 AND NOT v.is_active AND i.on_hand=2 AND i.reserved=1`, id).Scan(&preserved)
	if err != nil || preserved != 2 {
		t.Fatalf("preserved=%d err=%v", preserved, err)
	}
}

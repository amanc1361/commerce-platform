package importer

import (
	"context"
	"errors"
	"os"
	"testing"

	"commerce-platform/backend/internal/stocktrace"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestManagedStockImport(t *testing.T) {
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
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	var sku string
	if err = tx.QueryRow(ctx, `WITH p AS (INSERT INTO products(slug,name) VALUES(gen_random_uuid()::text,'managed') RETURNING id)
 INSERT INTO product_variants(product_id,sku,title,sale_step_grams) SELECT id,gen_random_uuid()::text,'model',250 FROM p RETURNING sku`).Scan(&sku); err != nil {
		t.Fatal(err)
	}
	if _, err = applyInventory(ctx, tx, map[string]string{"sku": sku, "on_hand": "10"}); !errors.Is(err, stocktrace.ErrManagedStock) {
		t.Fatalf("expected managed stock rejection, got %v", err)
	}
}

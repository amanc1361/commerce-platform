package catalog

import (
	"context"
	"fmt"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
	"time"
)

func TestQuickUpdatePreservesOmittedFields(t *testing.T) {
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
	var productID, variantID string
	suffix := time.Now().UnixNano()
	if err = db.QueryRow(ctx, "INSERT INTO products(slug,name) VALUES($1,'Quick update test') RETURNING id::text", fmt.Sprintf("quick-%d", suffix)).Scan(&productID); err != nil {
		t.Fatal(err)
	}
	defer db.Exec(ctx, "DELETE FROM products WHERE id=$1", productID)
	if err = db.QueryRow(ctx, "INSERT INTO product_variants(product_id,sku,title) VALUES($1,$2,'Default') RETURNING id::text", productID, fmt.Sprintf("QUICK-%d", suffix)).Scan(&variantID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, "INSERT INTO inventory(variant_id,on_hand,reserved) VALUES($1,8,2)", variantID); err != nil {
		t.Fatal(err)
	}
	service := NewAdminService(db)
	price := int64(2300000)
	if err = service.QuickUpdateVariant(ctx, variantID, &price, nil); err != nil {
		t.Fatal(err)
	}
	var stock int
	var savedPrice int64
	if err = db.QueryRow(ctx, "SELECT i.on_hand,p.price_rial FROM inventory i JOIN variant_prices p ON p.variant_id=i.variant_id WHERE i.variant_id=$1", variantID).Scan(&stock, &savedPrice); err != nil {
		t.Fatal(err)
	}
	if stock != 8 || savedPrice != price {
		t.Fatalf("stock=%d price=%d", stock, savedPrice)
	}
	stock = 6
	if err = service.QuickUpdateVariant(ctx, variantID, nil, &stock); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, "SELECT price_rial FROM variant_prices WHERE variant_id=$1", variantID).Scan(&savedPrice); err != nil || savedPrice != price {
		t.Fatalf("price=%d error=%v", savedPrice, err)
	}
	stock = 1
	if err = service.QuickUpdateVariant(ctx, variantID, nil, &stock); err != ErrInventoryBelowReserved {
		t.Fatalf("expected reserved-stock rejection, got %v", err)
	}
}

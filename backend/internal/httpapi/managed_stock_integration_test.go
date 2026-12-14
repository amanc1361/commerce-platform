package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"testing"

	"commerce-platform/backend/internal/catalog"
	"commerce-platform/backend/internal/operations"
	"commerce-platform/backend/internal/stocktrace"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestManagedStockEdits(t *testing.T) {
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
	admin := catalog.NewAdminService(db)
	ops := operations.Service{DB: db}
	for _, mode := range []string{"weighted", "serial", "lot"} {
		t.Run(mode, func(t *testing.T) {
			var product, id, sku string
			err := db.QueryRow(ctx, `WITH p AS (INSERT INTO products(slug,name) VALUES(gen_random_uuid()::text,'managed') RETURNING id)
 INSERT INTO product_variants(product_id,sku,title,sale_step_grams,tracking_mode) SELECT id,gen_random_uuid()::text,'model',CASE WHEN $1::text='weighted' THEN 250 END,CASE WHEN $1='weighted' THEN 'none' ELSE $1 END FROM p RETURNING product_id::text,id::text,sku`, mode).Scan(&product, &id, &sku)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec(ctx, "INSERT INTO inventory(variant_id) VALUES($1)", id); err != nil {
				t.Fatal(err)
			}
			server := Server{db: db}
			w := httptest.NewRecorder()
			server.adminProducts(w, httptest.NewRequest("GET", "/products?include_drafts=true&q="+sku, nil))
			var list struct{ Data []catalog.AdminVariant }
			if json.Unmarshal(w.Body.Bytes(), &list) != nil || len(list.Data) != 1 || list.Data[0].Weighted != (mode == "weighted") || mode != "weighted" && list.Data[0].TrackingMode != mode {
				t.Fatalf("list: %s", w.Body)
			}
			if _, err = db.Exec(ctx, `INSERT INTO product_variants(product_id,sku,title) VALUES($1,$2,'similar')`, product, "extra-"+sku); err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec(ctx, `INSERT INTO inventory(variant_id) SELECT id FROM product_variants WHERE sku=$1`, "extra-"+sku); err != nil {
				t.Fatal(err)
			}
			page, err := ops.Inventory(ctx, operations.InventoryFilter{Query: sku, Limit: 1})
			if err != nil || len(page.Items) != 1 || page.Items[0].VariantID != id {
				t.Fatalf("expected exact SKU first: %+v %v", page, err)
			}
			details, err := admin.Product(ctx, product)
			if err != nil || len(details.Variants) != 2 || details.Variants[0].TrackingMode != list.Data[0].TrackingMode || details.Variants[0].Weighted != list.Data[0].Weighted {
				t.Fatalf("details: %+v %v", details.Variants, err)
			}
			stock, price := 4, int64(12001)
			rejected := func(err error) {
				t.Helper()
				if !errors.Is(err, stocktrace.ErrManagedStock) {
					t.Fatalf("expected managed stock rejection, got %v", err)
				}
			}
			rejected(admin.QuickUpdateVariant(ctx, id, &price, &stock))
			rejected(admin.UpdateVariant(ctx, id, catalog.VariantInput{SKU: sku, Title: "changed", OnHand: stock, PriceRial: price}))
			rejected(admin.SaveMatrix(ctx, product, []catalog.MatrixRow{{ID: id, Price: price, Stock: stock}}))
			_, err = ops.AdjustInventory(ctx, id, stock, "manual")
			rejected(err)
			var prices int
			if err = db.QueryRow(ctx, "SELECT count(*) FROM variant_prices WHERE variant_id=$1", id).Scan(&prices); err != nil || prices != 0 {
				t.Fatalf("partial price update: %d %v", prices, err)
			}
			if err = admin.QuickUpdateVariant(ctx, id, &price, nil); err != nil {
				t.Fatal(err)
			}
			if err = admin.UpdateVariant(ctx, id, catalog.VariantInput{SKU: sku, Title: "changed", OnHand: stock, KeepStock: true, PriceRial: price}); err != nil {
				t.Fatal(err)
			}
			if err = admin.SaveMatrix(ctx, product, []catalog.MatrixRow{{ID: id, PreviousPrice: &price, Price: price + 1}}); err != nil {
				t.Fatal(err)
			}
			var quantity int
			var saved int64
			if err = db.QueryRow(ctx, "SELECT on_hand,price_rial FROM inventory JOIN variant_prices USING(variant_id) WHERE variant_id=$1", id).Scan(&quantity, &saved); err != nil || quantity != 0 || saved != price+1 {
				t.Fatalf("quantity=%d price=%d err=%v", quantity, saved, err)
			}
		})
	}
}

func TestStaleStockEdits(t *testing.T) {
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
	admin := catalog.NewAdminService(db)
	ops := operations.Service{DB: db}
	var id, sku string
	err = db.QueryRow(ctx, `WITH p AS (INSERT INTO products(slug,name) VALUES(gen_random_uuid()::text,'ordinary') RETURNING id)
 INSERT INTO product_variants(product_id,sku,title) SELECT id,gen_random_uuid()::text,'model' FROM p RETURNING id::text,sku`).Scan(&id, &sku)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, "INSERT INTO inventory(variant_id,on_hand) VALUES($1,3)", id); err != nil {
		t.Fatal(err)
	}
	previous, next, price := 5, 1, int64(1000)
	check := func(err error) {
		t.Helper()
		if !errors.Is(err, stocktrace.ErrStockChanged) {
			t.Fatalf("expected stale stock rejection, got %v", err)
		}
	}
	check(admin.QuickUpdateVariantChecked(ctx, id, &price, &next, &previous))
	check(admin.UpdateVariant(ctx, id, catalog.VariantInput{SKU: sku, Title: "changed", OnHand: next, PreviousStock: &previous, PriceRial: price}))
	_, err = ops.AdjustInventoryChecked(ctx, id, -1, "damage", &previous)
	check(err)
	previous = 3
	item, err := ops.AdjustInventoryChecked(ctx, id, -1, "damage", &previous)
	if err != nil || item.OnHand != 2 {
		t.Fatalf("item=%+v err=%v", item, err)
	}
	if err = admin.UpdateVariant(ctx, id, catalog.VariantInput{SKU: sku, Title: "changed", OnHand: next, PreviousStock: &previous, KeepStock: true, PriceRial: price}); err != nil {
		t.Fatal(err)
	}
	previous = 2
	if err = admin.QuickUpdateVariantChecked(ctx, id, nil, &next, &previous); err != nil {
		t.Fatal(err)
	}
}

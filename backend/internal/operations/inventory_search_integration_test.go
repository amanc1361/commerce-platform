package operations

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestInventorySearchMaintainsLiteralPersianAndIdentifierMatches(t *testing.T) {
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
	suffix := fmt.Sprint(time.Now().UnixNano())
	var brand, product, variant string
	if err = db.QueryRow(ctx, "INSERT INTO brands(slug,name) VALUES($1,'دايسون') RETURNING id::text", "search-"+suffix).Scan(&brand); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, "INSERT INTO products(slug,name,model,brand_id) VALUES($1,'جاروبرقي مدل','V-۱۵',$2) RETURNING id::text", "search-"+suffix, brand).Scan(&product); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, "INSERT INTO product_variants(product_id,sku,barcode,title) VALUES($1,$2,'۱۲۳۴۵۶۷۸۹','آبي') RETURNING id::text", product, "SPECIAL_"+suffix+"%").Scan(&variant); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, "INSERT INTO inventory(variant_id,on_hand) VALUES($1,5)", variant); err != nil {
		t.Fatal(err)
	}
	service := Service{DB: db}
	check := func(term string, want bool) {
		t.Helper()
		page, e := service.Inventory(ctx, InventoryFilter{Query: term, Limit: 100})
		if e != nil {
			t.Fatal(e)
		}
		found := false
		for _, item := range page.Items {
			if item.VariantID == variant {
				found = true
			}
		}
		if found != want {
			t.Fatalf("query=%q found=%v want=%v", term, found, want)
		}
	}
	for _, term := range []string{"جاروبرقی", "دایسون", "آبی", "v15", "V ۱۵", "123456789", "SPECIAL_" + suffix + "%", "%", "_", "مدل دایسون آبی"} {
		check(term, true)
	}
	check("SPECIALX"+suffix, false)
	check("no-such-model", false)
	// A variant refresh must observe a product rename that held the parent lock.
	rename, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer rename.Rollback(ctx)
	if _, err = rename.Exec(ctx, "UPDATE products SET name='همزمانمحصول' WHERE id=$1", product); err != nil {
		t.Fatal(err)
	}
	editCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	edited := make(chan error, 1)
	go func() {
		_, e := db.Exec(editCtx, "UPDATE product_variants SET title='همزمانتنوع' WHERE id=$1", variant)
		edited <- e
	}()
	deadline := time.Now().Add(3 * time.Second)
	var waiting bool
	for time.Now().Before(deadline) {
		if err = db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE 'UPDATE product_variants SET title=%')`).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		if waiting {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if err = rename.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err = <-edited; err != nil {
		t.Fatal(err)
	}
	if !waiting {
		t.Fatal("variant refresh did not serialize with product rename")
	}
	check("همزمانمحصول", true)
	check("همزمانتنوع", true)
	if _, err = db.Exec(ctx, "UPDATE brands SET name='برندتازه' WHERE id=$1", brand); err != nil {
		t.Fatal(err)
	}
	check("برندتازه", true)
	check("دایسون", false)
	if _, err = db.Exec(ctx, "UPDATE products SET model='NEXT-۲۰',name='محصولتازه' WHERE id=$1", product); err != nil {
		t.Fatal(err)
	}
	check("next20", true)
	check("v15", false)
	check("محصولتازه", true)
	if _, err = db.Exec(ctx, "UPDATE product_variants SET barcode='۹۹۸۸۷۷',title='قرمز' WHERE id=$1", variant); err != nil {
		t.Fatal(err)
	}
	check("998877", true)
	check("123456789", false)
	check("قرمز", true)
	if _, err = db.Exec(ctx, "DELETE FROM product_variants WHERE id=$1", variant); err != nil {
		t.Fatal(err)
	}
	var exists bool
	if err = db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM inventory_search WHERE variant_id=$1)", variant).Scan(&exists); err != nil || exists {
		t.Fatalf("stale document=%v error=%v", exists, err)
	}
}

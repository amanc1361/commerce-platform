package httpapi

import (
	"context"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
	"time"
)

func TestCentralMediaDiscovery(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	suffix := fmt.Sprintf("library-%d", time.Now().UnixNano())
	shared := "/media/" + suffix + ".png"
	categoryURL := "/media/" + suffix + "-category.png"
	themeURL := "/media/theme-images/" + suffix + ".webp"
	profileURL := "/media/" + suffix + "-logo.png"
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, e := tx.Exec(ctx, sql, args...); e != nil {
			t.Fatal(e)
		}
	}
	exec("INSERT INTO editorial_media_library(url)VALUES($1)", shared)
	exec("INSERT INTO editorial_media_library(url)VALUES($1)", "http://localhost:9999"+shared)
	exec(`INSERT INTO store_profile(singleton,profile)VALUES(true,jsonb_build_object('logo_url',$1::text)) ON CONFLICT(singleton) DO UPDATE SET profile=EXCLUDED.profile`, profileURL)
	exec("INSERT INTO brands(slug,name,logo_url)VALUES($1,$2,$3)", suffix, "برند "+suffix, shared)
	exec("INSERT INTO categories(slug,name,image_url)VALUES($1,$2,$3)", suffix, "دسته "+suffix, categoryURL)
	var id string
	if err = tx.QueryRow(ctx, "INSERT INTO products(slug,name,state)VALUES($1,$2,'draft') RETURNING id::text", suffix, "کالای "+suffix).Scan(&id); err != nil {
		t.Fatal(err)
	}
	exec("INSERT INTO product_media(product_id,url,kind)VALUES($1,$2,'image')", id, shared)
	document := fmt.Sprintf(`{"version":1,"theme":"reference","sections":[{"id":"banner","type":"hero","settings":{"image":%q,"title":"Text","href":"/shop"}}]}`, themeURL)
	exec("INSERT INTO storefront_templates(kind,key,name,draft)VALUES('page',$1,$2,$3::jsonb)", suffix, "قالب "+suffix, document)

	query := func(term string) []string {
		t.Helper()
		rows, e := tx.Query(ctx, editorialMediaSQL, 0, term)
		if e != nil {
			t.Fatal(e)
		}
		values, e := pgx.CollectRows(rows, pgx.RowTo[string])
		if e != nil {
			t.Fatal(e)
		}
		return values
	}
	got := query(suffix)
	counts := map[string]int{}
	for _, url := range got {
		counts[url]++
	}
	if len(counts) != 4 || counts[profileURL] != 1 || counts[shared] != 1 || counts[categoryURL] != 1 || counts[themeURL] != 1 {
		t.Fatalf("missing or duplicate images: %v", got)
	}
	for _, term := range []string{"برند " + suffix, "کالای " + suffix, "دسته " + suffix, "قالب " + suffix} {
		if len(query(term)) != 1 {
			t.Fatal("reference name search failed", term)
		}
	}
	uses := func(target string, catalog, content, settings bool) []mediaUse {
		t.Helper()
		rows, e := tx.Query(ctx, mediaUsageSQL, target, catalog, content, settings)
		if e != nil {
			t.Fatal(e)
		}
		list, e := pgx.CollectRows(rows, pgx.RowToStructByName[mediaUse])
		if e != nil {
			t.Fatal(e)
		}
		return list
	}
	exec("INSERT INTO storefront_releases(template_id,draft_revision,document)SELECT id,1,draft FROM storefront_templates WHERE key=$1 AND kind='page'", suffix)
	refs := uses(shared, true, true, true)
	if len(refs) != 2 {
		t.Fatalf("expected product and brand refs: %v", refs)
	}
	if len(uses(shared, false, true, true)) != 0 {
		t.Fatal("catalog references leaked")
	}
	if len(uses(themeURL, true, false, true)) != 0 {
		t.Fatal("theme references leaked")
	}
	if refs = uses(themeURL, false, true, false); len(refs) != 2 || refs[0].Kind != "template-draft" || refs[1].Kind != "template-release" {
		t.Fatal("template draft missing", refs)
	}
	if refs = uses(profileURL, false, false, true); len(refs) != 1 || refs[0].Kind != "store" {
		t.Fatal("store profile missing", refs)
	}
	if len(uses(shared+"-absent", true, true, true)) != 0 {
		t.Fatal("partial URL incorrectly matched")
	}
	if len(query(suffix+"%")) != 0 {
		t.Fatal("search wildcard treated as a pattern")
	}
}

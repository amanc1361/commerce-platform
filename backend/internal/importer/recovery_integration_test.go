package importer

import (
	"bytes"
	"commerce-platform/backend/internal/storage"
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestImportRecoveryAndDuplicateExecution(t *testing.T) {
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
	staging, err := NewStaging(t.TempDir(), 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	service := NewService(db, staging, nil)
	source := fmt.Sprintf("recovery_%d", time.Now().UnixNano())
	slug := strings.ReplaceAll(source, "_", "-")
	create := func(contents string, dry bool) Job {
		t.Helper()
		file, e := service.Stage(ctx, "brands.csv", strings.NewReader(contents))
		if e != nil {
			t.Fatal(e)
		}
		job, e := service.CreateJob(ctx, CreateJobInput{Source: source, Domain: "brands", OriginalName: "brands.csv", DryRun: dry, Staged: file})
		if e != nil {
			t.Fatal(e)
		}
		return job
	}
	csv := "external_id,slug,name\nbrand-1," + slug + ",Recovery brand\n"
	job := create(csv, false)
	duplicate := create(csv, false)
	// Simulate a job left running by the former request-owned goroutine.
	if _, err = db.Exec(ctx, "UPDATE import_jobs SET status='running' WHERE id=$1", job.ID); err != nil {
		t.Fatal(err)
	}
	if err = service.processPending(ctx); err != nil {
		t.Fatal(err)
	}
	var completed, failed int
	if err = db.QueryRow(ctx, "SELECT count(*) FILTER(WHERE status='completed'), count(*) FILTER(WHERE status='failed') FROM import_jobs WHERE id=ANY($1::uuid[])", []string{job.ID, duplicate.ID}).Scan(&completed, &failed); err != nil {
		t.Fatal(err)
	}
	if completed != 1 || failed != 1 {
		t.Fatalf("completed=%d failed=%d", completed, failed)
	}
	if _, err = service.Run(ctx, job); !errors.Is(err, ErrJobUnavailable) {
		t.Fatalf("replayed completed job: %v", err)
	}
	// Hold the same lock an executing worker owns. A second worker must skip it.
	locked := create("external_id,slug,name\nbrand-2,"+slug+"-locked,Locked brand\n", false)
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "SELECT id FROM import_jobs WHERE id=$1 FOR UPDATE", locked.ID); err != nil {
		t.Fatal(err)
	}
	_, runErr := service.Run(ctx, locked)
	tx.Rollback(ctx)
	if !errors.Is(runErr, ErrJobUnavailable) {
		t.Fatalf("concurrent worker: %v", runErr)
	}
	// A cancelled transaction leaves the queued job recoverable.
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err = service.Run(cancelled, locked); err == nil {
		t.Fatal("cancelled import succeeded")
	}
	if err = service.processPending(ctx); err != nil {
		t.Fatal(err)
	}
	// Interrupt after the first row has been written but before commit.
	interrupted := create("external_id,slug,name\nbrand-mid,"+slug+"-mid,First row\nbrand-1,"+slug+",Updated brand\n", false)
	blocker, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback(ctx)
	if _, err = blocker.Exec(ctx, "SELECT id FROM brands WHERE slug=$1 FOR UPDATE", slug); err != nil {
		t.Fatal(err)
	}
	runCtx, stop := context.WithCancel(ctx)
	defer stop()
	done := make(chan error, 1)
	go func() { _, e := service.Run(runCtx, interrupted); done <- e }()
	deadline := time.Now().Add(5 * time.Second)
	var waiting bool
	for time.Now().Before(deadline) {
		if err = db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE 'INSERT INTO brands%')`).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		if waiting {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	stop()
	if err = <-done; err == nil {
		t.Fatal("interrupted import unexpectedly committed")
	}
	blocker.Rollback(ctx)
	if !waiting {
		t.Fatal("import never reached the blocked second row")
	}
	var partial bool
	if err = db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM brands WHERE slug=$1)", slug+"-mid").Scan(&partial); err != nil || partial {
		t.Fatalf("interrupted import retained first row: %v %v", partial, err)
	}
	deadline = time.Now().Add(5 * time.Second)
	var recoveredStatus string
	for time.Now().Before(deadline) {
		// A cancelled pgx connection can release its server locks asynchronously.
		if err = service.processPending(ctx); err != nil {
			t.Fatal(err)
		}
		if err = db.QueryRow(ctx, "SELECT status FROM import_jobs WHERE id=$1", interrupted.ID).Scan(&recoveredStatus); err != nil {
			t.Fatal(err)
		}
		if recoveredStatus == "completed" {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if recoveredStatus != "completed" {
		t.Fatalf("recovery status=%s", recoveredStatus)
	}

	// A later invalid row rolls back the earlier valid row and persists a failed report.
	bad := create("external_id,slug,name\nbrand-3,"+slug+"-rollback,Valid brand\nbrand-4,INVALID!,Invalid brand\n", false)
	result, err := service.Run(ctx, bad)
	if err != nil || result.Status != "failed" {
		t.Fatalf("failed report: %+v %v", result, err)
	}
	var exists bool
	if err = db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM brands WHERE slug=$1)", slug+"-rollback").Scan(&exists); err != nil || exists {
		t.Fatalf("partial import remained: %v %v", exists, err)
	}
	dry := create("external_id,slug,name\nbrand-5,"+slug+"-dry,Dry brand\n", true)
	result, err = service.Run(ctx, dry)
	if err != nil || result.Status != "completed" {
		t.Fatalf("dry run: %+v %v", result, err)
	}
	if err = db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM brands WHERE slug=$1)", slug+"-dry").Scan(&exists); err != nil || exists {
		t.Fatalf("dry run wrote data: %v %v", exists, err)
	}
}

func TestSheetDraftAtomicity(t *testing.T) {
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
	staging, err := NewStaging(t.TempDir(), 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	media, err := storage.NewLocal(t.TempDir(), "https://example.test/media", 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	object, err := media.Save(ctx, bytes.NewReader([]byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0}))
	if err != nil {
		t.Fatal(err)
	}
	svc := NewService(db, staging, media)
	source := fmt.Sprintf("sheet%d", time.Now().UnixNano())
	product := func(key, sku string) string {
		return fmt.Sprintf(`{"external_id":"%s","slug":"%s-%s","name":"کفش","state":"draft","variants":[{"sku":"%s-%s","title":"مدل","price_rial":25000,"on_hand":3}]}`, key, source, key, source, sku)
	}
	run := func(dry bool, want string, items ...string) {
		t.Helper()
		payload := `{"schema_version":2,"create_only":true,"products":[` + strings.Join(items, ",") + `]}`
		file, err := svc.Stage(ctx, "products.json", strings.NewReader(payload))
		if err != nil {
			t.Fatal(err)
		}
		job, err := svc.CreateJob(ctx, CreateJobInput{Source: source, OriginalName: "products.json", DryRun: dry, Staged: file})
		if err != nil {
			t.Fatal(err)
		}
		result, err := svc.Run(ctx, job)
		if err != nil || result.Status != want {
			t.Fatalf("%v %+v", err, result)
		}
	}
	run(true, "completed", product("a", "a"))
	run(false, "completed", product("a", "a"))
	run(false, "failed", product("b", "b"), product("c", "a"))
	run(false, "failed", product("a", "d"))
	var count int
	if err = db.QueryRow(ctx, "SELECT count(*) FROM products WHERE slug LIKE $1", source+"-%").Scan(&count); err != nil || count != 1 {
		t.Fatalf("expected one draft, got %d: %v", count, err)
	}
	multi := strings.Replace(product("shoe", "red"), "]}", fmt.Sprintf(`,{"sku":"%s-blue","title":"آبی","price_rial":34000,"on_hand":7,"sheet_row":4}]}`, source), 1)
	run(false, "failed", strings.Replace(multi, source+"-blue", source+"-a", 1))
	multi = strings.Replace(multi, `"title":"مدل"`, `"title":"مدل","color":"قرمز","size":"S"`, 1)
	multi = strings.Replace(multi, `"title":"آبی"`, `"title":"آبی","color":"آبی","size":"M"`, 1)
	multi = strings.TrimSuffix(multi, "}") + fmt.Sprintf(`,"media":[{"sku":"","kind":"image","media_key":"%s","mime_type":"image/png","is_primary":true},{"sku":"%s-red","kind":"image","media_key":"%s","mime_type":"image/png"},{"sku":"%s-blue","kind":"image","media_key":"%s","mime_type":"image/png"}]}`, object.Key, source, object.Key, source, object.Key)
	run(true, "completed", multi)
	run(false, "completed", multi)
	if err = db.QueryRow(ctx, `SELECT count(*) FROM products p JOIN product_variants v ON v.product_id=p.id JOIN variant_prices vp ON vp.variant_id=v.id JOIN inventory i ON i.variant_id=v.id WHERE p.slug=$1 AND p.state='draft' AND ((v.sku=$2 AND vp.price_rial=25000 AND i.on_hand=3) OR (v.sku=$3 AND vp.price_rial=34000 AND i.on_hand=7 AND v.title='آبی'))`, source+"-shoe", source+"-red", source+"-blue").Scan(&count); err != nil || count != 2 {
		t.Fatalf("variant data: %d %v", count, err)
	}

	if err = db.QueryRow(ctx, `SELECT count(*) FROM variant_attribute_values av JOIN product_variants v ON v.id=av.variant_id JOIN products p ON p.id=v.product_id WHERE p.slug=$1`, source+"-shoe").Scan(&count); err != nil || count != 4 {
		t.Fatalf("sheet filterable options: %d %v", count, err)
	}
	if err = db.QueryRow(ctx, `SELECT count(*) FROM product_media m JOIN products p ON p.id=m.product_id WHERE p.slug=$1`, source+"-shoe").Scan(&count); err != nil || count != 3 {
		t.Fatalf("sheet gallery images: %d %v", count, err)
	}

}

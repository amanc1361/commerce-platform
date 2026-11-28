package importer

import (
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

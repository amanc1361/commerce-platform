package jobs

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestPaymentRetriesStopForReview(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var id int64
	if err = db.QueryRow(ctx, `INSERT INTO outbox_events(topic,payload) VALUES('payment.verify','{}') RETURNING id`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	worker := NewOutbox(db, time.Second)
	calls := 0
	worker.Handle("payment.verify", func(context.Context, Event) error { calls++; return errors.New("bank unavailable") })
	for i := 0; i < 12; i++ {
		if _, err = db.Exec(ctx, `UPDATE outbox_events SET available_at=now() WHERE id=$1`, id); err != nil {
			t.Fatal(err)
		}
		if processed, err := worker.ProcessOne(ctx); err != nil || !processed {
			t.Fatalf("attempt %d: processed=%v err=%v", i, processed, err)
		}
	}
	if processed, err := worker.ProcessOne(ctx); err != nil || processed {
		t.Fatalf("suspended event processed: %v %v", processed, err)
	}
	var suspended bool
	var total int
	if err = db.QueryRow(ctx, `SELECT suspended_at IS NOT NULL,attempts FROM outbox_events WHERE id=$1`, id).Scan(&suspended, &total); err != nil {
		t.Fatal(err)
	}
	if !suspended || calls != 12 || total != 12 {
		t.Fatalf("suspended=%v calls=%d total=%d", suspended, calls, total)
	}
	if _, err = db.Exec(ctx, `UPDATE outbox_events SET suspended_at=NULL,retry_attempts=0,available_at=now() WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	worker.Handle("payment.verify", func(context.Context, Event) error { return nil })
	if processed, err := worker.ProcessOne(ctx); err != nil || !processed {
		t.Fatalf("manual retry: %v %v", processed, err)
	}
	var done bool
	if err = db.QueryRow(ctx, `SELECT processed_at IS NOT NULL AND attempts=13 FROM outbox_events WHERE id=$1`, id).Scan(&done); err != nil || !done {
		t.Fatalf("completion audit: %v %v", done, err)
	}
}

package analytics_test

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"commerce-platform/backend/internal/analytics"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestSnapshotIncludesTehranMidnightBoundary(t *testing.T) {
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
	service := analytics.Service{DB: db}
	before, err := service.Snapshot(ctx, 7)
	if err != nil {
		t.Fatal(err)
	}
	suffix := time.Now().UnixNano()
	var userID string
	if err = db.QueryRow(ctx, "INSERT INTO users(phone) VALUES($1) RETURNING id::text", fmt.Sprintf("+986%09d", suffix%1_000_000_000)).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	defer db.Exec(ctx, "DELETE FROM users WHERE id=$1", userID)
	defer db.Exec(ctx, "DELETE FROM orders WHERE user_id=$1", userID)
	// One microsecond before the first Tehran day is excluded. Midnight itself is included.
	for i, offset := range []string{"-1 microsecond", "0 seconds", "1 second"} {
		_, err = db.Exec(ctx, `INSERT INTO orders(user_id,address_snapshot,status,subtotal_rial,idempotency_key,created_at)
   VALUES($1,'{}','paid',1000,$2,(((now() AT TIME ZONE 'Asia/Tehran')::date-6)::timestamp AT TIME ZONE 'Asia/Tehran')+$3::interval)`, userID, fmt.Sprintf("boundary-%d-%d", suffix, i), offset)
		if err != nil {
			t.Fatal(err)
		}
	}
	after, err := service.Snapshot(ctx, 7)
	if err != nil {
		t.Fatal(err)
	}
	if after.Summary.Orders-before.Summary.Orders != 2 || after.Summary.RevenueRial-before.Summary.RevenueRial != 2000 {
		t.Fatalf("boundary totals before=%+v after=%+v", before.Summary, after.Summary)
	}
}

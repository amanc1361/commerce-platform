package analytics_test

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/dysonkala/platform/backend/internal/analytics"
	"github.com/dysonkala/platform/backend/internal/catalog"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestProductViewAndPaidOrderStats(t *testing.T) {
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	suffix := time.Now().UnixNano()
	var userID, productID, variantID, orderID string
	if err = db.QueryRow(ctx, `INSERT INTO users(phone)VALUES($1)RETURNING id::text`, fmt.Sprintf("+987%09d", suffix%1_000_000_000)).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `INSERT INTO products(slug,name,state,published_at)VALUES($1,'Analytics product','active',now())RETURNING id::text`, fmt.Sprintf("analytics-%d", suffix)).Scan(&productID); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `INSERT INTO product_variants(product_id,sku,title)VALUES($1,$2,'Default')RETURNING id::text`, productID, fmt.Sprintf("AN-%d", suffix)).Scan(&variantID); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `INSERT INTO orders(user_id,address_snapshot,status,subtotal_rial,idempotency_key)VALUES($1,'{}','pending_payment',2400000,$2)RETURNING id::text`, userID, fmt.Sprintf("analytics-order-%d", suffix)).Scan(&orderID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO order_items(order_id,variant_id,product_name,variant_title,sku,unit_price_rial,quantity)VALUES($1,$2,'Analytics product','Default',$3,1200000,2)`, orderID, variantID, fmt.Sprintf("AN-%d", suffix)); err != nil {
		t.Fatal(err)
	}
	if err = catalog.NewRepository(db).RecordView(ctx, productID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `UPDATE orders SET status='paid',updated_at=now() WHERE id=$1`, orderID); err != nil {
		t.Fatal(err)
	}
	var views, units, revenue int64
	if err = db.QueryRow(ctx, `SELECT views,units_sold,revenue_rial FROM product_daily_stats WHERE product_id=$1`, productID).Scan(&views, &units, &revenue); err != nil {
		t.Fatal(err)
	}
	if views != 1 || units != 2 || revenue != 2_400_000 {
		t.Fatalf("stats views=%d units=%d revenue=%d", views, units, revenue)
	}
	snapshot, err := (&analytics.Service{DB: db}).Snapshot(ctx, 7)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.Summary.Orders < 1 || snapshot.Summary.Units < 2 || len(snapshot.Daily) != 7 || len(snapshot.TopProducts) < 1 {
		t.Fatalf("unexpected snapshot: %+v", snapshot)
	}
}

package reviews

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestVerifiedReviewLifecycle(t *testing.T) {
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
	var buyerID, otherID, productID, variantID, orderID, shippingID string
	must := func(query string, args []any, dst ...any) {
		if e := db.QueryRow(ctx, query, args...).Scan(dst...); e != nil {
			t.Fatal(e)
		}
	}
	must(`INSERT INTO users(phone,first_name)VALUES($1,'خریدار')RETURNING id::text`, []any{fmt.Sprintf("+989%09d", suffix%1_000_000_000)}, &buyerID)
	must(`INSERT INTO users(phone)VALUES($1)RETURNING id::text`, []any{fmt.Sprintf("+988%09d", suffix%1_000_000_000)}, &otherID)
	must(`INSERT INTO products(slug,name,state,published_at)VALUES($1,'Review product','active',now())RETURNING id::text`, []any{fmt.Sprintf("review-%d", suffix)}, &productID)
	must(`INSERT INTO product_variants(product_id,sku,title)VALUES($1,$2,'Default')RETURNING id::text`, []any{productID, fmt.Sprintf("REVIEW-%d", suffix)}, &variantID)
	must(`INSERT INTO shipping_methods(code,name,base_price_rial)VALUES($1,'Review shipping',0)RETURNING id::text`, []any{fmt.Sprintf("review-%d", suffix)}, &shippingID)
	must(`INSERT INTO orders(user_id,address_snapshot,shipping_method_id,status,subtotal_rial,idempotency_key)VALUES($1,'{}',$2,'delivered',100,$3)RETURNING id::text`, []any{buyerID, shippingID, fmt.Sprintf("review-order-%d", suffix)}, &orderID)
	if _, err = db.Exec(ctx, `INSERT INTO order_items(order_id,variant_id,product_name,sku,unit_price_rial,quantity)VALUES($1,$2,'Review product',$3,100,1)`, orderID, variantID, fmt.Sprintf("REVIEW-%d", suffix)); err != nil {
		t.Fatal(err)
	}

	service := New(db)
	if _, err = service.Upsert(ctx, otherID, productID, Input{Rating: 4, Body: "این متن برای بررسی محصول است"}); err != ErrNotEligible {
		t.Fatalf("non buyer: %v", err)
	}
	created, err := service.Upsert(ctx, buyerID, productID, Input{Rating: 5, Title: "عالی", Body: "کیفیت این محصول بسیار خوب بود"})
	if err != nil || created.Status != "pending" {
		t.Fatalf("create: %+v %v", created, err)
	}
	approved, err := service.Moderate(ctx, created.ID, "approved", "از همراهی شما سپاسگزاریم")
	if err != nil || approved.Status != "approved" {
		t.Fatalf("approve: %+v %v", approved, err)
	}
	page, err := service.Public(ctx, fmt.Sprintf("review-%d", suffix), 10, 0)
	if err != nil || page.Summary.Count != 1 || page.Summary.Average != 5 || len(page.Items) != 1 {
		t.Fatalf("public: %+v %v", page, err)
	}
	updated, err := service.Upsert(ctx, buyerID, productID, Input{Rating: 4, Body: "پس از استفاده بیشتر نظر خود را ویرایش کردم"})
	if err != nil || updated.Status != "pending" || updated.AdminReply != "" {
		t.Fatalf("resubmit: %+v %v", updated, err)
	}
}

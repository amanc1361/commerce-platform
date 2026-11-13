package aftersales

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestReturnAndRefundLifecycle(t *testing.T) {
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
	var userID, productID, variantID, orderID, orderItemID, providerID string
	mustScan := func(query string, args []any, destination ...any) {
		if e := db.QueryRow(ctx, query, args...).Scan(destination...); e != nil {
			t.Fatal(e)
		}
	}
	mustScan(`INSERT INTO users(phone,first_name)VALUES($1,'Return test')RETURNING id::text`, []any{fmt.Sprintf("+989%09d", suffix%1_000_000_000)}, &userID)
	mustScan(`INSERT INTO products(slug,name,state,published_at)VALUES($1,'Return product','active',now())RETURNING id::text`, []any{fmt.Sprintf("return-test-%d", suffix)}, &productID)
	mustScan(`INSERT INTO product_variants(product_id,sku,title)VALUES($1,$2,'Default')RETURNING id::text`, []any{productID, fmt.Sprintf("RETURN-%d", suffix)}, &variantID)
	if _, err = db.Exec(ctx, `INSERT INTO variant_prices(variant_id,price_rial)VALUES($1,500)`, variantID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO inventory(variant_id,on_hand)VALUES($1,5)`, variantID); err != nil {
		t.Fatal(err)
	}
	var shippingID string
	mustScan(`INSERT INTO shipping_methods(code,name,base_price_rial)VALUES($1,'Return shipping',0)RETURNING id::text`, []any{fmt.Sprintf("return-%d", suffix)}, &shippingID)
	mustScan(`INSERT INTO orders(user_id,address_snapshot,shipping_method_id,status,subtotal_rial,idempotency_key)VALUES($1,'{}',$2,'delivered',1000,$3)RETURNING id::text`, []any{userID, shippingID, fmt.Sprintf("return-order-%d", suffix)}, &orderID)
	mustScan(`INSERT INTO order_items(order_id,variant_id,product_name,sku,unit_price_rial,quantity)VALUES($1,$2,'Return product',$3,500,2)RETURNING id::text`, []any{orderID, variantID, fmt.Sprintf("RETURN-%d", suffix)}, &orderItemID)
	mustScan(`INSERT INTO payment_providers(code,name)VALUES($1,'Return provider')RETURNING id::text`, []any{fmt.Sprintf("return-provider-%d", suffix)}, &providerID)
	if _, err = db.Exec(ctx, `INSERT INTO payments(order_id,provider_id,amount_rial,status,idempotency_key,verified_at)VALUES($1,$2,1000,'succeeded',$3,now())`, orderID, providerID, fmt.Sprintf("return-payment-%d", suffix)); err != nil {
		t.Fatal(err)
	}

	service := New(db)
	created, err := service.Create(ctx, userID, orderID, "کالا بدون استفاده مرجوع شد", []ItemInput{{OrderItemID: orderItemID, Quantity: 1}})
	if err != nil || created.Status != "requested" || created.MaxRefundableRial != 500 {
		t.Fatalf("create return: item=%+v err=%v", created, err)
	}
	if _, err = service.Create(ctx, userID, orderID, "تعداد بیش از مقدار مجاز است", []ItemInput{{OrderItemID: orderItemID, Quantity: 2}}); err != ErrConflict {
		t.Fatalf("expected quantity conflict, got %v", err)
	}
	if _, err = service.Transition(ctx, created.ID, "approved", false); err != nil {
		t.Fatal(err)
	}
	received, err := service.Transition(ctx, created.ID, "received", true)
	if err != nil || received.Status != "received" {
		t.Fatalf("receive return: item=%+v err=%v", received, err)
	}
	var onHand, movement int
	if err = db.QueryRow(ctx, `SELECT on_hand,(SELECT COALESCE(sum(delta),0) FROM inventory_movements WHERE order_item_id=$2 AND reason='return_received') FROM inventory WHERE variant_id=$1`, variantID, orderItemID).Scan(&onHand, &movement); err != nil || onHand != 6 || movement != 1 {
		t.Fatalf("restock: on_hand=%d movement=%d err=%v", onHand, movement, err)
	}
	refunded, err := service.Refund(ctx, created.ID, 500, "succeeded", "MANUAL-1", fmt.Sprintf("return-refund-%d", suffix))
	if err != nil || len(refunded.Refunds) != 1 || refunded.Refunds[0].Status != "succeeded" {
		t.Fatalf("refund: item=%+v err=%v", refunded, err)
	}
	completed, err := service.Transition(ctx, created.ID, "completed", false)
	if err != nil || completed.Status != "completed" {
		t.Fatalf("complete: item=%+v err=%v", completed, err)
	}
	var orderStatus, paymentStatus string
	if err = db.QueryRow(ctx, `SELECT o.status::text,p.status::text FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=$1`, orderID).Scan(&orderStatus, &paymentStatus); err != nil || orderStatus != "partially_refunded" || paymentStatus != "partially_refunded" {
		t.Fatalf("financial status: order=%s payment=%s err=%v", orderStatus, paymentStatus, err)
	}
	if _, err = service.Create(ctx, userID, orderID, "مرجوعی باقی‌مانده سفارش", []ItemInput{{OrderItemID: orderItemID, Quantity: 1}}); err != nil {
		t.Fatalf("second partial return: %v", err)
	}
}

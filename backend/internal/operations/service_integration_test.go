package operations

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestOrderShipmentAndInventoryOperations(t *testing.T) {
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
	var userID, actorID, productID, variantID, shippingID, providerID, orderID, paymentID string
	mustScan := func(query string, args []any, dest ...any) {
		t.Helper()
		if e := db.QueryRow(ctx, query, args...).Scan(dest...); e != nil {
			t.Fatal(e)
		}
	}
	mustScan(`INSERT INTO users(phone,first_name)VALUES($1,'Buyer')RETURNING id::text`, []any{fmt.Sprintf("+989%09d", suffix%1_000_000_000)}, &userID)
	mustScan(`INSERT INTO users(phone,first_name)VALUES($1,'Operator')RETURNING id::text`, []any{fmt.Sprintf("+988%09d", suffix%1_000_000_000)}, &actorID)
	mustScan(`INSERT INTO products(slug,name,state,published_at)VALUES($1,'Operations product','active',now())RETURNING id::text`, []any{fmt.Sprintf("operations-%d", suffix)}, &productID)
	mustScan(`INSERT INTO product_variants(product_id,sku,title)VALUES($1,$2,'Default')RETURNING id::text`, []any{productID, fmt.Sprintf("OPS-%d", suffix)}, &variantID)
	if _, err = db.Exec(ctx, `INSERT INTO inventory(variant_id,on_hand)VALUES($1,5)`, variantID); err != nil {
		t.Fatal(err)
	}
	mustScan(`INSERT INTO shipping_methods(code,name)VALUES($1,'Test shipping')RETURNING id::text`, []any{fmt.Sprintf("ops-%d", suffix)}, &shippingID)
	mustScan(`INSERT INTO payment_providers(code,name)VALUES($1,'Test provider')RETURNING id::text`, []any{fmt.Sprintf("ops-%d", suffix)}, &providerID)
	mustScan(`INSERT INTO orders(user_id,address_snapshot,shipping_method_id,status,subtotal_rial,idempotency_key)VALUES($1,'{"recipient_name":"Buyer","phone":"+989121234567","province":"Tehran","city":"Tehran","address":"Test","postal_code":"123"}',$2,'paid',1000,$3)RETURNING id::text`, []any{userID, shippingID, fmt.Sprintf("ops-order-%d", suffix)}, &orderID)
	if _, err = db.Exec(ctx, `INSERT INTO order_items(order_id,variant_id,product_name,variant_title,sku,unit_price_rial,quantity)VALUES($1,$2,'Operations product','Default',$3,1000,1)`, orderID, variantID, fmt.Sprintf("OPS-%d", suffix)); err != nil {
		t.Fatal(err)
	}
	mustScan(`INSERT INTO payments(order_id,provider_id,authority,amount_rial,status,idempotency_key,verified_at)VALUES($1,$2,$3,1000,'succeeded',$4,now())RETURNING id::text`, []any{orderID, providerID, fmt.Sprintf("authority-%d", suffix), fmt.Sprintf("ops-payment-%d", suffix)}, &paymentID)
	if _, err = db.Exec(ctx, `INSERT INTO payment_events(payment_id,event_type,payload)VALUES($1,'succeeded','{}')`, paymentID); err != nil {
		t.Fatal(err)
	}

	service := Service{DB: db}
	detail, err := service.Order(ctx, orderID)
	if err != nil || len(detail.Items) != 1 || len(detail.Payments) != 1 || len(detail.Payments[0].Events) != 1 {
		t.Fatalf("detail=%+v err=%v", detail, err)
	}
	if err = service.UpdateShipment(ctx, orderID, actorID, "post", "TRACK-1", "ready"); err != nil {
		t.Fatal(err)
	}
	if err = service.UpdateShipment(ctx, orderID, actorID, "post", "TRACK-1", "shipped"); err != nil {
		t.Fatal(err)
	}
	if err = service.UpdateShipment(ctx, orderID, actorID, "post", "TRACK-1", "delivered"); err != nil {
		t.Fatal(err)
	}
	detail, err = service.Order(ctx, orderID)
	if err != nil || detail.Status != "delivered" || len(detail.Shipments) != 1 || detail.Shipments[0].TrackingCode != "TRACK-1" {
		t.Fatalf("shipment detail=%+v err=%v", detail, err)
	}
	orders, err := service.Orders(ctx, OrderFilter{Query: "Buyer", Status: "delivered", PaymentStatus: "succeeded", Limit: 10})
	if err != nil || orders.Total != 1 || len(orders.Items) != 1 {
		t.Fatalf("orders=%+v err=%v", orders, err)
	}
	adjusted, err := service.AdjustInventory(ctx, variantID, -2, "damage")
	if err != nil || adjusted.OnHand != 3 {
		t.Fatalf("adjusted=%+v err=%v", adjusted, err)
	}
	if _, err = service.AdjustInventory(ctx, variantID, -4, "invalid"); !errors.Is(err, ErrConflict) {
		t.Fatalf("expected conflict, got %v", err)
	}
	page, err := service.Inventory(ctx, InventoryFilter{Query: "OPS-", Limit: 10})
	if err != nil || page.Total != 1 || len(page.Items) != 1 {
		t.Fatalf("inventory=%+v err=%v", page, err)
	}
	movements, err := service.InventoryMovements(ctx, variantID, 10)
	if err != nil || len(movements) != 1 || movements[0].Delta != -2 {
		t.Fatalf("movements=%+v err=%v", movements, err)
	}
	var pendingOrderID, pendingItemID, pendingPaymentID string
	mustScan(`INSERT INTO orders(user_id,address_snapshot,shipping_method_id,status,subtotal_rial,idempotency_key)VALUES($1,'{"recipient_name":"Buyer"}',$2,'pending_payment',1000,$3)RETURNING id::text`, []any{userID, shippingID, fmt.Sprintf("ops-pending-%d", suffix)}, &pendingOrderID)
	mustScan(`INSERT INTO order_items(order_id,variant_id,product_name,variant_title,sku,unit_price_rial,quantity)VALUES($1,$2,'Operations product','Default',$3,1000,1)RETURNING id::text`, []any{pendingOrderID, variantID, fmt.Sprintf("OPS-%d", suffix)}, &pendingItemID)
	if _, err = db.Exec(ctx, `UPDATE inventory SET reserved=1 WHERE variant_id=$1`, variantID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO inventory_reservations(order_item_id,variant_id,quantity,expires_at)VALUES($1,$2,1,now()+interval '30 minutes')`, pendingItemID, variantID); err != nil {
		t.Fatal(err)
	}
	mustScan(`INSERT INTO payments(order_id,provider_id,authority,amount_rial,status,idempotency_key)VALUES($1,$2,$3,1000,'initiated',$4)RETURNING id::text`, []any{pendingOrderID, providerID, fmt.Sprintf("pending-authority-%d", suffix), fmt.Sprintf("ops-pending-payment-%d", suffix)}, &pendingPaymentID)
	if err = service.UpdateOrderStatus(ctx, pendingOrderID, actorID, "cancelled", "operator request"); err != nil {
		t.Fatal(err)
	}
	var reserved int
	var reservationStatus, paymentStatus string
	var cancellationEvents int
	if err = db.QueryRow(ctx, `SELECT i.reserved,r.status,p.status,(SELECT count(*) FROM payment_events WHERE payment_id=p.id AND event_type='cancelled') FROM inventory i JOIN inventory_reservations r ON r.variant_id=i.variant_id JOIN payments p ON p.id=$2 WHERE i.variant_id=$1 AND r.order_item_id=$3`, variantID, pendingPaymentID, pendingItemID).Scan(&reserved, &reservationStatus, &paymentStatus, &cancellationEvents); err != nil {
		t.Fatal(err)
	}
	if reserved != 0 || reservationStatus != "released" || paymentStatus != "cancelled" || cancellationEvents != 1 {
		t.Fatalf("cancel did not release commerce state: reserved=%d reservation=%s payment=%s events=%d", reserved, reservationStatus, paymentStatus, cancellationEvents)
	}
	if err = service.UpdateOrderStatus(ctx, orderID, actorID, "processing", "invalid rollback"); !errors.Is(err, ErrInvalidTransition) {
		t.Fatalf("expected invalid transition, got %v", err)
	}
}

package commerce

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"commerce-platform/backend/internal/payment"
	"commerce-platform/backend/internal/promotions"
	"github.com/jackc/pgx/v5/pgxpool"
)

// TestCheckoutLifecycle runs only against an explicitly disposable database.
// It verifies the SQL contract from cart reservation through payment commit.
func TestCheckoutLifecycle(t *testing.T) {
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
	var userID, productID, variantID, addressID string
	if err = db.QueryRow(ctx, `INSERT INTO users(phone,first_name)VALUES($1,'Commerce test')RETURNING id::text`, fmt.Sprintf("+989%09d", suffix%1_000_000_000)).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `INSERT INTO products(slug,name,state,published_at)VALUES($1,'Synthetic checkout product','active',now())RETURNING id::text`, fmt.Sprintf("commerce-test-%d", suffix)).Scan(&productID); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `INSERT INTO product_variants(product_id,sku,title)VALUES($1,$2,'Default')RETURNING id::text`, productID, fmt.Sprintf("TEST-%d", suffix)).Scan(&variantID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO variant_prices(variant_id,price_rial)VALUES($1,1250000)`, variantID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO inventory(variant_id,on_hand)VALUES($1,5)`, variantID); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(ctx, `INSERT INTO addresses(user_id,recipient_name,phone,province,city,street_address,postal_code)VALUES($1,'Test buyer','+989121234567','Tehran','Tehran','Test address','1234567890')RETURNING id::text`, userID).Scan(&addressID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO shipping_methods(code,name,base_price_rial)VALUES('test-shipping','Test shipping',100000)ON CONFLICT(code)DO UPDATE SET is_active=true`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO payment_providers(code,name)VALUES('mock','Mock')ON CONFLICT(code)DO UPDATE SET is_active=true`); err != nil {
		t.Fatal(err)
	}
	var promotionID string
	if err = db.QueryRow(ctx, `INSERT INTO promotions(code,name,kind,value,starts_at,ends_at,usage_limit,per_user_limit)VALUES($1,'Integration discount','percent',10,now()-interval '1 hour',now()+interval '1 day',10,1)RETURNING id::text`, fmt.Sprintf("SAVE%d", suffix%1_000_000)).Scan(&promotionID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO promotion_products(promotion_id,product_id)VALUES($1,$2)`, promotionID, productID); err != nil {
		t.Fatal(err)
	}

	promotionService := promotions.New(db)
	service := Service{DB: db, Payment: payment.Mock{BaseURL: "http://api.test"}, PaymentName: "mock", PublicAPIURL: "http://api.test", AppOrigin: "http://app.test", Promotions: promotionService}
	cart, err := service.AddCartItem(ctx, userID, productID, variantID, 2)
	if err != nil || cart.ItemCount != 2 || cart.SubtotalRial != 2_500_000 {
		t.Fatalf("add cart: cart=%+v err=%v", cart, err)
	}
	quote, err := service.PromotionQuote(ctx, userID, fmt.Sprintf("save%d", suffix%1_000_000), "test-shipping")
	if err != nil || quote.AmountRial != 250_000 || quote.TotalRial != 2_350_000 {
		t.Fatalf("promotion quote: quote=%+v err=%v", quote, err)
	}
	order, err := service.CreateOrder(ctx, userID, addressID, "test-shipping", quote.Code, "integration", fmt.Sprintf("checkout-%d", suffix))
	if err != nil {
		t.Fatal(err)
	}
	if order.Status != "pending_payment" || order.DiscountRial != 250_000 || order.TotalRial != 2_350_000 || order.PaymentURL == "" {
		t.Fatalf("unexpected created order: %+v", order)
	}
	var authority string
	if err = db.QueryRow(ctx, `SELECT authority FROM payments WHERE order_id=$1`, order.ID).Scan(&authority); err != nil {
		t.Fatal(err)
	}
	completed, err := service.CompletePayment(ctx, authority, true)
	if err != nil || completed.Status != "paid" {
		t.Fatalf("complete payment: order=%+v err=%v", completed, err)
	}
	detail, err := service.Order(ctx, userID, order.ID)
	if err != nil || detail.Address == nil || len(detail.Items) != 1 || detail.Items[0].Quantity != 2 {
		t.Fatalf("order detail: order=%+v err=%v", detail, err)
	}
	var onHand, reserved int
	var reservationStatus string
	if err = db.QueryRow(ctx, `SELECT i.on_hand,i.reserved,r.status FROM inventory i JOIN inventory_reservations r ON r.variant_id=i.variant_id WHERE i.variant_id=$1`, variantID).Scan(&onHand, &reserved, &reservationStatus); err != nil {
		t.Fatal(err)
	}
	if onHand != 3 || reserved != 0 || reservationStatus != "committed" {
		t.Fatalf("inventory not committed: on_hand=%d reserved=%d status=%s", onHand, reserved, reservationStatus)
	}
	var redemptions int
	if err = db.QueryRow(ctx, `SELECT count(*) FROM promotion_redemptions WHERE promotion_id=$1 AND order_id=$2 AND user_id=$3`, promotionID, order.ID, userID).Scan(&redemptions); err != nil || redemptions != 1 {
		t.Fatalf("promotion redemption not recorded: count=%d err=%v", redemptions, err)
	}
	// Delivery collection is separate from zero-cost shipping and survives edits.
	if _, err = db.Exec(ctx, `UPDATE shipping_methods SET base_price_rial=0,free_from_subtotal_rial=NULL,pay_on_delivery=true WHERE code='test-shipping'`); err != nil {
		t.Fatal(err)
	}
	methods, err := service.ShippingMethods(ctx, 1000)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, m := range methods {
		if m.Code == "test-shipping" {
			found = m.PayOnDelivery && m.PriceRial == 0
		}
	}
	if !found {
		t.Fatal("delivery collection missing from shipping quote")
	}
	if _, err = service.AddCartItem(ctx, userID, productID, variantID, 1); err != nil {
		t.Fatal(err)
	}
	collected, err := service.CreateOrder(ctx, userID, addressID, "test-shipping", "", "", fmt.Sprintf("collect-%d", suffix))
	if err != nil || !collected.ShippingPayOnDelivery || collected.ShippingRial != 0 {
		t.Fatalf("delivery order: %+v %v", collected, err)
	}
	if _, err = db.Exec(ctx, `UPDATE shipping_methods SET pay_on_delivery=false WHERE code='test-shipping'`); err != nil {
		t.Fatal(err)
	}
	snapshotOrder, err := service.Order(ctx, userID, collected.ID)
	if err != nil || !snapshotOrder.ShippingPayOnDelivery {
		t.Fatalf("delivery snapshot lost after method edit: %+v %v", snapshotOrder, err)
	}

}

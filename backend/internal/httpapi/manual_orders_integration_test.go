package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"commerce-platform/backend/internal/auth"
	"commerce-platform/backend/internal/catalog"
	"commerce-platform/backend/internal/commerce"
	"commerce-platform/backend/internal/operations"
	"commerce-platform/backend/internal/payment"
	"github.com/jackc/pgx/v5/pgxpool"
)

type manualTestPayment struct{ calls atomic.Int32 }

func (p *manualTestPayment) Create(ctx context.Context, in payment.Request) (payment.Result, error) {
	p.calls.Add(1)
	return (payment.Mock{BaseURL: "https://shop.test"}).Create(ctx, in)
}
func (*manualTestPayment) Verify(ctx context.Context, authority string, amount int64) error {
	return (payment.Mock{}).Verify(ctx, authority, amount)
}

func TestManualOrderPaymentLifecycle(t *testing.T) {
	for _, connections := range []int32{1, 4} {
		t.Run(fmt.Sprintf("connections-%d", connections), func(t *testing.T) { testManualOrderPaymentLifecycle(t, connections) })
	}
}
func testManualOrderPaymentLifecycle(t *testing.T, connections int32) {
	database := os.Getenv("TEST_DATABASE_URL")
	if database == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	config, err := pgxpool.ParseConfig(database)
	if err != nil {
		t.Fatal(err)
	}
	config.MaxConns = connections
	db, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	one := func(query string, args ...any) string {
		t.Helper()
		var id string
		if err := db.QueryRow(ctx, query, args...).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	suffix := time.Now().UnixNano()
	actor := one("INSERT INTO users(phone) VALUES($1) RETURNING id::text", fmt.Sprintf("+988%09d", suffix%1000000000))
	role := one("INSERT INTO roles(code,title) VALUES($1,'Manual order operator') RETURNING id::text", fmt.Sprintf("manual-%d", suffix))
	exec("INSERT INTO user_roles(user_id,role_id) VALUES($1,$2)", actor, role)
	exec("INSERT INTO role_permissions(role_id,permission_id) SELECT $1,id FROM permissions WHERE code IN ('orders.read','orders.write')", role)
	phone := fmt.Sprintf("+989%09d", suffix%1000000000)
	buyer := one("INSERT INTO users(phone,first_name) VALUES($1,'Existing customer') RETURNING id::text", phone)
	exec("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='customer'", buyer)
	shipping := "manual-shipping-" + fmt.Sprint(suffix)
	exec("INSERT INTO shipping_methods(code,name,base_price_rial) VALUES($1,'Manual test shipping',1000)", shipping)
	product := one("INSERT INTO products(name,slug,state) VALUES('Manual test product',$1,'active') RETURNING id::text", fmt.Sprintf("manual-product-%d", suffix))
	variant := one("INSERT INTO product_variants(product_id,sku,title) VALUES($1,$2,'Blue') RETURNING id::text", product, fmt.Sprintf("MANUAL-%d", suffix))
	exec("INSERT INTO variant_prices(variant_id,price_rial) VALUES($1,10000)", variant)
	exec("INSERT INTO inventory(variant_id,on_hand) VALUES($1,10)", variant)
	draft := one("INSERT INTO products(name,slug,state) VALUES('Hidden draft',$1,'draft') RETURNING id::text", fmt.Sprintf("manual-draft-%d", suffix))
	draftVariant := one("INSERT INTO product_variants(product_id,sku) VALUES($1,$2) RETURNING id::text", draft, fmt.Sprintf("DRAFT-%d", suffix))
	provider := &manualTestPayment{}
	service := &commerce.Service{DB: db, Payment: provider, PaymentName: "mock", AppOrigin: "https://shop.test", PublicAPIURL: "https://api.test"}
	if _, err = service.AddCartItem(ctx, buyer, product, variant, 3); err != nil {
		t.Fatal(err)
	}
	tokens := auth.NewTokenService("manual-test-access", "manual-test-refresh", time.Hour, time.Hour)
	server := &Server{db: db, commerce: service, tokens: tokens, permissions: auth.NewPermissionService(db), catalogAdmin: catalog.NewAdminService(db), operations: &operations.Service{DB: db}, mockPayment: true}
	router := server.Router("https://shop.test")
	actorToken, _, err := tokens.Pair(actor, "customer") // Database permissions authorize this operator.
	if err != nil {
		t.Fatal(err)
	}
	buyerToken, _, err := tokens.Pair(buyer, "administrator") // JWT labels cannot grant permissions.
	if err != nil {
		t.Fatal(err)
	}
	request := func(method, path, body, key, token string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Idempotency-Key", key)
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}
	override := int64(500)
	input := commerce.ManualOrderInput{Phone: phone, Address: commerce.Address{RecipientName: "گیرنده آزمایشی", Phone: phone, Province: "تهران", City: "تهران", Address: "خیابان آزمایشی پلاک ۱۰", PostalCode: "1234567890"}, Items: []commerce.ManualOrderItem{{VariantID: variant, Quantity: 2}}, ShippingMethod: shipping, ShippingRial: &override, DiscountRial: 200, Note: "Manual order test"}
	payload, _ := json.Marshal(input)
	if rec := request("POST", "/api/v1/admin/orders", string(payload), "request-1", ""); rec.Code != 401 {
		t.Fatalf("anonymous create=%d %s", rec.Code, rec.Body)
	}
	if rec := request("POST", "/api/v1/admin/orders", string(payload), "request-1", buyerToken); rec.Code != 403 {
		t.Fatalf("customer create=%d %s", rec.Code, rec.Body)
	}
	products := request("GET", "/api/v1/admin/order-products?state=draft&include_drafts=true", "", "", actorToken)
	if products.Code != 200 || !strings.Contains(products.Body.String(), variant) || strings.Contains(products.Body.String(), draftVariant) {
		t.Fatalf("operator catalog=%d %s", products.Code, products.Body)
	}
	results := make(chan *httptest.ResponseRecorder, 2)
	var group sync.WaitGroup
	for i := 0; i < 2; i++ {
		group.Add(1)
		go func() {
			defer group.Done()
			results <- request("POST", "/api/v1/admin/orders", string(payload), "request-1", actorToken)
		}()
	}
	group.Wait()
	close(results)
	var created struct {
		Data struct {
			Order       commerce.ManualPaymentPage
			PaymentLink string `json:"payment_link"`
		}
	}
	for rec := range results {
		if rec.Code != 201 {
			t.Fatalf("create=%d %s", rec.Code, rec.Body)
		}
		var result struct {
			Data struct {
				Order       commerce.ManualPaymentPage
				PaymentLink string `json:"payment_link"`
			}
		}
		if err = json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		if created.Data.Order.ID != "" && result.Data.Order.ID != created.Data.Order.ID {
			t.Fatal("duplicate order created")
		}
		created = result
	}
	id := created.Data.Order.ID
	if created.Data.Order.TotalRial != 20300 || !created.Data.Order.CanPay || provider.calls.Load() != 0 {
		t.Fatalf("creation=%+v gateway calls=%d", created, provider.calls.Load())
	}
	checkStock := func(wantHand, wantReserved int) {
		t.Helper()
		var hand, reserved int
		if err = db.QueryRow(ctx, "SELECT on_hand,reserved FROM inventory WHERE variant_id=$1", variant).Scan(&hand, &reserved); err != nil || hand != wantHand || reserved != wantReserved {
			t.Fatalf("stock=%d/%d want=%d/%d err=%v", hand, reserved, wantHand, wantReserved, err)
		}
	}
	checkStock(10, 2)
	var cartQty int
	var name string
	var verified bool
	if err = db.QueryRow(ctx, "SELECT ci.quantity,u.first_name,u.phone_verified_at IS NOT NULL FROM carts c JOIN cart_items ci ON ci.cart_id=c.id JOIN users u ON u.id=c.user_id WHERE c.user_id=$1 AND c.status='active'", buyer).Scan(&cartQty, &name, &verified); err != nil || cartQty != 3 || name != "Existing customer" || verified {
		t.Fatalf("customer/cart changed: %d %s %v %v", cartQty, name, verified, err)
	}
	changed := input
	changed.Note = "changed"
	changedPayload, _ := json.Marshal(changed)
	if rec := request("POST", "/api/v1/admin/orders", string(changedPayload), "request-1", actorToken); rec.Code != 409 {
		t.Fatalf("changed idempotency payload=%d", rec.Code)
	}
	paymentURL, _ := url.Parse(created.Data.PaymentLink)
	pieces := strings.Split(paymentURL.Path, "/")
	token := pieces[len(pieces)-1]
	publicPath := "/api/v1/order-payment-links/" + id + "/" + token
	if rec := request("GET", publicPath+"bad", "", "", ""); rec.Code != 404 {
		t.Fatalf("forged link=%d", rec.Code)
	}
	page := request("GET", publicPath, "", "", "")
	if page.Code != 200 || strings.Contains(page.Body.String(), phone) || strings.Contains(page.Body.String(), "address") {
		t.Fatalf("public summary=%d %s", page.Code, page.Body)
	}
	payResults := make(chan *httptest.ResponseRecorder, 2)
	for i := 0; i < 2; i++ {
		group.Add(1)
		go func(i int) {
			defer group.Done()
			payResults <- request("POST", publicPath, "", fmt.Sprintf("attempt-%d", i), "")
		}(i)
	}
	group.Wait()
	close(payResults)
	for rec := range payResults {
		if rec.Code != 200 {
			t.Fatalf("start payment=%d %s", rec.Code, rec.Body)
		}
	}
	if provider.calls.Load() != 1 {
		t.Fatalf("gateway calls=%d", provider.calls.Load())
	}
	var authority string
	if err = db.QueryRow(ctx, "SELECT authority FROM payments WHERE order_id=$1", id).Scan(&authority); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		rec := request("GET", "/api/v1/payments/callback?authority="+url.QueryEscape(authority)+"&success=1", "", "", "")
		if rec.Code != 303 || rec.Header().Get("Location") != created.Data.PaymentLink {
			t.Fatalf("callback=%d %s", rec.Code, rec.Header().Get("Location"))
		}
	}
	checkStock(8, 0)
	page = request("GET", publicPath, "", "", "")
	if page.Code != 200 || !strings.Contains(page.Body.String(), `"status":"paid"`) || strings.Contains(page.Body.String(), `"can_pay":true`) {
		t.Fatalf("paid page=%s", page.Body)
	}
	if rec := request("POST", publicPath, "", "after-paid", ""); rec.Code != 409 {
		t.Fatalf("paid replay=%d", rec.Code)
	}
	invalidCases := []func(*commerce.ManualOrderInput){
		func(in *commerce.ManualOrderInput) { in.Items[0].Quantity = 0 },
		func(in *commerce.ManualOrderInput) { in.Items = append(in.Items, in.Items[0]) },
		func(in *commerce.ManualOrderInput) { in.Items = nil },
		func(in *commerce.ManualOrderInput) { value := int64(-1); in.ShippingRial = &value },
		func(in *commerce.ManualOrderInput) { in.DiscountRial = -1 },
		func(in *commerce.ManualOrderInput) { in.Phone = "invalid" },
	}
	for index, invalid := range invalidCases {
		var bad commerce.ManualOrderInput
		if err = json.Unmarshal(payload, &bad); err != nil {
			t.Fatal(err)
		}
		invalid(&bad)
		raw, _ := json.Marshal(bad)
		rec := request("POST", "/api/v1/admin/orders", string(raw), fmt.Sprintf("invalid-%d", index), actorToken)
		if rec.Code != 422 {
			t.Fatalf("invalid case %d status=%d body=%s", index, rec.Code, rec.Body)
		}
		checkStock(8, 0)
	}
	expired := request("POST", "/api/v1/admin/orders", string(payload), "expiry", actorToken)
	if expired.Code != 201 {
		t.Fatalf("expiry order=%d %s", expired.Code, expired.Body)
	}
	if err = json.Unmarshal(expired.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	expiredID := created.Data.Order.ID
	exec("UPDATE manual_orders SET expires_at=now()-interval '1 second' WHERE order_id=$1", expiredID)
	exec("UPDATE inventory_reservations SET expires_at=now()-interval '1 second' WHERE order_item_id IN(SELECT id FROM order_items WHERE order_id=$1)", expiredID)
	expiredPath := "/api/v1/order-payment-links/" + expiredID + "/" + tokens.OrderPaymentToken(expiredID)
	if rec := request("POST", expiredPath, "", "expired-attempt", ""); rec.Code != 409 {
		t.Fatalf("expired payment=%d", rec.Code)
	}
	if _, err = service.ReleaseExpiredReservations(ctx); err != nil {
		t.Fatal(err)
	}
	checkStock(8, 0)
	// A failed request rolls back the new customer and all stock changes.
	bad := input
	bad.Phone = fmt.Sprintf("+989%09d", (suffix+1)%1000000000)
	bad.Items = []commerce.ManualOrderItem{{VariantID: variant, Quantity: 100}}
	badPayload, _ := json.Marshal(bad)
	if rec := request("POST", "/api/v1/admin/orders", string(badPayload), "bad-stock", actorToken); rec.Code != 409 {
		t.Fatalf("out of stock=%d %s", rec.Code, rec.Body)
	}
	var exists bool
	if err = db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM users WHERE phone=$1)", bad.Phone).Scan(&exists); err != nil || exists {
		t.Fatalf("failed order left customer=%v err=%v", exists, err)
	}
	checkStock(8, 0)
}

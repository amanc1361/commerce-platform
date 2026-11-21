package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/dysonkala/platform/backend/internal/aftersales"
	"github.com/dysonkala/platform/backend/internal/auth"
	"github.com/dysonkala/platform/backend/internal/commerce"
	"github.com/dysonkala/platform/backend/internal/payment"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestCustomerPurchaseLifecycle(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	service := &commerce.Service{DB: db, Payment: payment.Mock{BaseURL: "http://localhost"}, PaymentName: "mock"}
	server := &Server{db: db, commerce: service}
	now := time.Now().UnixNano()
	one := func(sql string, args ...any) string {
		t.Helper()
		var value string
		if e := db.QueryRow(ctx, sql, args...).Scan(&value); e != nil {
			t.Fatal(e)
		}
		return value
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, e := db.Exec(ctx, sql, args...); e != nil {
			t.Fatal(e)
		}
	}
	user := one(`INSERT INTO users(phone) VALUES($1) RETURNING id::text`, fmt.Sprintf("+989%09d", now%1000000000))
	product := one(`INSERT INTO products(name,slug,state,published_at) VALUES('Test food',$1,'active',now()) RETURNING id::text`, user)
	address := one(`INSERT INTO addresses(user_id,recipient_name,phone,province,city,street_address) VALUES($1,'Buyer','+989123456789','Tehran','Tehran','Test street') RETURNING id::text`, user)
	call := func(handler http.HandlerFunc, method, id, body, key string, expected int) []byte {
		t.Helper()
		req := httptest.NewRequest(method, "/", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Idempotency-Key", key)
		route := chi.NewRouteContext()
		route.URLParams.Add("id", id)
		req = req.WithContext(context.WithValue(context.WithValue(ctx, chi.RouteCtxKey, route), authContextKey{}, auth.Claims{UserID: user}))
		res := httptest.NewRecorder()
		handler(res, req)
		if res.Code != expected {
			t.Fatalf("%s %s: %d %s", method, id, res.Code, res.Body.String())
		}
		return res.Body.Bytes()
	}
	variant := func(step, prev int) string {
		t.Helper()
		id := one(`INSERT INTO product_variants(product_id,sku) VALUES($1,$2) RETURNING id::text`, product, fmt.Sprintf("%s-%d", user, step))
		call(server.bulkStock, "PUT", id, fmt.Sprintf(`{"step":%d,"grams":2000,"previous":%d,"price_per_kg":10000}`, step, prev), "", 200)
		return id
	}
	loose := variant(50, 0)
	pack := variant(500, 2000)
	call(server.walletSettings, "PUT", "", `{"enabled":true}`, "", 204)
	for i := 0; i < 2; i++ {
		call(server.walletCredit, "POST", user, `{"amount":30000,"reason":"test credit"}`, user, 204)
	}
	check := func(balance, grams, held int) {
		t.Helper()
		var a, b, c int
		if e := db.QueryRow(ctx, `SELECT balance,grams,reserved_grams FROM wallets,bulk_stock WHERE user_id=$1 AND product_id=$2`, user, product).Scan(&a, &b, &c); e != nil || a != balance || b != grams || c != held {
			t.Fatalf("wallet/bin=%d/%d/%d expected %d/%d/%d err=%v", a, b, c, balance, grams, held, e)
		}
	}
	add := func(id string, n int) {
		t.Helper()
		if _, e := service.AddCartItem(ctx, user, product, id, n); e != nil {
			t.Fatal(e)
		}
	}
	buy := func(key string, amount int64) commerce.Order {
		t.Helper()
		o, e := service.CreateOrderWithAttribution(ctx, user, address, "standard", "", "", user+key, "", amount)
		if e != nil {
			t.Fatal(e)
		}
		return o
	}
	add(loose, 15)
	add(pack, 1)
	paid := buy("-full", 12500)
	if paid.Status != "paid" {
		t.Fatal(paid)
	}
	check(17500, 750, 0)
	buy("-full", 12500)
	check(17500, 750, 0)
	var preview struct{ Data struct{ Token string } }
	if e := json.Unmarshal(call(server.reorder, "GET", paid.ID, "", "", 200), &preview); e != nil {
		t.Fatal(e)
	}
	for i := 0; i < 2; i++ {
		call(server.reorder, "POST", paid.ID, fmt.Sprintf(`{"token":"%s"}`, preview.Data.Token), user, 200)
	}
	cart, e := service.Cart(ctx, user)
	if e != nil {
		t.Fatal(e)
	}
	weight := 0
	for _, item := range cart.Items {
		weight += item.Quantity * item.SaleStepGrams
	}
	if weight != 750 {
		t.Fatalf("reorder exceeded remaining shared bin or duplicated lines: %d grams", weight)
	}
	call(server.adminCustomers, "GET", "", "", "", 200)
	call(server.customerHistory, "GET", user, "", "", 200)
	call(server.customerSummary, "GET", user, "", "", 200)
	call(server.wallet, "GET", user, "", "", 200)
	_, err = service.SetCartItem(ctx, user, loose, 0)
	if err != nil {
		t.Fatal(err)
	}
	_, err = service.SetCartItem(ctx, user, pack, 0)
	if err != nil {
		t.Fatal(err)
	}
	add(pack, 1)
	mixed := buy("-mixed", 2000)
	check(15500, 750, 500)
	authority := one(`SELECT authority FROM payments WHERE order_id=$1 AND amount_rial=3000`, mixed.ID)
	if _, e := service.CompletePayment(ctx, authority, false); e != nil {
		t.Fatal(e)
	}
	check(17500, 750, 0)
	add(pack, 1)
	mixed = buy("-verified", 2000)
	authority = one(`SELECT authority FROM payments WHERE order_id=$1 AND amount_rial=3000`, mixed.ID)
	if _, e := service.CompletePayment(ctx, authority, true); e != nil {
		t.Fatal(e)
	}
	check(15500, 250, 0)
	exec(`UPDATE orders SET status='delivered' WHERE id=$1`, mixed.ID)
	item := one(`SELECT id::text FROM order_items WHERE order_id=$1`, mixed.ID)
	after := aftersales.New(db)
	ret, e := after.Create(ctx, user, mixed.ID, "return test", []aftersales.ItemInput{{OrderItemID: item, Quantity: 1}})
	if e != nil {
		t.Fatal(e)
	}
	for _, state := range []string{"approved", "received"} {
		if _, e = after.Transition(ctx, ret.ID, state, true); e != nil {
			t.Fatal(e)
		}
	}
	for i := 0; i < 2; i++ {
		if _, e = after.Refund(ctx, ret.ID, 5000, "succeeded", "", user+"-refund", true); e != nil {
			t.Fatal(e)
		}
	}
	check(20500, 750, 0)
	// Expiry releases every reservation and the wallet debit for a mixed-size basket.
	add(loose, 5)
	add(pack, 1)
	pending := buy("-expire", 1000)
	check(19500, 750, 750)
	exec(`UPDATE inventory_reservations SET expires_at=now()-interval '1 minute' WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=$1)`, pending.ID)
	if _, e = service.ReleaseExpiredReservations(ctx); e != nil {
		t.Fatal(e)
	}
	check(20500, 750, 0)
	// Both variants individually fit, but together they cannot exceed the same bin.
	add(pack, 1)
	if _, e = service.AddCartItem(ctx, user, product, loose, 6); e == nil {
		t.Fatal("shared bin allowed excess grams across cart lines")
	}
	check(20500, 750, 0)
}

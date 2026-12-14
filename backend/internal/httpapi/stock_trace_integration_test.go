package httpapi

import (
	"commerce-platform/backend/internal/operations"
	"commerce-platform/backend/internal/stocktrace"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"commerce-platform/backend/internal/aftersales"
	"commerce-platform/backend/internal/auth"
	"commerce-platform/backend/internal/commerce"
	"commerce-platform/backend/internal/payment"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestStockTraceLifecycle(t *testing.T) {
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

	variant := func(sku string) string {
		t.Helper()
		id := one(`INSERT INTO product_variants(product_id,sku) VALUES($1,$2) RETURNING id::text`, product, user+sku)
		exec(`INSERT INTO inventory(variant_id) VALUES($1)`, id)
		exec(`INSERT INTO variant_prices(variant_id,price_rial) VALUES($1,1000)`, id)
		return id
	}
	serial, lot := variant("serial"), variant("lot")
	receipt := func(id string, body stockReceipt, key string, status int) {
		t.Helper()
		raw, e := json.Marshal(body)
		if e != nil {
			t.Fatal(e)
		}
		call(server.receiveStock, "POST", id, string(raw), key, status)
	}
	uuid := func() string { return one(`SELECT gen_random_uuid()::text`) }
	existing := variant("existing")
	exec(`UPDATE inventory SET on_hand=2 WHERE variant_id=$1`, existing)
	receipt(existing, stockReceipt{Mode: "serial", Codes: []string{user + "-a"}, Quantity: 1, Existing: true}, uuid(), 409)
	receipt(existing, stockReceipt{Mode: "serial", Codes: []string{user + "-a", user + "-b"}, Quantity: 2, Existing: true}, uuid(), 204)
	if got := one(`SELECT on_hand::text FROM inventory WHERE variant_id=$1`, existing); got != "2" {
		t.Fatalf("existing stock counted twice: %s", got)
	}
	first := stockReceipt{Mode: "serial", Codes: []string{user + "-1", user + "-2"}, Quantity: 2}
	key := uuid()
	receipt(serial, first, key, 204)
	receipt(serial, first, key, 204)
	receipt(serial, first, uuid(), 409)
	later := one(`SELECT (trace_today()+20)::text`)
	soon := one(`SELECT (trace_today()+2)::text`)
	receipt(lot, stockReceipt{Mode: "lot", Codes: []string{"later"}, Quantity: 5, Expires: later}, uuid(), 204)
	receipt(lot, stockReceipt{Mode: "lot", Codes: []string{"early"}, Quantity: 2, Expires: soon}, uuid(), 204)
	if _, e := db.Exec(ctx, `UPDATE inventory SET on_hand=on_hand+1 WHERE variant_id=$1`, lot); e == nil {
		t.Fatal("anonymous stock adjustment succeeded")
	}
	checkout := func() commerce.Order {
		t.Helper()
		for id, n := range map[string]int{serial: 1, lot: 3} {
			if _, e := service.AddCartItem(ctx, user, product, id, n); e != nil {
				t.Fatal(e)
			}
		}
		order, e := service.CreateOrder(ctx, user, address, "standard", "", "", uuid())
		if e != nil {
			t.Fatal(e)
		}
		return order
	}
	pending := checkout()
	ops := operations.Service{DB: db}
	if e := ops.UpdateOrderStatus(ctx, pending.ID, user, "cancelled", "test"); e != nil {
		t.Fatal(e)
	}
	if got := one(`SELECT free::text FROM stock_codes WHERE variant_id=$1 AND code='early'`, lot); got != "2" {
		t.Fatal("failed to release lot", got)
	}
	order := checkout()
	authority := one(`SELECT authority FROM payments WHERE order_id=$1`, order.ID)
	if _, e := service.CompletePayment(ctx, authority, true); e != nil {
		t.Fatal(e)
	}
	if e := ops.UpdateOrderStatus(ctx, order.ID, user, "processing", "test"); e != nil {
		t.Fatal(e)
	}
	picks := func() stocktrace.Selection {
		t.Helper()
		lines, e := stocktrace.Lines(ctx, db, order.ID)
		if e != nil {
			t.Fatal(e)
		}
		sel := stocktrace.Selection{}
		for _, l := range lines {
			if sel[l.Item] == nil {
				sel[l.Item] = map[string]int{}
			}
			sel[l.Item][l.Stock] = l.Quantity
		}
		return sel
	}
	earlyID := one(`SELECT id::text FROM stock_codes WHERE variant_id=$1 AND code='early'`, lot)
	if got := one(`SELECT quantity::text FROM stock_allocations WHERE stock_id=$1`, earlyID); got != "2" {
		t.Fatal("FEFO allocation", got)
	}
	ship := func(sel stocktrace.Selection) error {
		return ops.UpdateShipment(ctx, order.ID, user, "post", "tracking", "shipped", sel)
	}
	if !errors.Is(ship(nil), stocktrace.ErrMismatch) {
		t.Fatal("unchecked shipment accepted")
	}
	exec(`UPDATE stock_codes SET expires_on=trace_today()-1 WHERE id=$1`, earlyID)
	if !errors.Is(ship(picks()), stocktrace.ErrMismatch) {
		t.Fatal("expired shipment accepted")
	}
	call(server.replaceExpired, "POST", order.ID, "", "", 200)
	if e := ship(picks()); e != nil {
		t.Fatal(e)
	}
	if e := ops.UpdateShipment(ctx, order.ID, user, "post", "tracking", "delivered"); e != nil {
		t.Fatal(e)
	}
	detail, e := service.Order(ctx, user, order.ID)
	if e != nil || len(detail.StockTrace) != 2 {
		t.Fatalf("customer receipt: %v %#v", e, detail.StockTrace)
	}
	var device stocktrace.Line
	for _, l := range detail.StockTrace {
		if l.Expires == "" {
			device = l
		} else if l.Code != "later" || l.Quantity != 3 {
			t.Fatal("replacement", l)
		}
	}
	after := aftersales.New(db)
	ret, e := after.Create(ctx, user, order.ID, "device return", []aftersales.ItemInput{{OrderItemID: device.Item, Quantity: 1}})
	if e != nil {
		t.Fatal(e)
	}
	if _, e = after.Transition(ctx, ret.ID, "approved", false); e != nil {
		t.Fatal(e)
	}
	if _, e = after.Transition(ctx, ret.ID, "received", true, stocktrace.Selection{device.Item: {earlyID: 1}}); !errors.Is(e, stocktrace.ErrMismatch) {
		t.Fatal("wrong returned serial", e)
	}
	if _, e = after.Transition(ctx, ret.ID, "received", true, stocktrace.Selection{device.Item: {device.Stock: 1}}); e != nil {
		t.Fatal(e)
	}
	record, e := after.AdminReturn(ctx, ret.ID)
	if e != nil || len(record.ReceivedCodes) != 1 || record.ReceivedCodes[0].Code != device.Code {
		t.Fatalf("return trace %+v %v", record, e)
	}
	req := httptest.NewRequest("GET", "/?code="+device.Code, nil)
	res := httptest.NewRecorder()
	server.traceSearch(res, req)
	if res.Code != 200 || !strings.Contains(res.Body.String(), order.ID) || strings.Contains(res.Body.String(), pending.ID) {
		t.Fatal("recall search", res.Body.String())
	}
	if got := one(`SELECT free::text FROM stock_codes WHERE id=$1`, device.Stock); got != "1" {
		t.Fatal("restocked serial", got)
	}
	exec(`UPDATE stock_codes SET expires_on=trace_today()-1 WHERE variant_id=$1`, lot)
	exec(`SELECT retire_expired_stock()`)
	if got := one(`SELECT on_hand::text FROM inventory WHERE variant_id=$1`, lot); got != "0" {
		t.Fatal("expired stock still for sale", got)
	}
}

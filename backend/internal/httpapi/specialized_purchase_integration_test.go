package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"commerce-platform/backend/internal/auth"
	"commerce-platform/backend/internal/commerce"
	"commerce-platform/backend/internal/payment"
	"commerce-platform/backend/internal/storage"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestSpecializedPurchaseEntitlements(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	media, err := storage.NewLocal(t.TempDir(), "https://example.test/media", 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	service := &commerce.Service{DB: db, Payment: payment.Mock{BaseURL: "http://example.test"}, PaymentName: "mock"}
	server := &Server{db: db, commerce: service, media: media}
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
	seed := time.Now().UnixNano()
	buyer := one(`INSERT INTO users(phone) VALUES($1) RETURNING id::text`, fmt.Sprintf("+989%09d", seed%1_000_000_000))
	other := one(`INSERT INTO users(phone) VALUES($1) RETURNING id::text`, fmt.Sprintf("+989%09d", (seed+1)%1_000_000_000))
	create := func(kind, config string) (string, string) {
		t.Helper()
		suffix := fmt.Sprint(time.Now().UnixNano())
		product := one(`INSERT INTO products(name,slug,kind,fulfillment_config) VALUES('Specialized test',$1,$2,$3::jsonb) RETURNING id::text`, "special-"+suffix, kind, config)
		variant := one(`INSERT INTO product_variants(product_id,sku) VALUES($1,$2) RETURNING id::text`, product, "SP-"+suffix)
		exec(`INSERT INTO inventory(variant_id,on_hand) VALUES($1,10)`, variant)
		exec(`INSERT INTO variant_prices(variant_id,price_rial) VALUES($1,10000)`, variant)
		return product, variant
	}
	file := func(product, text string) string {
		t.Helper()
		object, err := media.SavePrivate(ctx, strings.NewReader(text))
		if err != nil {
			t.Fatal(err)
		}
		return one(`INSERT INTO product_download_files(product_id,storage_key,filename,size_bytes,sha256) VALUES($1,$2,'purchase.txt',$3,$4) RETURNING id::text`, product, object.Key, object.Size, object.SHA256)
	}
	call := func(handler http.HandlerFunc, user, item, file, body string) *httptest.ResponseRecorder {
		request := httptest.NewRequest("GET", "/", strings.NewReader(body))
		if body != "" {
			request.Method = "PUT"
		}
		route := chi.NewRouteContext()
		route.URLParams.Add("itemID", item)
		route.URLParams.Add("fileID", file)
		request = request.WithContext(context.WithValue(context.WithValue(ctx, chi.RouteCtxKey, route), authContextKey{}, auth.Claims{UserID: user}))
		response := httptest.NewRecorder()
		handler(response, request)
		return response
	}
	buy := func(product, variant string) commerce.Order {
		t.Helper()
		if _, err := service.AddCartItem(ctx, buyer, product, variant, 1); err != nil {
			t.Fatal(err)
		}
		order, err := service.CreateOrder(ctx, buyer, "", "nonphysical", "", "", fmt.Sprint(time.Now().UnixNano()))
		if err != nil {
			t.Fatal(err)
		}
		if order.ShippingRial != 0 {
			t.Fatal("nonphysical shipping charged")
		}
		return order
	}
	pay := func(order commerce.Order) {
		t.Helper()
		authority := one(`SELECT authority FROM payments WHERE order_id=$1`, order.ID)
		if _, err := service.CompletePayment(ctx, authority, true); err != nil {
			t.Fatal(err)
		}
	}
	product, variant := create("digital", `{"download_limit":2,"access_days":30}`)
	oldFile := file(product, "old private content")
	exec(`UPDATE products SET state='active' WHERE id=$1`, product)
	order := buy(product, variant)
	item := one(`SELECT id::text FROM order_items WHERE order_id=$1`, order.ID)
	if response := call(server.customerDownload, buyer, item, oldFile, ""); response.Code != 403 {
		t.Fatalf("unpaid download: %d %s", response.Code, response.Body)
	}
	pay(order)
	if response := call(server.customerDownload, other, item, oldFile, ""); response.Code != 403 {
		t.Fatalf("other account download: %d", response.Code)
	}
	// Replacing the product's active file cannot rewrite an existing purchase.
	newFile := file(product, "new private content")
	exec(`UPDATE product_download_files SET is_active=false WHERE id=$1`, oldFile)
	exec(`UPDATE products SET fulfillment_config='{"download_limit":5,"access_days":0}' WHERE id=$1`, product)
	responses := make(chan *httptest.ResponseRecorder, 3)
	var group sync.WaitGroup
	for i := 0; i < 3; i++ {
		group.Add(1)
		go func() { defer group.Done(); responses <- call(server.customerDownload, buyer, item, oldFile, "") }()
	}
	group.Wait()
	close(responses)
	success, denied := 0, 0
	for response := range responses {
		switch response.Code {
		case 200:
			success++
			if response.Body.String() != "old private content" || !strings.Contains(response.Header().Get("Cache-Control"), "no-store") {
				t.Fatal("invalid private download response")
			}
		case 403, 429:
			denied++
		default:
			t.Fatalf("concurrent download: %d %s", response.Code, response.Body)
		}
	}
	if success != 2 || denied != 1 {
		t.Fatalf("download limit: success=%d denied=%d", success, denied)
	}
	second := buy(product, variant)
	secondItem := one(`SELECT id::text FROM order_items WHERE order_id=$1`, second.ID)
	if got := one(`SELECT file_id::text FROM order_item_downloads WHERE order_item_id=$1`, secondItem); got != newFile {
		t.Fatal("new purchase retained obsolete file")
	}
	pay(second)
	// Refund entitlement uses the purchased row, independently of download count.
	exec(`UPDATE orders SET status='refunded' WHERE id=$1`, second.ID)
	if response := call(server.customerDownload, buyer, secondItem, newFile, ""); response.Code != 403 {
		t.Fatalf("refunded download: %d %s", response.Code, response.Body)
	}
	serviceProduct, serviceVariant := create("service", `{"mode":"remote","duration_minutes":30,"instructions":"Coordinate after purchase"}`)
	exec(`UPDATE products SET state='active' WHERE id=$1`, serviceProduct)
	serviceOrder := buy(serviceProduct, serviceVariant)
	serviceItem := one(`SELECT id::text FROM order_items WHERE order_id=$1`, serviceOrder.ID)
	pay(serviceOrder)
	if status := one(`SELECT status::text FROM orders WHERE id=$1`, serviceOrder.ID); status != "paid" {
		t.Fatalf("service completed before delivery: %s", status)
	}
	for i, want := range []int{200, 409} {
		response := call(server.adminUpdateFulfillment, buyer, serviceItem, "", `{"status":"completed","revision":1}`)
		if response.Code != want {
			t.Fatalf("service update %d: %d %s", i, response.Code, response.Body)
		}
	}
	if status := one(`SELECT status::text FROM orders WHERE id=$1`, serviceOrder.ID); status != "delivered" {
		t.Fatalf("service not delivered: %s", status)
	}
}

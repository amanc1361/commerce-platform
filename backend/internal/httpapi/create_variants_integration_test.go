package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"commerce-platform/backend/internal/auth"
	"commerce-platform/backend/internal/catalog"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAtomicProductVariants(t *testing.T) {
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
	one := func(sql string, args ...any) string {
		t.Helper()
		var id string
		if e := db.QueryRow(ctx, sql, args...).Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	user := one("INSERT INTO users(phone) VALUES($1) RETURNING id::text", fmt.Sprintf("+989%09d", time.Now().UnixNano()%1000000000))
	axis := one("INSERT INTO attributes(code,name,data_type,is_variant_axis) VALUES($1,'color','option',true) RETURNING id::text", "color-"+user)
	option := func(label string) string {
		return one("INSERT INTO attribute_options(attribute_id,value,label) VALUES($1,$2,$2) RETURNING id::text", axis, label)
	}
	red, blue := option("red"), option("blue")
	server := Server{db: db}
	key := ""
	post := func(body any, status int) string {
		t.Helper()
		payload, e := json.Marshal(body)
		if e != nil {
			t.Fatal(e)
		}
		req := httptest.NewRequest("POST", "/products", bytes.NewReader(payload))
		req.Header.Set("Idempotency-Key", key)
		req = req.WithContext(context.WithValue(ctx, authContextKey{}, auth.Claims{UserID: user}))
		w := httptest.NewRecorder()
		server.adminCreateProduct(w, req)
		if w.Code != status {
			t.Fatalf("status=%d body=%s", w.Code, w.Body)
		}
		return w.Body.String()
	}
	post(map[string]any{"slug": "simple-" + user, "name": "simple", "sku": user + "-taken", "price_rial": 250, "on_hand": 2}, 201)
	key = "matrix-" + user
	rows := []catalog.MatrixRow{
		{SKU: user + "-first", Title: "قرمز", OptionIDs: []string{red}, Price: 10001, Stock: 3},
		{SKU: user + "-taken", Title: "آبی", OptionIDs: []string{blue}, Price: 10002, Stock: 5},
	}
	slug := "matrix-" + user
	body := map[string]any{"slug": slug, "name": "multi", "weight_grams": 150, "variants": rows}
	assertRollback := func() {
		t.Helper()
		if !strings.Contains(post(body, 409), "آبی") {
			t.Fatal("missing failed row label")
		}
		if one("SELECT count(*)::text FROM products WHERE slug=$1", slug) != "0" || one("SELECT count(*)::text FROM product_variants WHERE sku=$1", rows[0].SKU) != "0" {
			t.Fatal("partial product persisted")
		}
	}
	assertRollback()
	rows[1].SKU = user + "-second"
	rows[1].OptionIDs = []string{red}
	assertRollback()
	rows[1].OptionIDs = []string{blue}
	var response struct {
		Data struct {
			ID        string
			VariantID string `json:"variant_id"`
		}
	}
	if err = json.Unmarshal([]byte(post(body, 201)), &response); err != nil {
		t.Fatal(err)
	}
	replay := post(body, 200)
	if !strings.Contains(replay, response.Data.ID) || !strings.Contains(replay, `"replayed":true`) {
		t.Fatal(replay)
	}
	body["name"] = "changed"
	body["slug"] = "changed-" + user
	if !strings.Contains(post(body, 409), "creation_changed") {
		t.Fatal("changed input accepted")
	}
	if one("SELECT count(*)::text FROM audit_logs WHERE entity_id=$1 AND action='product.create'", response.Data.ID) != "1" {
		t.Fatal("duplicate audit")
	}
	if response.Data.VariantID != one("SELECT id::text FROM product_variants WHERE sku=$1", rows[0].SKU) {
		t.Fatal("first model missing")
	}
	for _, row := range rows {
		count := one(`SELECT count(*)::text FROM product_variants v JOIN variant_attribute_values a ON a.variant_id=v.id
   JOIN variant_prices p ON p.variant_id=v.id JOIN inventory i ON i.variant_id=v.id
   JOIN price_history h ON h.variant_id=v.id JOIN inventory_movements m ON m.variant_id=v.id
   WHERE v.product_id=$1 AND v.sku=$2 AND a.option_id=$3 AND p.price_rial=$4 AND h.price_rial=$4
   AND i.on_hand=$5 AND m.delta=$5 AND v.weight_grams=150`, response.Data.ID, row.SKU, row.OptionIDs[0], row.Price, row.Stock)
		if count != "1" {
			t.Fatalf("incomplete model %s", row.SKU)
		}
	}
}

func TestConcurrentProductCreation(t *testing.T) {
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
	server := Server{db: db}
	actor := func() string {
		var id string
		if err := db.QueryRow(ctx, "INSERT INTO users(phone) VALUES($1) RETURNING id::text", fmt.Sprintf("+989%09d", time.Now().UnixNano()%1000000000)).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	create := func(user string) *httptest.ResponseRecorder {
		payload := fmt.Sprintf(`{"name":"concurrent","slug":"shoe-%s","sku":"shoe-%s","price_rial":250,"on_hand":2}`, user, user)
		r := httptest.NewRequest("POST", "/products", strings.NewReader(payload))
		r.Header.Set("Idempotency-Key", "same-form")
		r = r.WithContext(context.WithValue(ctx, authContextKey{}, auth.Claims{UserID: user}))
		w := httptest.NewRecorder()
		server.adminCreateProduct(w, r)
		return w
	}
	user := actor()
	responses := make(chan *httptest.ResponseRecorder, 4)
	for range 4 {
		go func() { responses <- create(user) }()
	}
	ids := map[string]bool{}
	counts := map[int]int{}
	for range 4 {
		w := <-responses
		counts[w.Code]++
		var out struct{ Data struct{ ID string } }
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || out.Data.ID == "" {
			t.Fatalf("invalid result %s", w.Body)
		}
		ids[out.Data.ID] = true
	}
	if counts[201] != 1 || counts[200] != 3 || len(ids) != 1 {
		t.Fatalf("results %v %v", counts, ids)
	}
	if other := create(actor()); other.Code != 201 {
		t.Fatalf("actor isolation: %s", other.Body)
	}
}

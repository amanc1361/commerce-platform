package commerce

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"commerce-platform/backend/internal/payment"
	"github.com/jackc/pgx/v5/pgxpool"
)

type recoveryPayment struct{ err error }

func (p *recoveryPayment) Create(context.Context, payment.Request) (payment.Result, error) {
	return payment.Result{}, nil
}
func (p *recoveryPayment) Verify(context.Context, string, int64) error { return p.err }

func TestLostCallbackIsVerifiedBeforeReleasingStock(t *testing.T) {
	if os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, declined := range []bool{false, true} {
		t.Run(fmt.Sprint(declined), func(t *testing.T) {
			suffix := fmt.Sprint(time.Now().UnixNano())
			var user, product, variant, order, item, paymentID string
			queries := []struct {
				sql    string
				args   []any
				target *string
			}{
				{`INSERT INTO users(phone,first_name) VALUES($1,'Recovery buyer') RETURNING id::text`, []any{fmt.Sprintf("+989%09d", time.Now().UnixNano()%1_000_000_000)}, &user},
				{`INSERT INTO products(slug,name) VALUES($1,'Recovery product') RETURNING id::text`, []any{"recovery-" + suffix}, &product},
			}
			for _, q := range queries {
				if err = db.QueryRow(ctx, q.sql, q.args...).Scan(q.target); err != nil {
					t.Fatal(err)
				}
			}
			if err = db.QueryRow(ctx, `INSERT INTO product_variants(product_id,sku) VALUES($1,$2) RETURNING id::text`, product, "REC-"+suffix).Scan(&variant); err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec(ctx, `INSERT INTO inventory(variant_id,on_hand,reserved) VALUES($1,3,1)`, variant); err != nil {
				t.Fatal(err)
			}
			if err = db.QueryRow(ctx, `INSERT INTO orders(user_id,address_snapshot,subtotal_rial,idempotency_key) VALUES($1,'{}',1000,$2) RETURNING id::text`, user, suffix).Scan(&order); err != nil {
				t.Fatal(err)
			}
			if err = db.QueryRow(ctx, `INSERT INTO order_items(order_id,variant_id,product_name,sku,unit_price_rial,quantity) VALUES($1,$2,'Recovery','REC',1000,1) RETURNING id::text`, order, variant).Scan(&item); err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec(ctx, `INSERT INTO inventory_reservations(order_item_id,variant_id,quantity,expires_at) VALUES($1,$2,1,now()-interval '1 minute')`, item, variant); err != nil {
				t.Fatal(err)
			}
			if err = db.QueryRow(ctx, `INSERT INTO payments(order_id,provider_id,authority,amount_rial,idempotency_key) SELECT $1,id,$2,1000,$2 FROM payment_providers WHERE code='zibal' RETURNING id::text`, order, suffix).Scan(&paymentID); err != nil {
				t.Fatal(err)
			}
			gateway := &recoveryPayment{}
			service := Service{DB: db, Payment: gateway}
			if _, err = service.ReleaseExpiredReservations(ctx); err != nil {
				t.Fatal(err)
			}
			var status string
			var reserved int
			var queued bool
			if err = db.QueryRow(ctx, `SELECT p.status,i.reserved,EXISTS(SELECT 1 FROM outbox_events WHERE topic='payment.verify' AND aggregate_id=p.id) FROM payments p CROSS JOIN inventory i WHERE p.id=$1 AND i.variant_id=$2`, paymentID, variant).Scan(&status, &reserved, &queued); err != nil {
				t.Fatal(err)
			}
			if status != "pending" || reserved != 1 || !queued {
				t.Fatalf("lost callback: status=%s reserved=%d queued=%v", status, reserved, queued)
			}
			if declined {
				gateway.err = payment.ErrDeclined
			}
			want := "paid"
			if declined {
				want = "cancelled"
			}
			if got, err := service.VerifyPendingPayment(ctx, paymentID); err != nil || got != want {
				t.Fatalf("verify: got=%s want=%s err=%v", got, want, err)
			}
			if _, err = service.VerifyPendingPayment(ctx, paymentID); err != nil {
				t.Fatal(err)
			}
			var stock int
			if err = db.QueryRow(ctx, `SELECT on_hand,reserved FROM inventory WHERE variant_id=$1`, variant).Scan(&stock, &reserved); err != nil {
				t.Fatal(err)
			}
			wantStock := 2
			if declined {
				wantStock = 3
			}
			if stock != wantStock || reserved != 0 {
				t.Fatalf("stock=%d reserved=%d", stock, reserved)
			}
		})
	}
}

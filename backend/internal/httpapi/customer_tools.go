package httpapi

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (s *Server) customerSummary(w http.ResponseWriter, r *http.Request) {
	var count, gross, refunded int64
	var last *string
	err := s.db.QueryRow(r.Context(), `SELECT count(*),COALESCE(sum(o.total_rial),0),COALESCE(sum((SELECT sum(r.amount_rial) FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.order_id=o.id AND r.status='succeeded')),0),max(o.created_at)::text FROM orders o WHERE o.user_id=$1 AND o.status IN ('paid','processing','shipped','delivered','partially_refunded','refunded')`, chi.URLParam(r, "id")).Scan(&count, &gross, &refunded, &last)
	if err != nil {
		problem(w, 500, "history_failed", "دریافت خلاصه انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": map[string]any{"count": count, "gross": gross, "refunds": refunded, "net": gross - refunded, "last": last}})
}

func (s *Server) walletSettings(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Enabled *bool `json:"enabled"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if body.Enabled == nil {
		problem(w, 422, "wallet", "وضعیت فعال بودن لازم است.")
		return
	}
	if _, err := s.db.Exec(r.Context(), `UPDATE wallet_settings SET enabled=$1`, body.Enabled); err != nil {
		problem(w, 500, "wallet", "ذخیره انجام نشد.")
		return
	}
	w.WriteHeader(204)
}
func (s *Server) wallet(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	id := chi.URLParam(r, "id")
	if id == "" {
		id = claims.UserID
	}
	var data json.RawMessage
	err := s.db.QueryRow(r.Context(), `SELECT jsonb_build_object('enabled',enabled,'balance',COALESCE((SELECT balance FROM wallets WHERE user_id=$1),0),'entries',COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY id DESC) FROM (SELECT id,amount,reason,created_at,order_id FROM wallet_entries WHERE user_id=$1 ORDER BY id DESC LIMIT 26 OFFSET $2)e),'[]')) FROM wallet_settings`, id, intParam(r, "offset", 0, 0, 100000000)).Scan(&data)
	if err != nil {
		problem(w, 500, "wallet", "دریافت کیف پول انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": data})
}
func (s *Server) walletCredit(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Amount int64  `json:"amount"`
		Reason string `json:"reason"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	claims, _ := s.currentUser(r)
	key := r.Header.Get("Idempotency-Key")
	id := chi.URLParam(r, "id")
	if body.Amount <= 0 || body.Amount > 9007199254740991 || strings.TrimSpace(body.Reason) == "" || len(key) < 8 || len(key) > 150 {
		problem(w, 422, "invalid_credit", "مبلغ، دلیل و شناسه درخواست لازم است.")
		return
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		problem(w, 500, "wallet", "کیف پول در دسترس نیست.")
		return
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `INSERT INTO wallets(user_id) VALUES($1) ON CONFLICT DO NOTHING`, id); err != nil {
		problem(w, 404, "customer", "مشتری پیدا نشد.")
		return
	}
	var match bool
	err = tx.QueryRow(ctx, `INSERT INTO wallet_entries(user_id,amount,reason,request_key,actor_id) SELECT $1,$2,$3,$4,$5 FROM wallet_settings WHERE enabled ON CONFLICT(request_key) DO UPDATE SET request_key=excluded.request_key RETURNING user_id=$1 AND amount=$2 AND reason=$3 AND actor_id=$5`, id, body.Amount, strings.TrimSpace(body.Reason), "manual:"+key, claims.UserID).Scan(&match)
	if err != nil || !match {
		problem(w, 409, "wallet_credit", "افزایش اعتبار انجام نشد. فعال بودن کیف پول و مشخصات درخواست را بررسی کنید.")
		return
	}
	if err = tx.Commit(ctx); err != nil {
		problem(w, 500, "wallet", "ثبت اعتبار انجام نشد.")
		return
	}
	w.WriteHeader(204)
}

func (s *Server) reorder(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	ctx := r.Context()
	orderID := chi.URLParam(r, "id")
	tx, err := s.db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
	if err != nil {
		problem(w, 500, "cart", "سبد در دسترس نیست.")
		return
	}
	defer tx.Rollback(ctx)
	var cartID string
	err = tx.QueryRow(ctx, `INSERT INTO carts(user_id) SELECT user_id FROM orders WHERE id=$1 AND user_id=$2 ON CONFLICT(user_id) WHERE status='active' AND user_id IS NOT NULL DO UPDATE SET updated_at=now() RETURNING id::text`, orderID, claims.UserID).Scan(&cartID)
	if err != nil {
		problem(w, 404, "order", "سفارش در دسترس نیست.")
		return
	}
	type Line struct {
		Pool      string `json:"-"`
		Step      int    `json:"-"`
		Remaining int64  `json:"-"`
		Name      string `json:"name"`
		Variant   string `json:"variant"`
		Old       int64  `json:"old"`
		Price     int64  `json:"price"`
		Requested int    `json:"requested"`
		Add       int    `json:"add"`
	}
	rows, err := tx.Query(ctx, `SELECT coalesce(v.product_id::text,''),coalesce(v.sale_step_grams,0),coalesce(b.grams-b.reserved_grams-(SELECT coalesce(sum(items.quantity::bigint*other.sale_step_grams),0) FROM cart_items items JOIN product_variants other ON other.id=items.variant_id WHERE items.cart_id=$2 AND other.product_id=v.product_id),0)::bigint,concat_ws(' · ',oi.product_name,oi.variant_title),coalesce(v.id::text,''),oi.unit_price_rial,coalesce(vp.price_rial,0),oi.quantity,
 CASE WHEN p.state='active' AND v.is_active AND vp.price_rial>0 THEN greatest(0,least(oi.quantity,least(i.on_hand-i.reserved,CASE WHEN v.sale_step_grams IS NULL THEN 20 ELSE 1000000 END)-coalesce(ci.quantity,0))) ELSE 0 END
 FROM order_items oi LEFT JOIN product_variants v ON v.id=oi.variant_id LEFT JOIN bulk_stock b ON b.product_id=v.product_id LEFT JOIN products p ON p.id=v.product_id LEFT JOIN inventory i ON i.variant_id=v.id LEFT JOIN variant_prices vp ON vp.variant_id=v.id LEFT JOIN cart_items ci ON ci.variant_id=v.id AND ci.cart_id=$2 WHERE oi.order_id=$1 ORDER BY oi.id`, orderID, cartID)
	if err != nil {
		problem(w, 500, "cart", "دریافت اقلام انجام نشد.")
		return
	}
	lines, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Line])
	if err != nil {
		problem(w, 500, "cart", "دریافت اقلام انجام نشد.")
		return
	}
	consumed := map[string]int64{}
	for i := range lines {
		l := &lines[i]
		if l.Step == 0 {
			continue
		}
		free := max(int64(0), l.Remaining-consumed[l.Pool])
		l.Add = min(l.Add, int(free/int64(l.Step)))
		consumed[l.Pool] += int64(l.Add) * int64(l.Step)
	}
	raw, _ := json.Marshal(lines)
	token := fmt.Sprintf("%x", sha256.Sum256(raw))
	if r.Method == "POST" {
		var input struct {
			Token string `json:"token"`
		}
		if decodeJSON(w, r, &input) != nil {
			return
		}
		key := r.Header.Get("Idempotency-Key")
		if len(key) < 8 || len(key) > 150 {
			problem(w, 422, "invalid_key", "شناسه درخواست معتبر نیست.")
			return
		}
		tag, e := tx.Exec(ctx, `INSERT INTO reorder_requests VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, claims.UserID, key, orderID)
		if e != nil {
			problem(w, 409, "retry", "دوباره تلاش کنید.")
			return
		}
		if tag.RowsAffected() == 0 {
			var same bool
			if err = tx.QueryRow(ctx, `SELECT order_id=$3 FROM reorder_requests WHERE user_id=$1 AND request_key=$2`, claims.UserID, key, orderID).Scan(&same); err != nil || !same {
				problem(w, 409, "reorder_key", "شناسه درخواست برای سفارش دیگری استفاده شده است.")
				return
			}
		}
		if tag.RowsAffected() > 0 {
			if token != input.Token {
				problem(w, 409, "changed", "قیمت یا موجودی تغییر کرده است. پیش‌نمایش را دوباره باز کنید.")
				return
			}
			for _, l := range lines {
				if l.Add > 0 {
					_, err = tx.Exec(ctx, `INSERT INTO cart_items(cart_id,variant_id,quantity) VALUES($1,$2,$3) ON CONFLICT(cart_id,variant_id) DO UPDATE SET quantity=cart_items.quantity+excluded.quantity`, cartID, l.Variant, l.Add)
					if err != nil {
						problem(w, 409, "cart_changed", "سبد تغییر کرده است.")
						return
					}
				}
			}
		}
		if err = tx.Commit(ctx); err != nil {
			problem(w, 409, "retry", "سبد تغییر کرده است. دوباره تلاش کنید.")
			return
		}
	}
	write(w, 200, map[string]any{"data": map[string]any{"lines": lines, "token": token}})
}

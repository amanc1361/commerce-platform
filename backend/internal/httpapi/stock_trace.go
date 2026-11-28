package httpapi

import (
	"encoding/json"
	"errors"
	"commerce-platform/backend/internal/stocktrace"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"net/http"
	"strings"

	"commerce-platform/backend/internal/changehistory"
)

type stockReceipt struct {
	Mode     string   `json:"mode"`
	Codes    []string `json:"codes"`
	Expires  string   `json:"expires"`
	Quantity int      `json:"quantity"`
	Existing bool     `json:"existing"`
}

func (s *Server) receiveStock(w http.ResponseWriter, r *http.Request) {
	var in stockReceipt
	if decodeJSON(w, r, &in) != nil {
		return
	}
	key := r.Header.Get("Idempotency-Key")
	if (in.Mode != "lot" && in.Mode != "serial") || len(key) != 36 || len(in.Codes) == 0 || len(in.Codes) > 1000 || in.Quantity < 1 || (in.Mode == "lot" && (len(in.Codes) != 1 || in.Expires == "")) || (in.Mode == "serial" && (in.Quantity != len(in.Codes) || in.Expires != "")) {
		problem(w, 422, "receipt", "تعداد، شناسه‌های کالا و تاریخ انقضا را بررسی کنید.")
		return
	}
	seen := map[string]bool{}
	for idx, raw := range in.Codes {
		c := strings.TrimSpace(raw)
		if c == "" || len([]rune(c)) > 160 || seen[c] {
			problem(w, 422, "code", "شناسه خالی یا تکراری است.")
			return
		}
		seen[c] = true
		in.Codes[idx] = c
	}
	id := chi.URLParam(r, "id")
	actor, _ := s.currentUser(r)
	ctx := r.Context()
	payload, err := json.Marshal(in)
	if err != nil {
		problem(w, 422, "receipt", "ورودی نامعتبر است.")
		return
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		problem(w, 500, "stock", "انبار در دسترس نیست.")
		return
	}
	defer tx.Rollback(ctx)
	if err := changehistory.SetActor(ctx, tx); err != nil {
		problem(w, 500, "stock", "ثبت تغییر موجودی انجام نشد.")
		return
	}
	var mode string
	var available, reserved int
	var weighted bool
	err = tx.QueryRow(ctx, `SELECT v.tracking_mode,i.on_hand,i.reserved,v.sale_step_grams IS NOT NULL FROM inventory i JOIN product_variants v ON v.id=i.variant_id WHERE v.id=$1 FOR UPDATE OF i,v`, id).Scan(&mode, &available, &reserved, &weighted)
	if err != nil {
		problem(w, 404, "stock", "تنوع انبار پیدا نشد.")
		return
	}
	tag, err := tx.Exec(ctx, `INSERT INTO stock_receipts(request_id,variant_id,payload,actor) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, key, id, payload, actor.UserID)
	if err != nil {
		problem(w, 422, "receipt", "شناسه رسید معتبر نیست.")
		return
	}
	if tag.RowsAffected() == 0 {
		var same bool
		if err = tx.QueryRow(ctx, `SELECT variant_id=$2 AND payload=$3::jsonb AND actor=$4 FROM stock_receipts WHERE request_id=$1`, key, id, payload, actor.UserID).Scan(&same); err != nil || !same {
			problem(w, 409, "receipt", "شناسه رسید تکراری است.")
			return
		}
		w.WriteHeader(204)
		return
	}
	if weighted || (mode != "none" && mode != in.Mode) || (in.Existing && (mode != "none" || available != in.Quantity)) || (mode == "none" && (reserved != 0 || (!in.Existing && available != 0))) {
		problem(w, 409, "stock", "برای شروع رهگیری، موجودی فعلی باید صفر باشد یا تمام موجودی بدون رزرو را در یک رسید شناسایی کنید. مخزن وزنی مستقل است.")
		return
	}
	if mode == "none" {
		_, err = tx.Exec(ctx, `UPDATE product_variants SET tracking_mode=$2 WHERE id=$1`, id, in.Mode)
	}
	for _, code := range in.Codes {
		if err != nil {
			break
		}
		if in.Mode == "serial" {
			_, err = tx.Exec(ctx, `INSERT INTO stock_codes(variant_id,code,free) VALUES($1,$2,1)`, id, code)
		} else {
			tag, err = tx.Exec(ctx, `INSERT INTO stock_codes(variant_id,code,expires_on,free) SELECT $1,$2,$3::date,$4 WHERE $3::date>=trace_today() ON CONFLICT(variant_id,code) DO UPDATE SET free=stock_codes.free+excluded.free WHERE stock_codes.expires_on=excluded.expires_on`, id, code, in.Expires, in.Quantity)
			if err == nil && tag.RowsAffected() != 1 {
				err = stocktrace.ErrMismatch
			}
		}
	}
	if err == nil && !in.Existing {
		_, err = tx.Exec(ctx, `UPDATE inventory SET on_hand=on_hand+$2,updated_at=now() WHERE variant_id=$1`, id, in.Quantity)
		if err == nil {
			_, err = tx.Exec(ctx, `INSERT INTO inventory_movements(variant_id,delta,reason) VALUES($1,$2,'receipt:'||$3::text)`, id, in.Quantity, key)
		}
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		problem(w, 409, "receipt", "رسید ثبت نشد. سریال تکراری، تاریخ انقضا یا تعداد را بررسی کنید.")
		return
	}
	w.WriteHeader(204)
}
func (s *Server) stockCodeList(w http.ResponseWriter, r *http.Request) {
	var result json.RawMessage
	err := s.db.QueryRow(r.Context(), `SELECT jsonb_build_object('mode',v.tracking_mode,'rows',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY expires,code) FROM (SELECT code,expires_on::text AS expires,free FROM stock_codes WHERE variant_id=v.id AND strpos(lower(code),lower($2))>0 ORDER BY expires_on,code LIMIT 51 OFFSET $3)t),'[]'::jsonb)) FROM product_variants v WHERE id=$1`, chi.URLParam(r, "id"), r.URL.Query().Get("q"), intParam(r, "offset", 0, 0, 100000000)).Scan(&result)
	if err != nil {
		problem(w, 404, "stock", "تنوع پیدا نشد.")
		return
	}
	write(w, 200, map[string]any{"data": result})
}
func (s *Server) traceSearch(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT o.id::text AS order_id,o.number,o.status::text,COALESCE(u.phone,''),i.product_name,i.sku,c.code,a.quantity,coalesce((SELECT sum(quantity) FROM stock_returns x WHERE x.stock_id=a.stock_id AND x.item_id=a.item_id),0)::int AS returned FROM stock_codes c JOIN stock_allocations a ON a.stock_id=c.id JOIN order_items i ON i.id=a.item_id JOIN orders o ON o.id=i.order_id JOIN users u ON u.id=o.user_id WHERE c.code=$1 ORDER BY o.created_at DESC,i.id LIMIT 51 OFFSET $2`, strings.TrimSpace(r.URL.Query().Get("code")), intParam(r, "offset", 0, 0, 100000000))
	if err == nil {
		var list []map[string]any
		list, err = pgx.CollectRows(rows, pgx.RowToMap)
		if err == nil {
			write(w, 200, map[string]any{"data": list})
			return
		}
	}
	problem(w, 500, "trace", "دریافت سابقه انجام نشد.")
}
func (s *Server) orderTrace(w http.ResponseWriter, r *http.Request) {
	list, err := stocktrace.Lines(r.Context(), s.db, chi.URLParam(r, "id"))
	if err != nil {
		problem(w, 500, "trace", "دریافت شناسه‌های سفارش انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": list})
}
func (s *Server) replaceExpired(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")
	tx, err := s.db.Begin(ctx)
	if err != nil {
		problem(w, 500, "stock", "انبار در دسترس نیست.")
		return
	}
	defer tx.Rollback(ctx)
	var status string
	if err = tx.QueryRow(ctx, `SELECT status FROM orders WHERE id=$1 FOR UPDATE`, id).Scan(&status); err != nil || (status != "paid" && status != "processing") {
		problem(w, 409, "order", "جایگزینی فقط پیش از ارسال سفارش پرداخت‌شده ممکن است.")
		return
	}
	_, err = tx.Exec(ctx, `SELECT replace_expired_allocations($1)`, id)
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "P3501" {
			problem(w, 409, "stock", "موجودی سالم برای جایگزینی کافی نیست.")
			return
		}
		problem(w, 409, "stock", "جایگزینی انجام نشد.")
		return
	}
	s.orderTrace(w, r)
}

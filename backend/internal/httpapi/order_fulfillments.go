package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type purchasedFile struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Size       int64  `json:"size"`
	Downloaded int    `json:"downloaded"`
}
type fulfillmentView struct {
	ItemID       string          `json:"item_id"`
	Name         string          `json:"name"`
	Kind         string          `json:"kind"`
	Quantity     int             `json:"quantity"`
	Config       json.RawMessage `json:"config"`
	Status       string          `json:"status"`
	ScheduledAt  *time.Time      `json:"scheduled_at"`
	Note         string          `json:"note"`
	Revision     int64           `json:"revision"`
	AccessActive bool            `json:"access_active"`
	PaidAt       *time.Time      `json:"paid_at"`
	Files        []purchasedFile `json:"files"`
}

func (s *Server) customerFulfillments(w http.ResponseWriter, r *http.Request) {
	s.orderFulfillments(w, r, false)
}
func (s *Server) adminFulfillments(w http.ResponseWriter, r *http.Request) {
	s.orderFulfillments(w, r, true)
}
func (s *Server) orderFulfillments(w http.ResponseWriter, r *http.Request, admin bool) {
	claims, _ := s.currentUser(r)
	id := chi.URLParam(r, "id")
	if !editorialUUID.MatchString(id) {
		problem(w, 400, "invalid_order", "شناسه سفارش معتبر نیست.")
		return
	}
	rows, err := s.db.Query(r.Context(), `SELECT oi.id::text,oi.product_name,f.kind,oi.quantity,f.config,f.status,f.scheduled_at,f.note,f.revision,
 purchased_item_access(oi.id),(SELECT min(created_at) FROM order_status_history WHERE order_id=o.id AND to_status='paid')
 FROM orders o JOIN order_items oi ON oi.order_id=o.id JOIN order_item_fulfillments f ON f.order_item_id=oi.id
 WHERE o.id=$1 AND ($3::boolean OR o.user_id::text=$2) ORDER BY oi.id`, id, claims.UserID, admin)
	if err != nil {
		problem(w, 500, "load_failed", "دریافت تحویل سفارش انجام نشد.")
		return
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[struct {
		ItemID       string
		Name         string
		Kind         string
		Quantity     int
		Config       json.RawMessage
		Status       string
		ScheduledAt  *time.Time
		Note         string
		Revision     int64
		AccessActive bool
		PaidAt       *time.Time
	}])
	if err != nil {
		problem(w, 500, "load_failed", "دریافت تحویل سفارش انجام نشد.")
		return
	}
	result := make([]fulfillmentView, 0, len(items))
	for _, row := range items {
		item := fulfillmentView{ItemID: row.ItemID, Name: row.Name, Kind: row.Kind, Quantity: row.Quantity, Config: row.Config, Status: row.Status, ScheduledAt: row.ScheduledAt, Note: row.Note, Revision: row.Revision, AccessActive: row.AccessActive, PaidAt: row.PaidAt, Files: []purchasedFile{}}
		if !admin && !item.AccessActive {
			item.Config = json.RawMessage(`{}`)
			item.Note = ""
			item.ScheduledAt = nil
		}
		if item.Kind == "digital" && (item.AccessActive || admin) {
			files, err := s.db.Query(r.Context(), `SELECT f.id::text,f.filename,f.size_bytes,d.download_count FROM order_item_downloads d JOIN product_download_files f ON f.id=d.file_id WHERE d.order_item_id=$1 ORDER BY f.created_at,f.id`, item.ItemID)
			if err != nil {
				problem(w, 500, "load_failed", "دریافت فایل‌های خرید انجام نشد.")
				return
			}
			item.Files, err = pgx.CollectRows(files, pgx.RowToStructByPos[purchasedFile])
			if err != nil {
				problem(w, 500, "load_failed", "دریافت فایل‌ها انجام نشد.")
				return
			}
		}
		result = append(result, item)
	}
	w.Header().Set("Cache-Control", "private, no-store")
	write(w, 200, map[string]any{"data": result})
}
func (s *Server) adminUpdateFulfillment(w http.ResponseWriter, r *http.Request) {
	itemID := chi.URLParam(r, "itemID")
	if !editorialUUID.MatchString(itemID) {
		problem(w, 400, "invalid_item", "شناسه معتبر نیست.")
		return
	}
	var body struct {
		Status      string     `json:"status"`
		ScheduledAt *time.Time `json:"scheduled_at"`
		Note        string     `json:"note"`
		Revision    int64      `json:"revision"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	body.Note = strings.TrimSpace(body.Note)
	if !contains([]string{"pending", "scheduled", "completed"}, body.Status) || body.Revision < 1 || len(body.Note) > 6000 || (body.Status == "scheduled" && body.ScheduledAt == nil) {
		problem(w, 422, "invalid_fulfillment", "وضعیت، زمان هماهنگی و توضیح خدمت را بررسی کنید.")
		return
	}
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		problem(w, 500, "save_failed", "ثبت انجام خدمت انجام نشد.")
		return
	}
	defer tx.Rollback(r.Context())
	var orderID string
	err = tx.QueryRow(r.Context(), `SELECT o.id::text FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE oi.id=$1 FOR UPDATE OF o`, itemID).Scan(&orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 409, "payment_required", "خدمت فقط برای سفارش پرداخت‌شده و فاقد بازپرداخت فعال قابل انجام است.")
		return
	}
	if err != nil {
		problem(w, 500, "save_failed", "بررسی سفارش انجام نشد.")
		return
	}
	var access bool
	if err = tx.QueryRow(r.Context(), `SELECT purchased_item_access($1)`, itemID).Scan(&access); err != nil {
		problem(w, 500, "save_failed", "بررسی دسترسی خرید انجام نشد.")
		return
	}
	if !access {
		problem(w, 409, "payment_required", "خرید این خدمت پرداخت نشده یا مشمول بازپرداخت است.")
		return
	}
	tag, err := tx.Exec(r.Context(), `UPDATE order_item_fulfillments SET status=$2,scheduled_at=$3,note=$4,revision=revision+1,updated_at=now() WHERE order_item_id=$1 AND kind='service' AND revision=$5 AND (status<>'completed' OR $2='completed')`, itemID, body.Status, body.ScheduledAt, body.Note, body.Revision)
	if err != nil || tag.RowsAffected() != 1 {
		problem(w, 409, "fulfillment_conflict", "خدمت تغییر کرده یا قبلاً انجام شده است. اطلاعات را دوباره باز کنید.")
		return
	}
	claims, _ := s.currentUser(r)
	if _, err = tx.Exec(r.Context(), `INSERT INTO order_status_history(order_id,from_status,to_status,actor_id,reason) SELECT id,status,status,$2,$3 FROM orders WHERE id=$1`, orderID, claims.UserID, "service:"+itemID+":"+body.Status); err != nil {
		problem(w, 500, "save_failed", "ثبت تاریخچه انجام نشد.")
		return
	}
	if _, err = tx.Exec(r.Context(), `SELECT complete_fulfilled_order($1,$2::uuid)`, orderID, claims.UserID); err != nil {
		problem(w, 500, "save_failed", "تکمیل سفارش انجام نشد.")
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		problem(w, 500, "save_failed", "ثبت انجام نشد.")
		return
	}
	write(w, 200, map[string]bool{"ok": true})
}

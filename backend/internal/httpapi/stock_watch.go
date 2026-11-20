package httpapi

import (
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"net/http"
)

func (s *Server) stockWatches(w http.ResponseWriter, r *http.Request) {
	user, _ := s.currentUser(r)
	variant := chi.URLParam(r, "id")
	switch r.Method {
	case "PUT":
		tag, err := s.db.Exec(r.Context(), `INSERT INTO stock_watches(user_id,variant_id) SELECT $1,variant_id FROM storefront_stock WHERE variant_id=$2 AND NOT purchasable
    ON CONFLICT(user_id,variant_id) DO UPDATE SET ready_at=NULL,sms_sent_at=NULL,next_attempt=now(),created_at=now()`, user.UserID, variant)
		if err != nil {
			problem(w, 400, "invalid_watch", "ثبت درخواست انجام نشد.")
			return
		}
		if tag.RowsAffected() == 0 {
			problem(w, 409, "watch_unavailable", "وضعیت کالا تغییر کرده است. صفحه را تازه کنید.")
			return
		}
	case "DELETE":
		if _, err := s.db.Exec(r.Context(), `DELETE FROM stock_watches WHERE user_id=$1 AND variant_id=$2`, user.UserID, variant); err != nil {
			problem(w, 400, "invalid_watch", "حذف درخواست انجام نشد.")
			return
		}
	default:
		rows, err := s.db.Query(r.Context(), `SELECT s.variant_id::text,s.name,s.slug,s.sku,s.title,s.purchasable FROM stock_watches w JOIN storefront_stock s USING(variant_id) WHERE w.user_id=$1 ORDER BY s.purchasable DESC,w.created_at DESC`, user.UserID)
		if err == nil {
			data, e := pgx.CollectRows(rows, pgx.RowToMap)
			if e == nil {
				write(w, 200, map[string]any{"data": data})
				return
			}
		}
		problem(w, 500, "watch_failed", "دریافت درخواست‌ها انجام نشد.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

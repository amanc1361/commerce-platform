package httpapi

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (s *Server) adminOutbox(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT id,topic,attempts,COALESCE(last_error,'') AS last_error,
    created_at,available_at,locked_at IS NOT NULL AS running
    FROM outbox_events WHERE processed_at IS NULL AND (NOT $1 OR last_error IS NOT NULL)
    ORDER BY created_at,id LIMIT 26 OFFSET $2`, r.URL.Query().Get("failed") == "true", intParam(r, "offset", 0, 0, 100000))
	if err != nil {
		problem(w, 500, "internal_error", "دریافت صف انجام نشد.")
		return
	}
	items, err := pgx.CollectRows(rows, pgx.RowToMap)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت صف انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}

func (s *Server) retryOutbox(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id < 1 {
		problem(w, 422, "invalid_event", "شناسه رویداد معتبر نیست.")
		return
	}
	tag, err := s.db.Exec(r.Context(), `UPDATE outbox_events SET available_at=now()
    WHERE id=$1 AND processed_at IS NULL AND locked_at IS NULL AND last_error IS NOT NULL`, id)
	if err != nil {
		problem(w, 500, "internal_error", "ثبت تلاش مجدد انجام نشد.")
		return
	}
	if tag.RowsAffected() == 0 {
		problem(w, 409, "event_changed", "وضعیت رویداد تغییر کرده است. صف را تازه کنید.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

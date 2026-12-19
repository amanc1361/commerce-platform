package httpapi

import (
	"commerce-platform/backend/internal/commerce"
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (s *Server) adminOutbox(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT e.id,e.topic,e.attempts,COALESCE(e.last_error,'') AS last_error,
    e.created_at,e.available_at,COALESCE(e.locked_at>now()-interval '5 minutes',false) AS running,e.suspended_at IS NOT NULL AS needs_review,
    e.aggregate_id::text AS aggregate_id,p.order_id::text AS order_id,o.number AS order_number,p.amount_rial,p.authority,
    COALESCE((p.provider_response->>'observed_success')::boolean,false) AS observed_success
    FROM outbox_events e LEFT JOIN payments p ON e.topic='payment.verify' AND p.id=e.aggregate_id
    LEFT JOIN orders o ON o.id=p.order_id
    WHERE e.processed_at IS NULL AND (NOT $1 OR e.last_error IS NOT NULL)
    ORDER BY (e.suspended_at IS NOT NULL) DESC,e.created_at,e.id LIMIT 26 OFFSET $2`, r.URL.Query().Get("failed") == "true", intParam(r, "offset", 0, 0, 100000))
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

func (s *Server) reconcilePayment(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var input struct {
		Outcome   string `json:"outcome"`
		Reference string `json:"bank_reference"`
		Note      string `json:"note"`
		Confirmed bool   `json:"confirmed"`
	}
	if !editorialUUID.MatchString(id) {
		problem(w, 404, "not_found", "پرداخت پیدا نشد.")
		return
	}
	if decodeJSON(w, r, &input) != nil {
		return
	}
	if !input.Confirmed {
		problem(w, 422, "confirmation", "نتیجهٔ قطعی بررسی بانکی را تأیید کنید.")
		return
	}
	claims, _ := s.currentUser(r)
	err := s.commerce.ReconcilePayment(r.Context(), id, claims.UserID, input.Outcome, input.Reference, input.Note)
	if errors.Is(err, commerce.ErrConflict) {
		problem(w, 409, "payment_changed", "وضعیت پرداخت تغییر کرده، استعلام در حال اجراست یا اطلاعات رسیدگی معتبر نیست. صف را تازه کنید.")
		return
	}
	if errors.Is(err, commerce.ErrNotFound) {
		problem(w, 404, "not_found", "پرداخت پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, 500, "reconcile_failed", "ثبت رسیدگی انجام نشد.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) paymentReconciliations(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT r.payment_id::text AS payment_id,r.actor_id::text AS actor_id,r.outcome,r.bank_reference,r.note,r.created_at,p.amount_rial,o.number AS order_number,trim(COALESCE(u.first_name,'')||' '||COALESCE(u.last_name,'')) AS actor_name FROM payment_reconciliations r JOIN payments p ON p.id=r.payment_id JOIN orders o ON o.id=p.order_id JOIN users u ON u.id=r.actor_id ORDER BY r.created_at DESC,r.payment_id LIMIT 26 OFFSET $1`, intParam(r, "offset", 0, 0, 100000))
	if templateError(w, err) {
		return
	}
	defer rows.Close()
	result, err := pgx.CollectRows(rows, pgx.RowToMap)
	if templateError(w, err) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, map[string]any{"data": result})
}

func (s *Server) retryOutbox(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id < 1 {
		problem(w, 422, "invalid_event", "شناسه رویداد معتبر نیست.")
		return
	}
	tag, err := s.db.Exec(r.Context(), `UPDATE outbox_events SET available_at=now(),suspended_at=NULL,retry_attempts=0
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

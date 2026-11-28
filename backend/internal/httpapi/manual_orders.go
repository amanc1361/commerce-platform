package httpapi

import (
	"errors"
	"net/http"
	"strings"

	"commerce-platform/backend/internal/commerce"
	"github.com/go-chi/chi/v5"
)

func (s *Server) adminCreateManualOrder(w http.ResponseWriter, r *http.Request) {
	var body commerce.ManualOrderInput
	if decodeJSON(w, r, &body) != nil {
		return
	}
	body.Address.PostalCode = normalizeDigits(body.Address.PostalCode)
	claims, _ := s.currentUser(r)
	order, err := s.commerce.CreateManualOrder(r.Context(), claims.UserID, r.Header.Get("Idempotency-Key"), body)
	if errors.Is(err, commerce.ErrInvalidManualOrder) {
		problem(w, 422, "invalid_manual_order", "مشخصات مشتری، نشانی، اقلام و مبلغ‌های سفارش را بررسی کنید.")
		return
	}
	if handleCommerceError(w, err) {
		return
	}
	page, err := s.commerce.ManualPaymentPage(r.Context(), order.ID)
	if handleCommerceError(w, err) {
		return
	}
	write(w, http.StatusCreated, map[string]any{"data": map[string]any{"order": page, "payment_link": s.manualPaymentURL(order.ID)}})
}

func (s *Server) adminManualOrderLink(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	page, err := s.commerce.ManualPaymentPage(r.Context(), id)
	if handleCommerceError(w, err) {
		return
	}
	write(w, 200, map[string]any{"data": map[string]any{"order": page, "payment_link": s.manualPaymentURL(page.ID)}})
}

func (s *Server) manualPaymentURL(id string) string {
	return strings.TrimRight(s.commerce.AppOrigin, "/") + "/pay-order/" + id + "/" + s.tokens.OrderPaymentToken(id)
}

func (s *Server) publicManualOrder(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	id := chi.URLParam(r, "id")
	if !s.tokens.VerifyOrderPaymentToken(id, chi.URLParam(r, "token")) {
		problem(w, 404, "not_found", "لینک پرداخت معتبر نیست.")
		return
	}
	if r.Method == http.MethodPost {
		order, err := s.commerce.StartManualPayment(r.Context(), id, r.Header.Get("Idempotency-Key"))
		if handleCommerceError(w, err) {
			return
		}
		write(w, 200, map[string]any{"data": map[string]string{"payment_url": order.PaymentURL}})
		return
	}
	page, err := s.commerce.ManualPaymentPage(r.Context(), id)
	if handleCommerceError(w, err) {
		return
	}
	write(w, 200, map[string]any{"data": page})
}

func (s *Server) paymentReturnURL(r *http.Request, id, status string) string {
	var manual bool
	if err := s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM manual_orders WHERE order_id=$1)`, id).Scan(&manual); err == nil && manual {
		return s.manualPaymentURL(id)
	}
	return paymentResultURL(s.commerce.AppOrigin, id, status)
}

// Order operators can select published catalog variants without catalog-write access.
func (s *Server) adminOrderProducts(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	query.Set("state", "active")
	query.Set("include_drafts", "false")
	query.Set("group", "")
	query.Set("ids", "")
	query.Set("limit", "25")
	query.Set("offset", "0")
	r.URL.RawQuery = query.Encode()
	s.adminProducts(w, r)
}

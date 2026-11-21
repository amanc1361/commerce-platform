package httpapi

import (
	"errors"
	"github.com/dysonkala/platform/backend/internal/stocktrace"
	"net/http"
	"strings"

	"github.com/dysonkala/platform/backend/internal/aftersales"
	"github.com/go-chi/chi/v5"
)

func (s *Server) customerReturns(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	items, err := s.afterSales.CustomerReturns(r.Context(), claims.UserID)
	if handleAfterSalesError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": items})
}

func (s *Server) createReturn(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	var body struct {
		Reason string                 `json:"reason"`
		Items  []aftersales.ItemInput `json:"items"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	item, err := s.afterSales.Create(r.Context(), claims.UserID, chi.URLParam(r, "id"), body.Reason, body.Items)
	if handleAfterSalesError(w, err) {
		return
	}
	write(w, http.StatusCreated, map[string]any{"data": item})
}

func (s *Server) cancelReturn(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	item, err := s.afterSales.Cancel(r.Context(), claims.UserID, chi.URLParam(r, "id"))
	if handleAfterSalesError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": item})
}

func (s *Server) adminReturns(w http.ResponseWriter, r *http.Request) {
	page, err := s.afterSales.AdminReturns(r.Context(), strings.TrimSpace(r.URL.Query().Get("status")), intParam(r, "limit", 25, 1, 100), intParam(r, "offset", 0, 0, 100000))
	if handleAfterSalesError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": page})
}

func (s *Server) adminReturn(w http.ResponseWriter, r *http.Request) {
	item, err := s.afterSales.AdminReturn(r.Context(), chi.URLParam(r, "id"))
	if handleAfterSalesError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": item})
}

func (s *Server) adminTransitionReturn(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Status  string               `json:"status"`
		Checked stocktrace.Selection `json:"checked"`
		Restock bool                 `json:"restock"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	item, err := s.afterSales.Transition(r.Context(), chi.URLParam(r, "id"), strings.TrimSpace(body.Status), body.Restock, body.Checked)
	if handleAfterSalesError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": item})
}

func (s *Server) adminCreateRefund(w http.ResponseWriter, r *http.Request) {
	var body struct {
		AmountRial        int64  `json:"amount_rial"`
		Status            string `json:"status"`
		ProviderReference string `json:"provider_reference"`
		ToWallet          bool   `json:"to_wallet"`
		IdempotencyKey    string `json:"idempotency_key"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	item, err := s.afterSales.Refund(r.Context(), chi.URLParam(r, "id"), body.AmountRial, body.Status, body.ProviderReference, body.IdempotencyKey, body.ToWallet)
	if handleAfterSalesError(w, err) {
		return
	}
	write(w, http.StatusCreated, map[string]any{"data": item})
}

func handleAfterSalesError(w http.ResponseWriter, err error) bool {
	if err == nil {
		return false
	}
	switch {
	case errors.Is(err, aftersales.ErrNotFound):
		problem(w, http.StatusNotFound, "not_found", "درخواست مرجوعی پیدا نشد.")
	case errors.Is(err, aftersales.ErrInvalid):
		problem(w, http.StatusUnprocessableEntity, "invalid_return", "اطلاعات مرجوعی یا بازپرداخت معتبر نیست.")
	case errors.Is(err, aftersales.ErrInvalidTransition):
		problem(w, http.StatusConflict, "invalid_return_transition", "تغییر مرحله مرجوعی مجاز نیست.")
	case errors.Is(err, stocktrace.ErrMismatch):
		problem(w, 409, "stock_codes", "تعداد و شناسه واقعی کالای مرجوعی را بررسی کنید. کالای منقضی قابل برگشت به موجودی فروش نیست.")
	case errors.Is(err, aftersales.ErrConflict):
		problem(w, http.StatusConflict, "return_conflict", "درخواست با سفارش، تعداد قابل مرجوعی یا مانده قابل بازپرداخت سازگار نیست.")
	default:
		problem(w, http.StatusInternalServerError, "internal_error", "عملیات پس از فروش انجام نشد.")
	}
	return true
}

package httpapi

import (
	"errors"
	"net/http"

	"commerce-platform/backend/internal/promotions"
	"github.com/go-chi/chi/v5"
)

func (s *Server) adminPromotions(w http.ResponseWriter, r *http.Request) {
	items, err := s.promotions.List(r.Context())
	if handlePromotionAdminError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": items})
}

func (s *Server) adminCreatePromotion(w http.ResponseWriter, r *http.Request) {
	var input promotions.Promotion
	if decodeJSON(w, r, &input) != nil {
		return
	}
	item, err := s.promotions.Create(r.Context(), input)
	if handlePromotionAdminError(w, err) {
		return
	}
	write(w, http.StatusCreated, map[string]any{"data": item})
}

func (s *Server) adminUpdatePromotion(w http.ResponseWriter, r *http.Request) {
	var input promotions.Promotion
	if decodeJSON(w, r, &input) != nil {
		return
	}
	item, err := s.promotions.Update(r.Context(), chi.URLParam(r, "id"), input)
	if handlePromotionAdminError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": item})
}

func handlePromotionAdminError(w http.ResponseWriter, err error) bool {
	if err == nil {
		return false
	}
	switch {
	case errors.Is(err, promotions.ErrNotFound):
		problem(w, http.StatusNotFound, "not_found", "تخفیف موردنظر پیدا نشد.")
	case errors.Is(err, promotions.ErrInvalid):
		problem(w, http.StatusUnprocessableEntity, "invalid_promotion", "اطلاعات تخفیف معتبر نیست.")
	case errors.Is(err, promotions.ErrConflict):
		problem(w, http.StatusConflict, "promotion_conflict", "کد تخفیف تکراری است یا با وضعیت فعلی سازگار نیست.")
	default:
		problem(w, http.StatusInternalServerError, "internal_error", "مدیریت تخفیف انجام نشد.")
	}
	return true
}

func (s *Server) productBundles(w http.ResponseWriter, r *http.Request) {
	items, err := s.promotions.BundleOffers(r.Context(), r.URL.Query().Get("product_id"))
	if err != nil {
		problem(w, 500, "internal_error", "دریافت بسته‌های پیشنهادی انجام نشد.")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, map[string]any{"data": items})
}

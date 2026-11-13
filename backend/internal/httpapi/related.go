package httpapi

import (
	"errors"
	"net/http"

	"github.com/dysonkala/platform/backend/internal/catalog"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (s *Server) relatedProducts(w http.ResponseWriter, r *http.Request) {
	product, err := s.repo.BySlug(r.Context(), chi.URLParam(r, "slug"))
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, http.StatusNotFound, "not_found", "محصول پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "دریافت محصول انجام نشد.")
		return
	}
	items, err := s.repo.Related(r.Context(), product.ID)
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "دریافت پیشنهادهای مرتبط انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": items})
}

func (s *Server) adminRelatedProducts(w http.ResponseWriter, r *http.Request) {
	items, err := s.catalogAdmin.RelatedProducts(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "دریافت پیشنهادهای مرتبط انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": items})
}

func (s *Server) adminSetRelatedProducts(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Items []catalog.AdminRelatedProduct `json:"items"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if len(body.Items) > 24 {
		problem(w, http.StatusUnprocessableEntity, "invalid_related_products", "حداکثر ۲۴ پیشنهاد قابل ثبت است.")
		return
	}
	if err := s.catalogAdmin.SetRelatedProducts(r.Context(), chi.URLParam(r, "id"), body.Items); errors.Is(err, pgx.ErrNoRows) {
		problem(w, http.StatusNotFound, "not_found", "محصول پیدا نشد.")
		return
	} else if err != nil {
		problem(w, http.StatusUnprocessableEntity, "invalid_related_products", "محصولات یا نوع ارتباط معتبر نیستند.")
		return
	}
	write(w, http.StatusOK, map[string]bool{"ok": true})
}

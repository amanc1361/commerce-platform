package httpapi

import (
	"errors"
	"net/http"

	"commerce-platform/backend/internal/catalog"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (s *Server) adminSaveProductMedia(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Base  *[]catalog.AdminMedia `json:"base"`
		Items *[]catalog.AdminMedia `json:"items"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if body.Base == nil || body.Items == nil {
		problem(w, 422, "invalid_media", "فهرست قبلی و جدید تصاویر لازم است.")
		return
	}
	items, err := s.catalogAdmin.SaveMedia(r.Context(), chi.URLParam(r, "id"), *body.Base, *body.Items)
	switch {
	case errors.Is(err, catalog.ErrMediaChanged):
		problem(w, 409, "media_changed", "گالری در جای دیگری تغییر کرده است؛ تغییرات شما حفظ شده، برای دریافت نسخه جدید لغو تغییرات را بزنید.")
	case errors.Is(err, catalog.ErrPrimaryImageRequired):
		problem(w, 409, "primary_image_required", "محصول فعال باید تصویر اصلی داشته باشد.")
	case errors.Is(err, catalog.ErrInvalidMedia):
		problem(w, 422, "invalid_media", "تصاویر، ارتباط تنوع و تصویر اصلی را بررسی کنید.")
	case errors.Is(err, pgx.ErrNoRows):
		problem(w, 404, "not_found", "محصول پیدا نشد.")
	case err != nil:
		problem(w, 500, "media_save_failed", "ذخیره گالری انجام نشد؛ تغییرات شما حفظ شده است.")
	default:
		write(w, 200, map[string]any{"data": items})
	}
}

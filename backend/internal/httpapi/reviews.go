package httpapi

import (
	"errors"
	"net/http"
	"strings"

	"github.com/dysonkala/platform/backend/internal/reviews"
	"github.com/go-chi/chi/v5"
)

func (s *Server) productReviews(w http.ResponseWriter, r *http.Request) {
	page, err := s.reviews.Public(r.Context(), chi.URLParam(r, "slug"), intParam(r, "limit", 12, 1, 50), intParam(r, "offset", 0, 0, 100000))
	if handleReviewError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": page})
}

func (s *Server) customerReviews(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	items, err := s.reviews.Mine(r.Context(), claims.UserID)
	if handleReviewError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": items})
}

func (s *Server) upsertReview(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	var body reviews.Input
	if decodeJSON(w, r, &body) != nil {
		return
	}
	item, err := s.reviews.Upsert(r.Context(), claims.UserID, chi.URLParam(r, "id"), body)
	if handleReviewError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": item})
}

func (s *Server) adminReviews(w http.ResponseWriter, r *http.Request) {
	page, err := s.reviews.Admin(r.Context(), strings.TrimSpace(r.URL.Query().Get("status")), strings.TrimSpace(r.URL.Query().Get("q")), intParam(r, "limit", 25, 1, 100), intParam(r, "offset", 0, 0, 100000))
	if handleReviewError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": page})
}

func (s *Server) adminModerateReview(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Status     string `json:"status"`
		AdminReply string `json:"admin_reply"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	item, err := s.reviews.Moderate(r.Context(), chi.URLParam(r, "id"), body.Status, body.AdminReply)
	if handleReviewError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": item})
}

func handleReviewError(w http.ResponseWriter, err error) bool {
	if err == nil {
		return false
	}
	switch {
	case errors.Is(err, reviews.ErrNotFound):
		problem(w, http.StatusNotFound, "not_found", "محصول یا نظر پیدا نشد.")
	case errors.Is(err, reviews.ErrInvalid):
		problem(w, http.StatusUnprocessableEntity, "invalid_review", "امتیاز باید بین یک تا پنج و متن نظر بین ۱۰ تا ۳۰۰۰ نویسه باشد.")
	case errors.Is(err, reviews.ErrNotEligible):
		problem(w, http.StatusForbidden, "review_not_eligible", "ثبت نظر فقط برای خرید تحویل‌شده این محصول امکان‌پذیر است.")
	default:
		problem(w, http.StatusInternalServerError, "internal_error", "عملیات نقد و امتیاز انجام نشد.")
	}
	return true
}

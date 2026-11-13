package httpapi

import (
	"errors"
	"net/http"

	"github.com/dysonkala/platform/backend/internal/auth"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (s *Server) adminAccessUsers(w http.ResponseWriter, r *http.Request) {
	page, err := s.access.Users(r.Context(), r.URL.Query().Get("q"), intParam(r, "limit", 50, 1, 100), intParam(r, "offset", 0, 0, 100000))
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "دریافت کاربران انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": page})
}

func (s *Server) adminSetUserAccess(w http.ResponseWriter, r *http.Request) {
	var body struct {
		IsActive bool     `json:"is_active"`
		Roles    []string `json:"roles"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	claims, _ := s.currentUser(r)
	err := s.access.SetUserAccess(r.Context(), claims.UserID, chi.URLParam(r, "id"), auth.UserAccessInput{IsActive: body.IsActive, Roles: body.Roles})
	if handleAccessError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) adminAccessRoles(w http.ResponseWriter, r *http.Request) {
	items, err := s.access.Overview(r.Context())
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "دریافت نقش‌ها انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": items})
}

func (s *Server) adminCreateRole(w http.ResponseWriter, r *http.Request) {
	body, ok := decodeRoleInput(w, r, true)
	if !ok {
		return
	}
	id, err := s.access.CreateRole(r.Context(), body)
	if handleAccessError(w, err) {
		return
	}
	write(w, http.StatusCreated, map[string]any{"data": map[string]string{"id": id}})
}

func (s *Server) adminUpdateRole(w http.ResponseWriter, r *http.Request) {
	body, ok := decodeRoleInput(w, r, false)
	if !ok {
		return
	}
	if handleAccessError(w, s.access.UpdateRole(r.Context(), chi.URLParam(r, "id"), body)) {
		return
	}
	write(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) adminDeleteRole(w http.ResponseWriter, r *http.Request) {
	if handleAccessError(w, s.access.DeleteRole(r.Context(), chi.URLParam(r, "id"))) {
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func decodeRoleInput(w http.ResponseWriter, r *http.Request, requireCode bool) (auth.RoleInput, bool) {
	var body struct {
		Code        string   `json:"code"`
		Title       string   `json:"title"`
		Permissions []string `json:"permissions"`
	}
	if decodeJSON(w, r, &body) != nil {
		return auth.RoleInput{}, false
	}
	if body.Title == "" || (requireCode && body.Code == "") || len(body.Permissions) > 100 {
		problem(w, http.StatusUnprocessableEntity, "invalid_access", "اطلاعات نقش معتبر نیست.")
		return auth.RoleInput{}, false
	}
	return auth.RoleInput{Code: body.Code, Title: body.Title, Permissions: body.Permissions}, true
}

func handleAccessError(w http.ResponseWriter, err error) bool {
	if err == nil {
		return false
	}
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		problem(w, http.StatusNotFound, "not_found", "کاربر یا نقش پیدا نشد.")
	case errors.Is(err, auth.ErrSelfLockout):
		problem(w, http.StatusConflict, "self_lockout", "نمی‌توانید دسترسی مدیریتی حساب خودتان را حذف کنید.")
	case errors.Is(err, auth.ErrLastAdministrator):
		problem(w, http.StatusConflict, "last_administrator", "آخرین مدیر فعال را نمی‌توان غیرفعال کرد.")
	case errors.Is(err, auth.ErrProtectedRole):
		problem(w, http.StatusConflict, "protected_role", "این نقش سیستمی قابل حذف یا تغییر نیست.")
	case errors.Is(err, auth.ErrRoleInUse):
		problem(w, http.StatusConflict, "role_in_use", "این نقش به کاربر اختصاص داده شده و فعلاً قابل حذف نیست.")
	case errors.Is(err, auth.ErrInvalidAccess):
		problem(w, http.StatusUnprocessableEntity, "invalid_access", "نقش‌ها یا مجوزهای انتخاب‌شده معتبر نیستند.")
	default:
		problem(w, http.StatusUnprocessableEntity, "access_update_failed", "تغییر دسترسی انجام نشد.")
	}
	return true
}

package httpapi

import (
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (s *Server) adminSavedViews(w http.ResponseWriter, r *http.Request) {
	section := chi.URLParam(r, "section")
	permission := "catalog.read"
	fields := map[string]bool{"q": true, "state": true, "category": true}
	switch section {
	case "inventory":
		fields = map[string]bool{"q": true, "low_stock": true, "out_of_stock": true}
	case "orders":
		permission = "orders.read"
		fields = map[string]bool{"q": true, "status": true, "payment_status": true}
	case "products":
	default:
		problem(w, 404, "not_found", "بخش پیدا نشد.")
		return
	}
	claims, _ := s.currentUser(r)
	allowed, err := s.permissions.HasAny(r.Context(), claims.UserID, permission)
	if err != nil {
		problem(w, 500, "internal_error", "بررسی دسترسی انجام نشد.")
		return
	}
	if !allowed {
		problem(w, 403, "forbidden", "دسترسی این بخش را ندارید.")
		return
	}
	switch r.Method {
	case http.MethodGet:
		rows, err := s.db.Query(r.Context(), `SELECT id::text,name,filters FROM admin_saved_views WHERE user_id=$1 AND section=$2 ORDER BY name,id`, claims.UserID, section)
		if err != nil {
			problem(w, 500, "internal_error", "دریافت نماها انجام نشد.")
			return
		}
		items, err := pgx.CollectRows(rows, pgx.RowToMap)
		if err != nil {
			problem(w, 500, "internal_error", "دریافت نماها انجام نشد.")
			return
		}
		write(w, 200, map[string]any{"data": items})
	case http.MethodPost:
		var body struct {
			Name    string            `json:"name"`
			Filters map[string]string `json:"filters"`
		}
		if decodeJSON(w, r, &body) != nil {
			return
		}
		body.Name = strings.TrimSpace(body.Name)
		if body.Name == "" || utf8.RuneCountInString(body.Name) > 80 || body.Filters == nil || len(body.Filters) > len(fields) {
			problem(w, 422, "invalid_view", "نام نما و فیلترها معتبر نیستند.")
			return
		}
		for key, value := range body.Filters {
			if !fields[key] || utf8.RuneCountInString(value) > 512 {
				problem(w, 422, "invalid_view", "فیلتر معتبر نیست.")
				return
			}
		}
		var id string
		err = s.db.QueryRow(r.Context(), `INSERT INTO admin_saved_views(user_id,section,name,filters) VALUES($1,$2,$3,$4)
   ON CONFLICT(user_id,section,name) DO UPDATE SET filters=excluded.filters,updated_at=now() RETURNING id::text`, claims.UserID, section, body.Name, body.Filters).Scan(&id)
		if err != nil {
			problem(w, 500, "internal_error", "ذخیره نما انجام نشد.")
			return
		}
		write(w, 200, map[string]any{"data": map[string]string{"id": id}})
	case http.MethodDelete:
		tag, err := s.db.Exec(r.Context(), `DELETE FROM admin_saved_views WHERE id::text=$1 AND user_id=$2 AND section=$3`, chi.URLParam(r, "id"), claims.UserID, section)
		if err != nil {
			problem(w, 500, "internal_error", "حذف نما انجام نشد.")
			return
		}
		if tag.RowsAffected() == 0 {
			problem(w, 404, "not_found", "نما پیدا نشد.")
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

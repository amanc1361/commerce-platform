package httpapi

import (
	"encoding/json"
	"errors"
	"time"
	"log/slog"
	"net/http"
	"strings"

	"commerce-platform/backend/internal/auth"
	"commerce-platform/backend/internal/changehistory"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5"
)

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(status int) {
	w.status = status
	w.ResponseWriter.WriteHeader(status)
}

func (w *statusWriter) Write(body []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	return w.ResponseWriter.Write(body)
}

// auditAdminMutations provides a complete operational trail for successful
// admin writes. Domain handlers may additionally write atomic business audit
// records in their own transaction.
func (s *Server) auditAdminMutations(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost && r.Method != http.MethodPatch && r.Method != http.MethodPut && r.Method != http.MethodDelete {
			next.ServeHTTP(w, r)
			return
		}
		recorder := &statusWriter{ResponseWriter: w}
		claims, authenticated := r.Context().Value(authContextKey{}).(auth.Claims)
		if authenticated {
			r = r.WithContext(changehistory.WithActor(r.Context(), claims.UserID))
		}
		next.ServeHTTP(recorder, r)
		if recorder.status < 200 || recorder.status >= 400 {
			return
		}
		if !authenticated {
			return
		}
		route := chi.RouteContext(r.Context()).RoutePattern()
		metadata, _ := json.Marshal(map[string]any{
			"method":     r.Method,
			"route":      route,
			"request_id": middleware.GetReqID(r.Context()),
			"remote_ip":  r.RemoteAddr,
			"user_agent": r.UserAgent(),
			"status":     recorder.status,
		})
		_, err := s.db.Exec(r.Context(), `
			INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,metadata)
			VALUES($1,$2,'http_route',$3,$4)
		`, claims.UserID, "admin."+strings.ToLower(r.Method), route, metadata)
		if err != nil {
			slog.Error("admin audit write failed", "error", err, "route", route)
		}
	})
}

func (s *Server) adminSettingsLastChange(w http.ResponseWriter, r *http.Request) {
	var routes []string
	switch chi.URLParam(r, "section") {
	case "store":
		routes = []string{"/admin/store-profile", "/admin/shipping-methods"}
	case "services":
		routes = []string{"/admin/settings/integrations/{kind}"}
	case "appearance":
		routes = []string{"/admin/storefront-palette"}
	default:
		problem(w, 404, "not_found", "بخش تنظیمات پیدا نشد.")
		return
	}

	var actor string
	var changedAt time.Time
	err := s.db.QueryRow(r.Context(), `
		SELECT COALESCE(NULLIF(trim(concat_ws(' ',u.first_name,u.last_name)),''),a.actor_id::text,''),
		       a.created_at
		FROM audit_logs a
		LEFT JOIN users u ON u.id=a.actor_id
		WHERE a.entity_type='http_route' AND a.entity_id = ANY(
			SELECT '/api/v1'||route FROM unnest($1::text[]) AS route
			UNION ALL SELECT route FROM unnest($1::text[]) AS route
		)
		ORDER BY a.created_at DESC,a.id DESC LIMIT 1
	`, routes).Scan(&actor, &changedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		write(w, 200, map[string]any{"data": nil})
		return
	}
	if err != nil {
		problem(w, 500, "internal_error", "سابقه تنظیمات دریافت نشد.")
		return
	}
	write(w, 200, map[string]any{"data": map[string]any{"actor": actor, "changed_at": changedAt}})
}

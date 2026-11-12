package httpapi

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"

	"github.com/dysonkala/platform/backend/internal/auth"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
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
		next.ServeHTTP(recorder, r)
		if recorder.status < 200 || recorder.status >= 400 {
			return
		}
		claims, ok := r.Context().Value(authContextKey{}).(auth.Claims)
		if !ok {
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

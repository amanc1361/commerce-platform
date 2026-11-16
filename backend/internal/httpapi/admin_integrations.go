package httpapi

import (
	"encoding/json"
	"net/http"

	"github.com/dysonkala/platform/backend/internal/integrations"
	"github.com/go-chi/chi/v5"
)

func (s *Server) adminIntegrationSettings(w http.ResponseWriter, r *http.Request) {
	sms, err := s.integrations.Get(r.Context(), "sms")
	if err != nil {
		problem(w, 500, "settings_failed", "دریافت تنظیمات پیامک انجام نشد.")
		return
	}
	payment, err := s.integrations.Get(r.Context(), "payment")
	if err != nil {
		problem(w, 500, "settings_failed", "دریافت تنظیمات پرداخت انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": []integrations.View{sms, payment}})
}
func (s *Server) adminSaveIntegrationSettings(w http.ResponseWriter, r *http.Request) {
	kind := chi.URLParam(r, "kind")
	var input integrations.Update
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<10)).Decode(&input) != nil {
		problem(w, 422, "invalid_settings", "اطلاعات تنظیمات معتبر نیست.")
		return
	}
	claims, _ := s.currentUser(r)
	view, err := s.integrations.Save(r.Context(), kind, claims.UserID, input)
	if err != nil {
		problem(w, 422, "invalid_settings", err.Error())
		return
	}
	write(w, 200, map[string]any{"data": view})
}

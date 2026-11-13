package httpapi

import "net/http"

func (s *Server) adminAnalytics(w http.ResponseWriter, r *http.Request) {
	days := intParam(r, "days", 30, 7, 90)
	snapshot, err := s.analytics.Snapshot(r.Context(), days)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت گزارش مدیریتی انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": snapshot})
}

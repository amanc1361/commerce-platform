package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"

	torobintegration "github.com/dysonkala/platform/backend/internal/torob"
)

func (s *Server) authenticateTorob(w http.ResponseWriter, r *http.Request) bool {
	if s.torob == nil || s.torob.Verifier == nil || s.torob.Verifier.VerifyRequest(r) != nil {
		write(w, http.StatusUnauthorized, map[string]string{"error": "invalid torob token"})
		return false
	}
	return true
}

func (s *Server) torobProducts(w http.ResponseWriter, r *http.Request) {
	if !s.authenticateTorob(w, r) {
		return
	}
	var request torobintegration.ProductRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&request); err != nil {
		write(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		write(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	response, err := s.torob.Products(r.Context(), request)
	if errors.Is(err, torobintegration.ErrDisabled) {
		write(w, http.StatusForbidden, map[string]string{"error": "torob product api is disabled"})
		return
	}
	if err != nil {
		if validationErr := request.Validate(); validationErr != nil {
			write(w, http.StatusBadRequest, map[string]string{"error": validationErr.Error()})
			return
		}
		problem(w, http.StatusInternalServerError, "torob_products_failed", "دریافت محصولات برای ترب انجام نشد.")
		return
	}
	write(w, http.StatusOK, response)
}

func (s *Server) torobOrders(w http.ResponseWriter, r *http.Request) {
	if !s.authenticateTorob(w, r) {
		return
	}
	purchasedAfterRaw := r.URL.Query().Get("purchase_timestamp_gt")
	purchasedAfter, err := time.Parse(time.RFC3339Nano, purchasedAfterRaw)
	if err != nil {
		write(w, http.StatusBadRequest, map[string]string{"error": "purchase_timestamp_gt must be an ISO 8601 timestamp"})
		return
	}
	limit, err := strconv.Atoi(r.URL.Query().Get("limit"))
	if err != nil || limit < 1 || limit > 1000 {
		write(w, http.StatusBadRequest, map[string]string{"error": "limit must be between 1 and 1000"})
		return
	}
	orders, err := s.torob.Orders(r.Context(), purchasedAfter, limit)
	if errors.Is(err, torobintegration.ErrDisabled) {
		write(w, http.StatusForbidden, map[string]any{"success": false, "error": "torob order tracking is disabled"})
		return
	}
	if err != nil {
		problem(w, http.StatusInternalServerError, "torob_orders_failed", "دریافت سفارش‌های ترب انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"success": true, "data": orders})
}

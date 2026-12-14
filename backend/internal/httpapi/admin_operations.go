package httpapi

import (
	"commerce-platform/backend/internal/stocktrace"
	"errors"
	"net/http"
	"strings"

	"commerce-platform/backend/internal/operations"
	"github.com/go-chi/chi/v5"
)

func (s *Server) adminOrder(w http.ResponseWriter, r *http.Request) {
	item, err := s.operations.Order(r.Context(), chi.URLParam(r, "id"))
	if handleOperationsError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": item})
}

func (s *Server) adminSetOrderStatus(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Status string `json:"status"`
		Reason string `json:"reason"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	claims, _ := s.currentUser(r)
	err := s.operations.UpdateOrderStatus(r.Context(), chi.URLParam(r, "id"), claims.UserID, strings.TrimSpace(body.Status), strings.TrimSpace(body.Reason))
	if handleOperationsError(w, err) {
		return
	}
	item, err := s.operations.Order(r.Context(), chi.URLParam(r, "id"))
	if handleOperationsError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": item})
}

func (s *Server) adminSetShipment(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Checked      stocktrace.Selection `json:"checked"`
		Carrier      string               `json:"carrier"`
		TrackingCode string               `json:"tracking_code"`
		Status       string               `json:"status"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	claims, _ := s.currentUser(r)
	err := s.operations.UpdateShipment(r.Context(), chi.URLParam(r, "id"), claims.UserID, body.Carrier, body.TrackingCode, body.Status, body.Checked)
	if handleOperationsError(w, err) {
		return
	}
	item, err := s.operations.Order(r.Context(), chi.URLParam(r, "id"))
	if handleOperationsError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": item})
}

func (s *Server) adminInventory(w http.ResponseWriter, r *http.Request) {
	filter := operations.InventoryFilter{Query: r.URL.Query().Get("q"), LowStock: r.URL.Query().Get("low_stock") == "true", OutOfStock: r.URL.Query().Get("out_of_stock") == "true", Limit: intParam(r, "limit", 50, 1, 100), Offset: intParam(r, "offset", 0, 0, 100000)}
	page, err := s.operations.Inventory(r.Context(), filter)
	if handleOperationsError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": page})
}

func (s *Server) adminAdjustInventory(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Delta         int    `json:"delta"`
		PreviousStock *int   `json:"previous_stock"`
		Reason        string `json:"reason"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	item, err := s.operations.AdjustInventoryChecked(r.Context(), chi.URLParam(r, "variantID"), body.Delta, body.Reason, body.PreviousStock)
	if handleOperationsError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": item})
}

func (s *Server) adminInventoryMovements(w http.ResponseWriter, r *http.Request) {
	items, err := s.operations.InventoryMovements(r.Context(), chi.URLParam(r, "variantID"), intParam(r, "limit", 20, 1, 100))
	if handleOperationsError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": items})
}

func handleOperationsError(w http.ResponseWriter, err error) bool {
	if err == nil {
		return false
	}
	switch {
	case errors.Is(err, operations.ErrNotFound):
		problem(w, 404, "not_found", "رکورد درخواستی پیدا نشد.")
	case errors.Is(err, operations.ErrInvalidTransition):
		problem(w, 409, "invalid_transition", "تغییر وضعیت سفارش با مرحله فعلی سازگار نیست.")
	case errors.Is(err, stocktrace.ErrStockChanged):
		problem(w, 409, "stock_changed", err.Error())
	case errors.Is(err, stocktrace.ErrManagedStock):
		problem(w, 409, "managed_stock", err.Error())
	case errors.Is(err, stocktrace.ErrMismatch):
		problem(w, 409, "stock_codes", "شناسه‌ها را با کالای آماده ارسال تطبیق دهید و محموله منقضی را جایگزین کنید.")
	case errors.Is(err, operations.ErrConflict):
		problem(w, 409, "conflict", "اطلاعات ارسالی با وضعیت فعلی سازگار نیست.")
	default:
		problem(w, 500, "internal_error", "عملیات مدیریتی انجام نشد.")
	}
	return true
}

// adminQueueCounts returns only the queues the current operator may read.
func (s *Server) adminQueueCounts(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	counts := map[string]int64{}
	queues := []struct{ key, permission, query string }{
		{"orders", "orders.read", "SELECT count(*) FROM orders WHERE status='processing'"},
		{"returns", "returns.read", "SELECT count(*) FROM returns WHERE status='requested'"},
		{"inventory", "catalog.read", "SELECT count(*) FROM inventory i JOIN product_variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id WHERE i.on_hand-i.reserved<=3"},
	}
	for _, queue := range queues {
		allowed, err := s.permissions.HasAny(r.Context(), claims.UserID, queue.permission)
		if err != nil {
			problem(w, 500, "internal_error", "بررسی دسترسی انجام نشد.")
			return
		}
		if !allowed {
			continue
		}
		var count int64
		if err := s.db.QueryRow(r.Context(), queue.query).Scan(&count); err != nil {
			problem(w, 500, "internal_error", "دریافت آمار صف‌ها انجام نشد.")
			return
		}
		counts[queue.key] = count
	}
	write(w, http.StatusOK, map[string]any{"data": counts})
}

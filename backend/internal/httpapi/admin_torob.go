package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	torobintegration "github.com/dysonkala/platform/backend/internal/torob"
)

func (s *Server) adminTorobShop(w http.ResponseWriter, r *http.Request) {
	client, err := s.torob.ShopClient(r.Context())
	if errors.Is(err, torobintegration.ErrDisabled) {
		problem(w, http.StatusConflict, "torob_not_configured", "کلید Shop API ترب ثبت نشده است.")
		return
	}
	if err != nil {
		problem(w, http.StatusInternalServerError, "torob_settings_failed", "خواندن تنظیمات ترب انجام نشد.")
		return
	}
	shop, err := client.Shop(r.Context())
	if err != nil {
		problem(w, http.StatusBadGateway, "torob_shop_failed", "ارتباط با پنل ترب انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": shop})
}

func (s *Server) adminTorobProducts(w http.ResponseWriter, r *http.Request) {
	client, err := s.torob.ShopClient(r.Context())
	if err != nil {
		problem(w, http.StatusConflict, "torob_not_configured", "کلید Shop API ترب ثبت نشده است.")
		return
	}
	var body struct {
		ProductIDs   []string `json:"product_ids"`
		Status       string   `json:"status"`
		UpdatedSince string   `json:"updated_since"`
		Cursor       string   `json:"cursor"`
		PageSize     int      `json:"page_size"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 256<<10)).Decode(&body) != nil {
		problem(w, http.StatusUnprocessableEntity, "invalid_torob_filter", "فیلتر محصولات ترب معتبر نیست.")
		return
	}
	page, err := client.Products(r.Context(), torobintegration.ShopProductFilter{ProductIDs: body.ProductIDs, Status: strings.TrimSpace(body.Status), UpdatedSince: strings.TrimSpace(body.UpdatedSince)}, body.PageSize, strings.TrimSpace(body.Cursor))
	if err != nil {
		problem(w, http.StatusBadGateway, "torob_products_failed", "دریافت محصولات پنل ترب انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": page})
}

func (s *Server) adminTorobProductsActive(w http.ResponseWriter, r *http.Request) {
	client, err := s.torob.ShopClient(r.Context())
	if err != nil {
		problem(w, http.StatusConflict, "torob_not_configured", "کلید Shop API ترب ثبت نشده است.")
		return
	}
	var body struct {
		ProductIDs []string `json:"product_ids"`
		Active     bool     `json:"active"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 512<<10)).Decode(&body) != nil {
		problem(w, http.StatusUnprocessableEntity, "invalid_torob_products", "فهرست محصولات ترب معتبر نیست.")
		return
	}
	result, err := client.SetProductsActive(r.Context(), body.ProductIDs, body.Active)
	if err != nil {
		problem(w, http.StatusBadGateway, "torob_products_update_failed", "تغییر وضعیت محصولات در ترب انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": result, "count": len(body.ProductIDs)})
}

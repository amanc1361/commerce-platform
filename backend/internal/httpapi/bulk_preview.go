package httpapi

import (
	"net/http"
	"strconv"
	"strings"
)

type bulkPreviewRow struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	SKU       string `json:"sku"`
	Price     *int64 `json:"price_rial"`
	CompareAt *int64 `json:"compare_at_rial"`
	State     string `json:"state"`
	Error     string `json:"error"`
}

func (s *Server) previewBulkCatalog(w http.ResponseWriter, r *http.Request) {
	body := bulkCatalogInput{IDs: strings.Split(r.URL.Query().Get("ids"), ","), State: r.URL.Query().Get("state")}
	if raw := r.URL.Query().Get("price_rial"); raw != "" {
		price, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			problem(w, 422, "invalid_bulk", "قیمت معتبر نیست.")
			return
		}
		body.Price = &price
	}
	if !body.valid() {
		problem(w, 422, "invalid_bulk", "انتخاب‌ها و عملیات گروهی معتبر نیستند.")
		return
	}
	query := `SELECT p.id::text,p.name,'' AS sku,NULL::bigint,NULL::bigint,p.state::text
     FROM products p WHERE p.id::text=ANY($1::text[]) ORDER BY p.name,p.id`
	if body.Price != nil {
		query = `SELECT v.id::text,p.name,v.sku,vp.price_rial,vp.compare_at_rial,p.state::text
   FROM product_variants v JOIN products p ON p.id=v.product_id
   LEFT JOIN variant_prices vp ON vp.variant_id=v.id
   WHERE v.id::text=ANY($1::text[]) ORDER BY p.name,v.sku,v.id`
	}
	rows, err := s.db.Query(r.Context(), query, body.IDs)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت پیش‌نمایش انجام نشد.")
		return
	}
	defer rows.Close()
	result := []bulkPreviewRow{}
	found := map[string]bool{}
	for rows.Next() {
		var row bulkPreviewRow
		if err = rows.Scan(&row.ID, &row.Name, &row.SKU, &row.Price, &row.CompareAt, &row.State); err != nil {
			problem(w, 500, "internal_error", "دریافت پیش‌نمایش انجام نشد.")
			return
		}
		if body.Price != nil && row.CompareAt != nil && *row.CompareAt < *body.Price {
			row.Error = "قیمت جدید از قیمت مقایسه‌ای بیشتر است."
		}
		found[row.ID] = true
		result = append(result, row)
	}
	if rows.Err() != nil {
		problem(w, 500, "internal_error", "دریافت پیش‌نمایش انجام نشد.")
		return
	}
	for _, id := range body.IDs {
		if !found[id] {
			result = append(result, bulkPreviewRow{ID: id, Error: "این انتخاب دیگر موجود نیست."})
			found[id] = true
		}
	}
	write(w, 200, map[string]any{"data": result})
}

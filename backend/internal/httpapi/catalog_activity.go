package httpapi

import (
	"context"
	"github.com/jackc/pgx/v5"
	"net/http"
	"strings"
)

func (s *Server) catalogRows(ctx context.Context, sql string, args ...any) ([]map[string]any, error) {
	rows, err := s.db.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToMap)
}
func (s *Server) catalogActivity(w http.ResponseWriter, r *http.Request) {
	days := intParam(r, "days", 30, 7, 90)
	queries, err := s.catalogRows(r.Context(), `SELECT term,sum(requests)::bigint AS requests,sum(empty_results)::bigint AS empty_results FROM catalog_search_daily WHERE day >= (now() AT TIME ZONE 'Asia/Tehran')::date-$1::int+1 GROUP BY term ORDER BY sum(empty_results) DESC,sum(requests) DESC,term LIMIT 30`, days)
	if err != nil {
		problem(w, 500, "report_unavailable", "گزارش جست‌وجو دریافت نشد.")
		return
	}
	products, err := s.catalogRows(r.Context(), `SELECT p.name,sum(s.views)::bigint AS views,sum(s.cart_additions)::bigint AS additions FROM product_daily_stats s JOIN products p ON p.id=s.product_id WHERE s.day >= (now() AT TIME ZONE 'Asia/Tehran')::date-$1::int+1 GROUP BY p.id ORDER BY sum(s.cart_additions)=0 DESC,sum(s.views) DESC,p.id LIMIT 30`, days)
	if err != nil {
		problem(w, 500, "report_unavailable", "گزارش محصولات دریافت نشد.")
		return
	}
	demand, err := s.catalogRows(r.Context(), `SELECT v.sku,p.name,count(*) AS waiting FROM stock_watches w JOIN product_variants v ON v.id=w.variant_id JOIN products p ON p.id=v.product_id WHERE w.ready_at IS NULL GROUP BY v.id,p.id ORDER BY count(*) DESC,v.sku LIMIT 30`)
	if err != nil {
		problem(w, 500, "report_unavailable", "گزارش تقاضا دریافت نشد.")
		return
	}
	write(w, 200, map[string]any{"data": map[string]any{"queries": queries, "products": products, "demand": demand}})
}
func (s *Server) catalogIssues(w http.ResponseWriter, r *http.Request) {
	items, err := s.catalogRows(r.Context(), `SELECT * FROM (SELECT p.id::text,p.name,
 EXISTS(SELECT 1 FROM product_variants v JOIN inventory i ON i.variant_id=v.id LEFT JOIN variant_prices vp ON vp.variant_id=v.id WHERE v.product_id=p.id AND v.is_active AND i.on_hand>i.reserved AND coalesce(vp.price_rial,0)=0) AS price,
 NOT EXISTS(SELECT 1 FROM product_media m WHERE m.product_id=p.id AND m.kind='image') AS image,
 EXISTS(SELECT 1 FROM category_attributes ca WHERE ca.category_id=p.primary_category_id AND ca.required
 AND NOT EXISTS(SELECT 1 FROM product_attribute_values a WHERE a.attribute_id=ca.attribute_id AND a.product_id=p.id)
 AND NOT EXISTS(SELECT 1 FROM product_variants v JOIN variant_attribute_values a ON a.variant_id=v.id WHERE v.product_id=p.id AND v.is_active AND a.attribute_id=ca.attribute_id)) AS specs
 FROM products p WHERE p.state='active') issues WHERE price OR image OR specs ORDER BY price DESC,name,id LIMIT 51 OFFSET $1`, intParam(r, "offset", 0, 0, 10000000))
	if err != nil {
		problem(w, 500, "issues_failed", "فهرست پیگیری دریافت نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}
func (s *Server) searchAliases(w http.ResponseWriter, r *http.Request) {
	if r.Method == "GET" {
		items, err := s.catalogRows(r.Context(), `SELECT phrase,target FROM catalog_search_aliases ORDER BY phrase`)
		if err != nil {
			problem(w, 500, "aliases_failed", "دریافت مترادف‌ها انجام نشد.")
			return
		}
		write(w, 200, map[string]any{"data": items})
		return
	}
	var body struct {
		Phrase string `json:"phrase"`
		Target string `json:"target"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	body.Phrase = strings.TrimSpace(body.Phrase)
	body.Target = strings.TrimSpace(body.Target)
	if body.Phrase == "" || len([]rune(body.Phrase)) > 120 || (r.Method == "PUT" && (body.Target == "" || len([]rune(body.Target)) > 120)) {
		problem(w, 422, "invalid_alias", "عبارت معتبر وارد کنید.")
		return
	}
	var err error
	if r.Method == "DELETE" {
		_, err = s.db.Exec(r.Context(), `DELETE FROM catalog_search_aliases WHERE alias=catalog_key($1)`, body.Phrase)
	} else {
		_, err = s.db.Exec(r.Context(), `INSERT INTO catalog_search_aliases(alias,phrase,target) VALUES(catalog_key($1),$1,$2) ON CONFLICT(alias) DO UPDATE SET phrase=excluded.phrase,target=excluded.target`, body.Phrase, body.Target)
	}
	if err != nil {
		problem(w, 500, "alias_failed", "ذخیره انجام نشد.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

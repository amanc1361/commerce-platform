package httpapi

import (
	"github.com/dysonkala/platform/backend/internal/catalog"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"net/http"
	"strings"
)

func (s *Server) categoryFacets(w http.ResponseWriter, r *http.Request) {
	attributes := catalogAttributeFilter(r)
	if len(attributes) > 16 {
		problem(w, 400, "too_many_attributes", "حداکثر ۱۶ ویژگی مجاز است.")
		return
	}
	items, err := s.repo.Facets(r.Context(), catalog.Filter{Attributes: attributes, Category: chi.URLParam(r, "slug"), Brand: r.URL.Query().Get("brand"), Available: r.URL.Query().Get("available") == "true"})
	if err != nil {
		problem(w, 500, "facets_failed", "دریافت فیلترهای دسته انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}
func (s *Server) categoryAttributeSettings(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT a.id::text AS attribute_id,a.name,a.is_filterable,(ca.attribute_id IS NOT NULL) AS selected,coalesce(ca.required,false) AS required,coalesce(ca.position,a.position) AS position FROM attributes a LEFT JOIN category_attributes ca ON ca.attribute_id=a.id AND ca.category_id=$1 ORDER BY position,a.name`, chi.URLParam(r, "id"))
	if err == nil {
		items, e := pgx.CollectRows(rows, pgx.RowToMap)
		if e == nil {
			write(w, 200, map[string]any{"data": items})
			return
		}
	}
	problem(w, 500, "attributes_failed", "دریافت ویژگی‌ها انجام نشد.")
}
func catalogAttributeFilter(r *http.Request) map[string]string {
	result := map[string]string{}
	for key, values := range r.URL.Query() {
		if code, ok := strings.CutPrefix(key, "attr."); ok && code != "" && len(values) > 0 && values[0] != "" {
			result[code] = values[0]
		}
	}
	return result
}

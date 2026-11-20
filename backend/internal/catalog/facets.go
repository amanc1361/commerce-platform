package catalog

import (
	"context"
	"fmt"
	"github.com/jackc/pgx/v5"
	"strings"
)

type FacetValue struct {
	Code  string `json:"code"`
	Name  string `json:"name"`
	Unit  string `json:"unit"`
	Value string `json:"value"`
	Count int64  `json:"count"`
}

// All variant-axis matches must belong to a single eligible variant. Counts ignore the
// selected value of the dimension being counted, so alternative options remain visible.
func facetMatch(f Filter, add func(any) string, counting bool) string {
	candidates := `SELECT v.id FROM product_variants v WHERE v.product_id=p.id AND v.is_active`
	if f.Available {
		candidates = `SELECT variant_id AS id FROM storefront_stock WHERE product_id=p.id AND purchasable`
	}
	clauses := []string{}
	if counting {
		clauses = append(clauses, "(fv.variant_id IS NULL OR fv.variant_id=axis.id)")
	}
	for code, value := range f.Attributes {
		key := add(code)
		clause := `EXISTS(SELECT 1 FROM storefront_attribute_values av WHERE av.product_id=p.id AND (av.variant_id IS NULL OR av.variant_id=axis.id) AND av.code=` + key + ` AND av.value=` + add(value) + `)`
		if counting {
			clause = "(fv.code=" + key + " OR " + clause + ")"
		}
		clauses = append(clauses, clause)
	}
	return `EXISTS(SELECT 1 FROM (SELECT NULL::uuid AS id UNION ALL ` + candidates + `) axis WHERE ` + strings.Join(clauses, " AND ") + ")"
}
func (r *Repository) Facets(ctx context.Context, filter Filter) ([]FacetValue, error) {
	args := []any{}
	add := func(v any) string { args = append(args, v); return fmt.Sprintf("$%d", len(args)) }
	// Counts describe the available choices for this category, brand and stock filter.
	selections := filter.Attributes
	filter.Attributes = nil
	where := filterWhere(filter, add)
	filter.Attributes = selections
	where = append(where, facetMatch(filter, add, true))
	category := add(filter.Category)
	rows, err := r.db.Query(ctx, `SELECT fv.code,fv.name,coalesce(fv.unit,''),fv.value,count(DISTINCT p.id)
 FROM products p LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN catalog_listing listing ON listing.product_id=p.id
 JOIN storefront_attribute_values fv ON fv.product_id=p.id
 JOIN attributes a ON a.code=fv.code JOIN category_attributes ca ON ca.attribute_id=a.id
 JOIN categories c ON c.id=ca.category_id WHERE c.slug=`+category+` AND fv.value<>'' AND `+strings.Join(where, " AND ")+`
 GROUP BY ca.position,fv.code,fv.name,fv.unit,fv.value ORDER BY ca.position,fv.name,fv.value`, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[FacetValue])
}

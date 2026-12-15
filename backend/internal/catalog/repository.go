package catalog

import (
	"context"
	"fmt"
	"strings"

	"commerce-platform/backend/internal/domain"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct{ db *pgxpool.Pool }
type Filter struct {
	Compact                      bool
	Attributes                   map[string]string
	Query, Category, Brand, Sort string
	Available                    bool
	MinPrice, MaxPrice           *int64
	Limit, Offset                int
}
type Category struct {
	SEO          domain.ProductSEO `json:"seo,omitempty"`
	ID           string            `json:"id"`
	Slug         string            `json:"slug"`
	Name         string            `json:"name"`
	Description  string            `json:"description,omitempty"`
	Image        string            `json:"image,omitempty"`
	ImageSource  string            `json:"imageSource,omitempty"`
	ParentID     string            `json:"parentId,omitempty"`
	ParentSlug   string            `json:"parentSlug,omitempty"`
	Count        int               `json:"count"`
	HeroFeatured bool              `json:"heroFeatured"`
	HeroPosition int               `json:"heroPosition,omitempty"`
}
type CategoryBrand struct {
	Slug  string `json:"slug"`
	Name  string `json:"name"`
	Count int    `json:"count"`
}

func NewRepository(db *pgxpool.Pool) *Repository { return &Repository{db: db} }

const productSelect = `SELECT p.id::text,p.slug,p.name,COALESCE(p.model,''),COALESCE(b.name,''),COALESCE(c.name,''),COALESCE(media.url,''),listing.min_price_rial,COALESCE(listing.is_available,false),COALESCE(listing.available_units,0),COALESCE(p.short_description,''),COALESCE(p.description,''),CASE WHEN EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id=p.id OFFSET 1) OR EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id=p.id AND v.sale_step_grams IS NOT NULL) OR EXISTS (SELECT 1 FROM product_variants v JOIN variant_attribute_values a ON a.variant_id=v.id WHERE v.product_id=p.id) THEN 'variable' ELSE 'simple' END,p.kind FROM products p LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.primary_category_id LEFT JOIN catalog_listing listing ON listing.product_id=p.id LEFT JOIN LATERAL(SELECT url FROM product_media WHERE product_id=p.id AND kind='image' ORDER BY is_primary DESC,position,id LIMIT 1) media ON true`

// Keep the suggestion list, result count and full catalog on the same matching rules.
const catalogMatches = `WITH phrases AS (
 SELECT $1::text AS phrase UNION SELECT target FROM catalog_search_aliases WHERE alias=catalog_key($1)
), tokens AS (
 SELECT DISTINCT phrase,catalog_key(token) AS key FROM phrases CROSS JOIN LATERAL regexp_split_to_table(phrase,'[[:space:]]+') AS token WHERE catalog_key(token)<>''
), needle AS (
 SELECT phrase,key,'%' || replace(replace(replace(key,'!','!!'),'%','!%'),'_','!_') || '%' AS pattern FROM tokens
), candidates AS (
 SELECT p.id,n.phrase,n.key, CASE WHEN catalog_key(n.phrase) IN (catalog_key(p.model),catalog_key(p.name)) THEN 0 ELSE 1 END AS rank
 FROM products p CROSS JOIN needle n WHERE p.state='active'
   AND catalog_key(p.name || ' ' || coalesce(p.model,'')) LIKE n.pattern ESCAPE '!'
 UNION ALL
 SELECT v.product_id,n.phrase,n.key,CASE WHEN catalog_key(v.sku)=catalog_key(n.phrase) THEN 0 ELSE 2 END
 FROM product_variants v CROSS JOIN needle n WHERE v.is_active AND catalog_key(v.sku) LIKE n.pattern ESCAPE '!'
 UNION ALL
 SELECT p.id,n.phrase,n.key,3 FROM brands b JOIN products p ON p.brand_id=b.id CROSS JOIN needle n
 WHERE p.state='active' AND catalog_key(b.name) LIKE n.pattern ESCAPE '!'
), complete AS (
 SELECT id,phrase,min(rank) AS rank FROM candidates GROUP BY id,phrase
 HAVING count(DISTINCT key)=(SELECT count(*) FROM tokens t WHERE t.phrase=candidates.phrase)
), matches AS (SELECT id,min(rank) AS rank FROM complete GROUP BY id) `

type Suggestion struct {
	Slug  string `json:"slug"`
	Name  string `json:"name"`
	Model string `json:"model"`
}

func (r *Repository) Suggestions(ctx context.Context, term string) ([]Suggestion, error) {
	rows, err := r.db.Query(ctx, catalogMatches+`SELECT p.slug,p.name,coalesce(p.model,'') FROM matches m
 JOIN products p ON p.id=m.id WHERE p.state='active' ORDER BY m.rank,p.name,p.id LIMIT 6`, term)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Suggestion])
}

func (r *Repository) Search(ctx context.Context, f Filter) ([]domain.Product, error) {
	args := []any{}
	add := func(v any) string { args = append(args, v); return fmt.Sprintf("$%d", len(args)) }
	prefix, join := "", ""
	if q := strings.TrimSpace(f.Query); q != "" {
		add(q)
		prefix = catalogMatches
		join = " JOIN matches m ON m.id=p.id "
	}
	where := filterWhere(f, add)
	order := catalogSortOrder(f.Sort)
	if prefix != "" && (f.Sort == "" || f.Sort == "relevance") {
		order = "m.rank," + order
	}
	order += ",p.id"
	limit := f.Limit
	if limit < 1 || limit > 50 {
		limit = 12
	}
	projection := productSelect
	if f.Compact {
		projection = strings.Replace(projection, "COALESCE(p.description,'')", "''::text", 1)
	}
	query := prefix + projection + join + " WHERE " + strings.Join(where, " AND ") + " ORDER BY " + order + " LIMIT " + add(limit) + " OFFSET " + add(f.Offset)
	rows, err := r.db.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []domain.Product{}
	for rows.Next() {
		p, e := scanProduct(rows)
		if e != nil {
			return nil, e
		}
		items = append(items, p)
	}
	return items, rows.Err()
}

func catalogSortOrder(value string) string {
	switch value {
	case "price_asc", "price-asc":
		return "listing.min_price_rial ASC NULLS LAST"
	case "price_desc", "price-desc":
		return "listing.min_price_rial DESC NULLS LAST"
	case "name":
		return "p.name ASC"
	default:
		return "p.published_at DESC NULLS LAST,p.created_at DESC"
	}
}
func filterWhere(f Filter, add func(any) string) []string {
	where := []string{"p.state='active'"}
	if f.Category != "" {
		category := add(f.Category)
		where = append(where, `EXISTS(WITH RECURSIVE tree AS (SELECT id FROM categories WHERE slug=`+category+` UNION ALL SELECT c.id FROM categories c JOIN tree t ON c.parent_id=t.id) SELECT 1 FROM tree WHERE tree.id=p.primary_category_id OR EXISTS(SELECT 1 FROM product_categories pc WHERE pc.product_id=p.id AND pc.category_id=tree.id))`)
	}
	if len(f.Attributes) > 0 {
		where = append(where, facetMatch(f, add, false))
	}
	if f.Brand != "" {
		where = append(where, "b.slug="+add(f.Brand))
	}
	if f.MinPrice != nil {
		where = append(where, "listing.min_price_rial >= "+add(*f.MinPrice))
	}
	if f.MaxPrice != nil {
		where = append(where, "listing.min_price_rial <= "+add(*f.MaxPrice))
	}
	if f.Available {
		where = append(where, "listing.is_available")
	}
	return where
}
func (r *Repository) Count(ctx context.Context, f Filter) (int, error) {
	args := []any{}
	add := func(v any) string { args = append(args, v); return fmt.Sprintf("$%d", len(args)) }
	prefix, join := "", ""
	if q := strings.TrimSpace(f.Query); q != "" {
		add(q)
		prefix = catalogMatches
		join = " JOIN matches m ON m.id=p.id "
	}
	where := filterWhere(f, add)
	var total int
	err := r.db.QueryRow(ctx, prefix+`SELECT count(*) FROM products p LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN catalog_listing listing ON listing.product_id=p.id `+join+" WHERE "+strings.Join(where, " AND "), args...).Scan(&total)
	return total, err
}
func (r *Repository) List(ctx context.Context, limit, offset int) ([]domain.Product, error) {
	return r.Search(ctx, Filter{Limit: limit, Offset: offset})
}

func (r *Repository) BySlug(ctx context.Context, slug string) (domain.Product, error) {
	p, err := scanProduct(r.db.QueryRow(ctx, productSelect+` WHERE p.slug=$1 AND p.state='active'`, slug))
	if err != nil {
		return p, err
	}
	rows, err := r.db.Query(ctx, `SELECT a.code,a.name,CASE WHEN o.id IS NOT NULL THEN o.label WHEN pav.text_value IS NOT NULL THEN pav.text_value WHEN pav.numeric_value IS NOT NULL THEN trim_scale(pav.numeric_value)::text||CASE WHEN a.unit IS NULL THEN '' ELSE ' '||a.unit END WHEN pav.bool_value THEN 'بله' ELSE 'خیر' END FROM product_attribute_values pav JOIN attributes a ON a.id=pav.attribute_id LEFT JOIN attribute_options o ON o.id=pav.option_id WHERE pav.product_id=$1 ORDER BY a.position,a.name`, p.ID)
	if err != nil {
		return p, err
	}
	for rows.Next() {
		var v domain.Specification
		if err = rows.Scan(&v.Code, &v.Name, &v.Value); err != nil {
			rows.Close()
			return p, err
		}
		p.Specifications = append(p.Specifications, v)
	}
	rows.Close()
	rows, err = r.db.Query(ctx, `SELECT m.url,m.alt,m.position,m.kind,m.is_primary,COALESCE(m.variant_id::text,''),COALESCE(m.option_id::text,''),COALESCE(a.name,''),COALESCE(o.label,'') FROM product_media m LEFT JOIN attribute_options o ON o.id=m.option_id LEFT JOIN attributes a ON a.id=o.attribute_id WHERE m.product_id=$1 ORDER BY m.kind,m.is_primary DESC,m.position,m.id`, p.ID)
	if err != nil {
		return p, err
	}
	for rows.Next() {
		var image domain.ProductImage
		if err = rows.Scan(&image.URL, &image.Alt, &image.Position, &image.Kind, &image.Primary, &image.VariantID, &image.OptionID, &image.AttributeName, &image.OptionLabel); err != nil {
			rows.Close()
			return p, err
		}
		p.Images = append(p.Images, image)
	}
	rows.Close()
	rows, err = r.db.Query(ctx, `SELECT c.id::text,c.slug,c.name,COALESCE(parent.slug,'') FROM categories c LEFT JOIN categories parent ON parent.id=c.parent_id WHERE c.id=(SELECT primary_category_id FROM products WHERE id=$1) OR EXISTS(SELECT 1 FROM product_categories pc WHERE pc.product_id=$1 AND pc.category_id=c.id) ORDER BY (c.id=(SELECT primary_category_id FROM products WHERE id=$1)) DESC,c.position,c.name`, p.ID)
	if err != nil {
		return p, err
	}
	for rows.Next() {
		var c domain.ProductCategory
		if err = rows.Scan(&c.ID, &c.Slug, &c.Name, &c.ParentSlug); err != nil {
			rows.Close()
			return p, err
		}
		p.Categories = append(p.Categories, c)
	}
	rows.Close()
	rows, err = r.db.Query(ctx, `SELECT v.id::text,v.sku,v.title,COALESCE(v.sale_step_grams,0),COALESCE(v.weight_grams,0),COALESCE(vp.price_rial,0),vp.compare_at_rial,COALESCE(i.on_hand-i.reserved,0),COALESCE(media.url,''),COALESCE(attrs.values,'{}'::jsonb) FROM product_variants v LEFT JOIN variant_prices vp ON vp.variant_id=v.id LEFT JOIN inventory i ON i.variant_id=v.id LEFT JOIN LATERAL(SELECT url FROM product_media WHERE product_id=v.product_id AND kind='image' AND (variant_id=v.id OR variant_id IS NULL) ORDER BY (variant_id=v.id) DESC,is_primary DESC,position LIMIT 1) media ON true LEFT JOIN LATERAL(SELECT jsonb_object_agg(a.name,o.label) values FROM variant_attribute_values vv JOIN attributes a ON a.id=vv.attribute_id JOIN attribute_options o ON o.id=vv.option_id WHERE vv.variant_id=v.id) attrs ON true WHERE v.product_id=$1 AND v.is_active ORDER BY v.created_at,v.id`, p.ID)
	if err != nil {
		return p, err
	}
	for rows.Next() {
		var v domain.ProductVariant
		var price int64
		var compare *int64
		if err = rows.Scan(&v.ID, &v.SKU, &v.Title, &v.SaleStepGrams, &v.WeightGrams, &price, &compare, &v.AvailableUnits, &v.Image, &v.Attributes); err != nil {
			rows.Close()
			return p, err
		}
		v.Purchasable = price > 0 && v.AvailableUnits > 0
		if v.Purchasable {
			v.StockStatus = "in_stock"
		} else {
			v.StockStatus = "out_of_stock"
		}
		if price > 0 {
			v.Price = &domain.Money{Amount: price, Currency: "IRR"}
		}
		if compare != nil {
			v.RegularPrice = &domain.Money{Amount: *compare, Currency: "IRR"}
		}
		p.Variants = append(p.Variants, v)
	}
	rows.Close()
	var service domain.ProductServiceInfo
	var seo domain.ProductSEO
	var hasSEO bool
	err = r.db.QueryRow(ctx, `SELECT p.service_info,s.id IS NOT NULL,coalesce(s.title,''),coalesce(s.description,''),
 coalesce(s.canonical_url,''),coalesce(s.og_image_url,''),coalesce(s.robots,'')
 FROM products p LEFT JOIN seo_metadata s ON s.product_id=p.id WHERE p.id=$1`, p.ID).Scan(&service, &hasSEO, &seo.Title, &seo.Description, &seo.CanonicalURL, &seo.OGImage, &seo.Robots)
	if err != nil {
		return p, err
	}
	if hasSEO {
		p.SEO = &seo
	}
	if service != (domain.ProductServiceInfo{}) {
		p.ServiceInfo = &service
	}
	return p, nil
}

func (r *Repository) RecordView(ctx context.Context, productID string) error {
	_, err := r.db.Exec(ctx, `
		INSERT INTO product_daily_stats(product_id,day,views)
		VALUES($1,(now() AT TIME ZONE 'Asia/Tehran')::date,1)
		ON CONFLICT(product_id,day) DO UPDATE SET views=product_daily_stats.views+1`, productID)
	return err
}
func (r *Repository) Categories(ctx context.Context) ([]Category, error) {
	rows, err := r.db.Query(ctx, `SELECT c.id::text,c.slug,c.name,COALESCE(c.description,''),COALESCE(NULLIF(c.image_url,''),(array_agg(pm.url ORDER BY pm.is_primary DESC,pm.position,p.published_at DESC NULLS LAST,p.created_at DESC) FILTER(WHERE p.state='active' AND pm.url IS NOT NULL))[1],''),CASE WHEN NULLIF(c.image_url,'') IS NOT NULL THEN 'managed' WHEN count(pm.id) FILTER(WHERE p.state='active')>0 THEN 'product' ELSE '' END,COALESCE(parent.id::text,''),COALESCE(parent.slug,''),count(DISTINCT p.id) FILTER(WHERE p.state='active'),c.is_featured,c.position,COALESCE(seo.title,''),COALESCE(seo.description,''),COALESCE(seo.canonical_url,''),COALESCE(seo.robots,''),COALESCE(seo.og_image_url,'') FROM categories c LEFT JOIN seo_metadata seo ON seo.category_id=c.id LEFT JOIN categories parent ON parent.id=c.parent_id LEFT JOIN products p ON p.primary_category_id=c.id OR EXISTS(SELECT 1 FROM product_categories pc WHERE pc.product_id=p.id AND pc.category_id=c.id) LEFT JOIN product_media pm ON pm.product_id=p.id AND pm.kind='image' WHERE c.is_active GROUP BY c.id,parent.id,parent.slug,seo.id ORDER BY c.parent_id NULLS FIRST,c.position,c.name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Category{}
	for rows.Next() {
		var v Category
		if err = rows.Scan(&v.ID, &v.Slug, &v.Name, &v.Description, &v.Image, &v.ImageSource, &v.ParentID, &v.ParentSlug, &v.Count, &v.HeroFeatured, &v.HeroPosition, &v.SEO.Title, &v.SEO.Description, &v.SEO.CanonicalURL, &v.SEO.Robots, &v.SEO.OGImage); err != nil {
			return nil, err
		}
		items = append(items, v)
	}
	return items, rows.Err()
}
func (r *Repository) CategoryBrands(ctx context.Context, slug string) ([]CategoryBrand, error) {
	rows, err := r.db.Query(ctx, `WITH RECURSIVE tree AS(SELECT id FROM categories WHERE slug=$1 UNION ALL SELECT c.id FROM categories c JOIN tree t ON c.parent_id=t.id) SELECT b.slug,b.name,count(DISTINCT p.id) FROM products p JOIN brands b ON b.id=p.brand_id WHERE p.state='active' AND EXISTS(SELECT 1 FROM tree WHERE tree.id=p.primary_category_id OR EXISTS(SELECT 1 FROM product_categories pc WHERE pc.product_id=p.id AND pc.category_id=tree.id)) GROUP BY b.id ORDER BY count(DISTINCT p.id) DESC,b.name`, slug)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []CategoryBrand{}
	for rows.Next() {
		var v CategoryBrand
		if err = rows.Scan(&v.Slug, &v.Name, &v.Count); err != nil {
			return nil, err
		}
		items = append(items, v)
	}
	return items, rows.Err()
}

type rowScanner interface{ Scan(...any) error }

func scanProduct(row rowScanner) (domain.Product, error) {
	var p domain.Product
	var amount *int64
	err := row.Scan(&p.ID, &p.Slug, &p.Name, &p.Model, &p.Brand, &p.Category, &p.Image, &amount, &p.Available, &p.AvailableUnits, &p.ShortDescription, &p.Description, &p.Type, &p.Kind)
	p.Model = domain.StorefrontModel(p.Name, p.Model)
	if amount != nil {
		p.Price = &domain.Money{Amount: *amount, Currency: "IRR"}
	}
	p.Purchasable = p.Available && p.Price != nil
	p.StockStatus = "out_of_stock"
	p.SaleStatus = "unavailable"
	if p.Purchasable {
		p.StockStatus = "in_stock"
		p.SaleStatus = "purchasable"
	}
	return p, err
}

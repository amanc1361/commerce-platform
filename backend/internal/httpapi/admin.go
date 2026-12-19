package httpapi

import (
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"strings"

	"commerce-platform/backend/internal/catalog"
	"commerce-platform/backend/internal/changehistory"
	"commerce-platform/backend/internal/operations"
	"github.com/go-chi/chi/v5"
)

var slugPattern = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*$`)

func (s *Server) adminBrands(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT id::text,slug,name,COALESCE(description,''),COALESCE(logo_url,''),revision FROM brands ORDER BY name`)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت برندها انجام نشد.")
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var id, slug, name, description, logo string
		var revision int64
		if err = rows.Scan(&id, &slug, &name, &description, &logo, &revision); err != nil {
			problem(w, 500, "internal_error", "دریافت برندها انجام نشد.")
			return
		}
		items = append(items, map[string]any{"revision": revision, "id": id, "slug": slug, "name": name, "description": description, "logo_url": logo})
	}
	write(w, 200, map[string]any{"data": items})
}

func (s *Server) adminCreateBrand(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Slug        string `json:"slug"`
		Name        string `json:"name"`
		Description string `json:"description"`
		LogoURL     string `json:"logo_url"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	body.Slug = strings.ToLower(strings.TrimSpace(body.Slug))
	body.Name = strings.TrimSpace(body.Name)
	if !slugPattern.MatchString(body.Slug) || body.Name == "" {
		problem(w, 422, "invalid_brand", "نام و slug برند معتبر نیست.")
		return
	}
	var id string
	err := s.db.QueryRow(r.Context(), `INSERT INTO brands(slug,name,description,logo_url)VALUES($1,$2,NULLIF($3,''),NULLIF($4,''))RETURNING id::text`, body.Slug, body.Name, strings.TrimSpace(body.Description), strings.TrimSpace(body.LogoURL)).Scan(&id)
	if err != nil {
		problem(w, 409, "conflict", "برندی با این slug وجود دارد.")
		return
	}
	write(w, 201, map[string]any{"data": map[string]string{"id": id, "slug": body.Slug, "name": body.Name}})
}

func (s *Server) adminUpdateBrand(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Revision    *int64 `json:"revision"`
		Name        string `json:"name"`
		Description string `json:"description"`
		LogoURL     string `json:"logo_url"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if !requireEditRevision(w, body.Revision) {
		return
	}
	body.Name = strings.TrimSpace(body.Name)
	if body.Name == "" {
		problem(w, 422, "invalid_brand", "نام برند معتبر نیست.")
		return
	}
	tag, err := s.db.Exec(r.Context(), `UPDATE brands SET name=$2,description=NULLIF($3,''),logo_url=NULLIF($4,'') WHERE id=$1 AND revision=$5`, chi.URLParam(r, "id"), body.Name, strings.TrimSpace(body.Description), strings.TrimSpace(body.LogoURL), body.Revision)
	if err != nil {
		problem(w, 409, "conflict", "ذخیرهٔ برند انجام نشد.")
		return
	}
	if tag.RowsAffected() != 1 {
		editConflict(w)
		return
	}
	write(w, 200, map[string]bool{"ok": true})
}

func (s *Server) adminCreateCategory(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Slug        string  `json:"slug"`
		Name        string  `json:"name"`
		Description string  `json:"description"`
		ImageURL    string  `json:"image_url"`
		ParentID    *string `json:"parent_id"`
		Position    int     `json:"position"`
		IsFeatured  bool    `json:"is_featured"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	body.Slug = strings.ToLower(strings.TrimSpace(body.Slug))
	body.Name = strings.TrimSpace(body.Name)
	if !slugPattern.MatchString(body.Slug) || body.Name == "" {
		problem(w, 422, "invalid_category", "نام و slug دسته‌بندی معتبر نیست.")
		return
	}
	var parent any
	if body.ParentID != nil && strings.TrimSpace(*body.ParentID) != "" {
		parent = strings.TrimSpace(*body.ParentID)
	}
	var id string
	err := s.db.QueryRow(r.Context(), `INSERT INTO categories(parent_id,slug,name,description,image_url,position,is_featured)VALUES($1,$2,$3,NULLIF($4,''),NULLIF($5,''),$6,$7)RETURNING id::text`, parent, body.Slug, body.Name, strings.TrimSpace(body.Description), strings.TrimSpace(body.ImageURL), body.Position, body.IsFeatured).Scan(&id)
	if err != nil {
		problem(w, 409, "conflict", "دسته‌بندی ایجاد نشد؛ slug یا والد را بررسی کنید.")
		return
	}
	write(w, 201, map[string]any{"data": map[string]string{"id": id, "slug": body.Slug, "name": body.Name}})
}

func (s *Server) adminCreateProduct(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Kind             string                          `json:"kind"`
		Variants         []catalog.MatrixRow             `json:"variants"`
		Attributes       []catalog.ProductAttributeValue `json:"attributes"`
		Slug             string                          `json:"slug"`
		Name             string                          `json:"name"`
		Model            string                          `json:"model"`
		BrandID          *string                         `json:"brand_id"`
		CategoryID       *string                         `json:"category_id"`
		ShortDescription string                          `json:"short_description"`
		Description      string                          `json:"description"`
		State            string                          `json:"state"`
		SKU              string                          `json:"sku"`
		VariantTitle     string                          `json:"variant_title"`
		PriceRial        int64                           `json:"price_rial"`
		CompareAtRial    *int64                          `json:"compare_at_rial"`
		OnHand           int                             `json:"on_hand"`
		WeightGrams      *int                            `json:"weight_grams"`
		ImageURL         string                          `json:"image_url"`
		ImageAlt         string                          `json:"image_alt"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if body.Kind == "" {
		body.Kind = "physical"
	}
	if !contains([]string{"physical", "digital", "service"}, body.Kind) {
		problem(w, 422, "invalid_kind", "نوع محصول معتبر نیست.")
		return
	}
	body.Slug = strings.ToLower(strings.TrimSpace(body.Slug))
	body.Name = strings.TrimSpace(body.Name)
	body.SKU = strings.TrimSpace(body.SKU)
	if body.State == "" {
		body.State = "draft"
	}
	if body.State == "active" {
		problem(w, 422, "publish_requires_draft", "محصول جدید باید ابتدا به‌صورت پیش‌نویس ثبت و پس از تکمیل تصاویر منتشر شود.")
		return
	}
	if !slugPattern.MatchString(body.Slug) || body.Name == "" || (body.Variants == nil && body.SKU == "") || body.PriceRial < 0 || body.OnHand < 0 || body.State != "draft" || (body.WeightGrams != nil && *body.WeightGrams < 0) {
		problem(w, 422, "invalid_product", "اطلاعات محصول معتبر نیست.")
		return
	}
	if body.Variants != nil && (len(body.Variants) == 0 || len(body.Variants) > 200) {
		problem(w, 422, "invalid_matrix", "بین یک تا ۲۰۰ مدل انتخاب کنید.")
		return
	}
	if body.CompareAtRial != nil && *body.CompareAtRial < body.PriceRial {
		problem(w, 422, "invalid_price", "قیمت مقایسه‌ای نمی‌تواند کمتر از قیمت فروش باشد.")
		return
	}
	key := r.Header.Get("Idempotency-Key")
	if key != "" && !productRequestKey.MatchString(key) {
		problem(w, 422, "invalid_request_key", "شناسهٔ درخواست ثبت محصول معتبر نیست.")
		return
	}
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		problem(w, 500, "internal_error", "ایجاد محصول انجام نشد.")
		return
	}
	defer tx.Rollback(r.Context())
	claims, _ := s.currentUser(r)
	if key != "" && !reserveProductRequest(w, r, tx, claims.UserID, key, body) {
		return
	}
	if err := changehistory.SetActor(r.Context(), tx); err != nil {
		problem(w, 500, "internal_error", "ایجاد محصول انجام نشد.")
		return
	}
	var brand, category any
	if body.BrandID != nil && strings.TrimSpace(*body.BrandID) != "" {
		brand = strings.TrimSpace(*body.BrandID)
	}
	if body.CategoryID != nil && strings.TrimSpace(*body.CategoryID) != "" {
		category = strings.TrimSpace(*body.CategoryID)
	}
	var productID string
	err = tx.QueryRow(r.Context(), `INSERT INTO products(slug,name,model,brand_id,primary_category_id,short_description,description,state,published_at,kind)VALUES($1,$2,NULLIF($3,''),$4,$5,NULLIF($6,''),NULLIF($7,''),$8::product_state,CASE WHEN $8::text='active' THEN now() END,$9)RETURNING id::text`, body.Slug, body.Name, strings.TrimSpace(body.Model), brand, category, strings.TrimSpace(body.ShortDescription), strings.TrimSpace(body.Description), body.State, body.Kind).Scan(&productID)
	if err == nil && category != nil {
		_, err = tx.Exec(r.Context(), `INSERT INTO product_categories(product_id,category_id)VALUES($1,$2)ON CONFLICT DO NOTHING`, productID, category)
	}
	if err == nil && len(body.Attributes) > 0 {
		if category == nil || catalog.InsertCategoryValues(r.Context(), tx, productID, strings.TrimSpace(*body.CategoryID), body.Attributes) != nil {
			problem(w, 422, "invalid_attributes", "ویژگی‌های محصول با دسته انتخاب‌شده سازگار نیستند. اطلاعات را بررسی کنید.")
			return
		}
	}
	var variantID string
	if err == nil {
		title := strings.TrimSpace(body.VariantTitle)
		if title == "" {
			title = "پیش‌فرض"
		}
		var failedRow int
		variantID, failedRow, err = catalog.InsertInitialVariants(r.Context(), tx, productID, body.Variants, catalog.VariantInput{
			SKU: body.SKU, Title: title, WeightGrams: body.WeightGrams, PriceRial: body.PriceRial, CompareAtRial: body.CompareAtRial, OnHand: body.OnHand, IsActive: true,
		})
		if err != nil && failedRow > 0 {
			slog.Warn("product variants creation failed", "error", err)
			problem(w, 409, "invalid_variants", fmt.Sprintf("محصول ثبت نشد. کد کالا و ترکیب گزینه‌های مدل «%s» در ردیف %d را بررسی کنید.", body.Variants[failedRow-1].Title, failedRow))
			return
		}
	}
	if err == nil && strings.TrimSpace(body.ImageURL) != "" {
		alt := strings.TrimSpace(body.ImageAlt)
		if alt == "" {
			alt = body.Name
		}
		_, err = tx.Exec(r.Context(), `INSERT INTO product_media(product_id,kind,url,alt,is_primary)VALUES($1,'image',$2,$3,true)`, productID, strings.TrimSpace(body.ImageURL), alt)
	}
	if err != nil {
		slog.Warn("admin product creation failed", "error", err)
		problem(w, 409, "conflict", "محصول ایجاد نشد؛ slug، SKU و شناسه‌های وابسته را بررسی کنید.")
		return
	}
	if key != "" {
		tag, err := tx.Exec(r.Context(), `UPDATE product_creation_requests SET product_id=$3, variant_id=$4 WHERE actor_id=$1 AND request_key=$2`, claims.UserID, key, productID, variantID)
		if err != nil || tag.RowsAffected() != 1 {
			problem(w, 500, "creation_request_failed", "ثبت شناسهٔ محصول انجام نشد.")
			return
		}
	}
	_, _ = tx.Exec(r.Context(), `INSERT INTO audit_logs(actor_id,action,entity_type,entity_id)VALUES($1,'product.create','product',$2)`, claims.UserID, productID)
	if err = tx.Commit(r.Context()); err != nil {
		problem(w, 500, "internal_error", "ایجاد محصول انجام نشد.")
		return
	}
	write(w, 201, map[string]any{"data": map[string]string{"id": productID, "variant_id": variantID, "slug": body.Slug}})
}

func (s *Server) adminProducts(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `WITH query AS (
		SELECT lower(translate($3, 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')) AS term
	), matches AS (
		SELECT p.id AS product_id, v.id AS variant_id,
			CASE WHEN q.term <> '' AND regexp_replace(q.term, '[[:space:]‌-]', '', 'g') <> ''
				AND EXISTS (SELECT 1 FROM unnest(fields.identifiers) AS identifier
					WHERE regexp_replace(identifier, '[[:space:]‌-]', '', 'g') = regexp_replace(q.term, '[[:space:]‌-]', '', 'g'))
				THEN 0 ELSE 1 END AS rank,
			p.updated_at, v.created_at
		FROM products p
		LEFT JOIN product_variants v ON v.product_id=p.id
		LEFT JOIN brands b ON b.id=p.brand_id
		CROSS JOIN query q
		CROSS JOIN LATERAL (
			SELECT ARRAY(SELECT lower(translate(value, 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789'))
				FROM unnest(ARRAY[v.sku,v.barcode,p.model]) AS value) AS identifiers
		) fields
		WHERE ($4 = '' OR p.state::text=$4)
			AND ($5::boolean OR ($7::boolean AND p.state::text='draft') OR v.id IS NOT NULL)
			AND ($6 = '' OR p.id::text = ANY(string_to_array($6, ',')))
			AND ($8 = '' OR p.primary_category_id::text=$8 OR EXISTS (
				SELECT 1 FROM product_categories pc WHERE pc.product_id=p.id AND pc.category_id::text=$8
			))
			AND (q.term = ''
				OR lower(translate(p.name, 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')) LIKE '%'||q.term||'%'
				OR lower(translate(COALESCE(b.name,''), 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')) LIKE '%'||q.term||'%'
				OR lower(translate(COALESCE(v.title,''), 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')) LIKE '%'||q.term||'%'
				OR EXISTS (
				SELECT 1 FROM unnest(fields.identifiers) AS identifier
				WHERE identifier LIKE '%'||q.term||'%' OR (
					regexp_replace(q.term, '[[:space:]‌-]', '', 'g') <> '' AND
					regexp_replace(identifier, '[[:space:]‌-]', '', 'g') LIKE '%'||regexp_replace(q.term, '[[:space:]‌-]', '', 'g')||'%'
				)
			))
	), candidates AS (
		SELECT *, row_number() OVER (PARTITION BY product_id ORDER BY rank,created_at,variant_id) AS product_row
		FROM matches
	), page AS (
		SELECT * FROM candidates WHERE NOT $5::boolean OR product_row=1
		ORDER BY rank,updated_at DESC,created_at,variant_id,product_id LIMIT $1 OFFSET $2
	)
	SELECT COALESCE(v.id::text,''),p.id::text,p.name,COALESCE(v.sku,''),p.state,COALESCE(v.is_active,false),
		vp.price_rial,COALESCE(i.on_hand,0),COALESCE(i.reserved,0),COALESCE(media.url,''),p.updated_at,COALESCE(v.title,''),v.sale_step_grams IS NOT NULL,COALESCE(v.tracking_mode,'none'),p.kind,coalesce(p.kind='physical' OR (p.kind='service' AND p.fulfillment_config->>'mode'='onsite'),false)
	FROM page
	JOIN products p ON p.id=page.product_id
	LEFT JOIN product_variants v ON v.id=page.variant_id
	LEFT JOIN variant_prices vp ON vp.variant_id=v.id
	LEFT JOIN inventory i ON i.variant_id=v.id
	LEFT JOIN LATERAL (
		SELECT pm.url FROM product_media pm
		WHERE pm.product_id=p.id AND pm.kind='image' AND (pm.variant_id=v.id OR pm.variant_id IS NULL)
		ORDER BY (pm.variant_id=v.id) DESC,pm.is_primary DESC,pm.position,pm.id LIMIT 1
	) media ON true
	ORDER BY page.rank,page.updated_at DESC,page.created_at,page.variant_id,page.product_id`, intParam(r, "limit", 50, 1, 100), intParam(r, "offset", 0, 0, 100000000), strings.TrimSpace(r.URL.Query().Get("q")), r.URL.Query().Get("state"), r.URL.Query().Get("group") == "product", r.URL.Query().Get("ids"), r.URL.Query().Get("include_drafts") == "true", strings.TrimSpace(r.URL.Query().Get("category_id")))
	if err != nil {
		problem(w, 500, "internal_error", "دریافت محصولات انجام نشد.")
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var weighted, requiresAddress bool
		var id, productID, name, sku, state, image, title, tracking, kind string
		var price *int64
		var active bool
		var onHand, reserved int
		var updated any
		if err = rows.Scan(&id, &productID, &name, &sku, &state, &active, &price, &onHand, &reserved, &image, &updated, &title, &weighted, &tracking, &kind, &requiresAddress); err != nil {
			problem(w, 500, "internal_error", "دریافت محصولات انجام نشد.")
			return
		}
		items = append(items, map[string]any{"id": id, "product_id": productID, "name": name, "sku": sku, "title": title, "state": state, "is_active": active, "price_rial": price, "on_hand": onHand, "reserved": reserved, "weighted": weighted, "kind": kind, "requires_address": requiresAddress, "tracking_mode": tracking, "image_url": image, "updated_at": updated})
	}
	write(w, 200, map[string]any{"data": items})
}

func (s *Server) adminCategories(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT c.id::text,c.slug,c.name,COALESCE(c.description,''),COALESCE(c.image_url,''),c.is_featured,c.position,COALESCE(c.parent_id::text,''),count(DISTINCT p.id),c.revision FROM categories c LEFT JOIN products p ON p.primary_category_id=c.id OR EXISTS(SELECT 1 FROM product_categories pc WHERE pc.product_id=p.id AND pc.category_id=c.id) GROUP BY c.id ORDER BY c.position,c.name`)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت دسته‌بندی‌ها انجام نشد.")
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var id, slug, name, description, image, parent string
		var featured bool
		var revision int64
		var position, count int
		if err = rows.Scan(&id, &slug, &name, &description, &image, &featured, &position, &parent, &count, &revision); err != nil {
			problem(w, 500, "internal_error", "دریافت دسته‌بندی‌ها انجام نشد.")
			return
		}
		items = append(items, map[string]any{"revision": revision, "id": id, "slug": slug, "name": name, "description": description, "image_url": image, "is_featured": featured, "position": position, "parent_id": parent, "product_count": count})
	}
	write(w, 200, map[string]any{"data": items})
}

func (s *Server) adminUpdateCategory(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Revision    *int64  `json:"revision"`
		Name        string  `json:"name"`
		Description string  `json:"description"`
		ImageURL    string  `json:"image_url"`
		IsFeatured  bool    `json:"is_featured"`
		Position    int     `json:"position"`
		ParentID    *string `json:"parent_id"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if !requireEditRevision(w, body.Revision) {
		return
	}
	id := chi.URLParam(r, "id")
	name := strings.TrimSpace(body.Name)
	if name == "" {
		problem(w, 422, "invalid_name", "نام دسته‌بندی معتبر نیست.")
		return
	}
	var parent any
	if body.ParentID != nil && strings.TrimSpace(*body.ParentID) != "" {
		parent = strings.TrimSpace(*body.ParentID)
		if parent == id {
			problem(w, 422, "invalid_parent", "دسته‌بندی نمی‌تواند والد خودش باشد.")
			return
		}
		var createsCycle bool
		err := s.db.QueryRow(r.Context(), `
			WITH RECURSIVE descendants AS (
				SELECT id FROM categories WHERE parent_id=$1
				UNION
				SELECT c.id FROM categories c JOIN descendants d ON c.parent_id=d.id
			)
			SELECT EXISTS(SELECT 1 FROM descendants WHERE id=$2)
		`, id, parent).Scan(&createsCycle)
		if err != nil {
			problem(w, 500, "internal_error", "بررسی ساختار دسته‌بندی انجام نشد.")
			return
		}
		if createsCycle {
			problem(w, 422, "invalid_parent", "یکی از زیردسته‌ها نمی‌تواند به‌عنوان والد این دسته انتخاب شود.")
			return
		}
	}
	tag, err := s.db.Exec(r.Context(), `UPDATE categories SET name=$2,description=NULLIF($3,''),image_url=NULLIF($4,''),is_featured=$5,position=$6,parent_id=$7 WHERE id=$1 AND revision=$8`, id, name, strings.TrimSpace(body.Description), strings.TrimSpace(body.ImageURL), body.IsFeatured, body.Position, parent, body.Revision)
	if err != nil || tag.RowsAffected() != 1 {
		editConflict(w)
		return
	}
	write(w, 200, map[string]bool{"ok": true})
}

func (s *Server) adminDeleteCategory(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var children, products int
	err := s.db.QueryRow(r.Context(), `SELECT (SELECT count(*) FROM categories WHERE parent_id=$1),(SELECT count(DISTINCT product_id) FROM (SELECT id product_id FROM products WHERE primary_category_id=$1 UNION SELECT product_id FROM product_categories WHERE category_id=$1) linked)`, id).Scan(&children, &products)
	if err != nil {
		problem(w, 404, "not_found", "دسته‌بندی پیدا نشد.")
		return
	}
	if children > 0 || products > 0 {
		problem(w, 409, "category_in_use", "این دسته دارای محصول یا زیردسته است؛ ابتدا وابستگی‌های آن را منتقل کنید.")
		return
	}
	tag, err := s.db.Exec(r.Context(), `DELETE FROM categories WHERE id=$1`, id)
	if err != nil || tag.RowsAffected() != 1 {
		problem(w, 409, "category_delete_failed", "حذف دسته‌بندی انجام نشد.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) adminOrders(w http.ResponseWriter, r *http.Request) {
	filter := operations.OrderFilter{Query: r.URL.Query().Get("q"), Status: r.URL.Query().Get("status"), PaymentStatus: r.URL.Query().Get("payment_status"), Limit: intParam(r, "limit", 25, 1, 100), Offset: intParam(r, "offset", 0, 0, 100000)}
	page, err := s.operations.Orders(r.Context(), filter)
	if handleOperationsError(w, err) {
		return
	}
	write(w, http.StatusOK, map[string]any{"data": page})
}
func (s *Server) adminCustomers(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT u.id::text,COALESCE(u.phone,''),COALESCE(u.first_name,''),COALESCE(u.last_name,''),COALESCE(string_agg(DISTINCT r.code,','),'customer'),u.is_active,count(DISTINCT o.id),u.created_at FROM users u LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id LEFT JOIN orders o ON o.user_id=u.id WHERE $2 = '' OR strpos(lower(concat_ws(' ',u.first_name,u.last_name,u.phone)),lower($2))>0 GROUP BY u.id HAVING (NOT $4 OR count(DISTINCT o.id) FILTER (WHERE o.status IN ('paid','processing','shipped','delivered','partially_refunded','refunded'))>0) ORDER BY u.created_at DESC,u.id LIMIT $1 OFFSET $3`, intParam(r, "limit", 50, 1, 100), strings.TrimSpace(r.URL.Query().Get("q")), intParam(r, "offset", 0, 0, 100000000), r.URL.Query().Get("buyers") == "true")
	if err != nil {
		problem(w, 500, "internal_error", "دریافت مشتریان انجام نشد.")
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var id, phone, first, last, roles string
		var active bool
		var orders int64
		var created any
		if err = rows.Scan(&id, &phone, &first, &last, &roles, &active, &orders, &created); err != nil {
			problem(w, 500, "internal_error", "دریافت مشتریان انجام نشد.")
			return
		}
		items = append(items, map[string]any{"id": id, "phone": phone, "first_name": first, "last_name": last, "roles": roles, "active": active, "orders": orders, "created_at": created})
	}
	write(w, 200, map[string]any{"data": items})
}

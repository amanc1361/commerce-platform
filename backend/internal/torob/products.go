package torob

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/url"
	"regexp"
	"strings"
	"time"

	"commerce-platform/backend/internal/domain"
)

const pageSize = 100

var uuidCursorPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type ProductRequest struct {
	PageURLs   []string `json:"page_urls,omitempty"`
	PageUnique []string `json:"page_uniques,omitempty"`
	Page       *int     `json:"page,omitempty"`
	Sort       string   `json:"sort,omitempty"`
	Cursor     *string  `json:"cursor,omitempty"`
}

type Product struct {
	PageUnique   string         `json:"page_unique"`
	PageURL      string         `json:"page_url"`
	ProductGroup string         `json:"product_group_id,omitempty"`
	Title        string         `json:"title"`
	Subtitle     string         `json:"subtitle,omitempty"`
	CurrentPrice int64          `json:"current_price"`
	OldPrice     *int64         `json:"old_price,omitempty"`
	Availability bool           `json:"availability"`
	CategoryName string         `json:"category_name,omitempty"`
	ImageLinks   []string       `json:"image_links"`
	Spec         map[string]any `json:"spec"`
	Guarantee    string         `json:"guarantee,omitempty"`
	ShortDesc    string         `json:"short_desc,omitempty"`
	DateAdded    time.Time      `json:"date_added"`
	DateUpdated  time.Time      `json:"date_updated"`
}

type ProductResponse struct {
	APIVersion  string    `json:"api_version"`
	CurrentPage *int      `json:"current_page,omitempty"`
	Total       *int      `json:"total"`
	MaxPages    *int      `json:"max_pages"`
	NextCursor  *string   `json:"next_cursor"`
	Products    []Product `json:"products"`
}

func (request ProductRequest) Validate() error {
	modes := 0
	if request.PageURLs != nil {
		modes++
	}
	if request.PageUnique != nil {
		modes++
	}
	if request.Page != nil {
		modes++
	}
	if request.Cursor != nil || (request.Sort == "product_id_desc" && modes == 0) {
		modes++
	}
	if modes != 1 {
		return errors.New("exactly one product lookup mode is required")
	}
	if request.PageURLs != nil && len(request.PageURLs) == 0 {
		return errors.New("page_urls must not be empty")
	}
	if request.PageURLs != nil && request.Sort != "" {
		return errors.New("sort is not allowed with page_urls")
	}
	if request.PageUnique != nil && len(request.PageUnique) == 0 {
		return errors.New("page_uniques must not be empty")
	}
	if request.PageUnique != nil && request.Sort != "" {
		return errors.New("sort is not allowed with page_uniques")
	}
	if request.Page != nil {
		if *request.Page < 1 {
			return errors.New("page must be greater than zero")
		}
		if request.Sort != "date_added_desc" && request.Sort != "date_updated_desc" {
			return errors.New("invalid sort parameter")
		}
	}
	if request.Cursor != nil && request.Sort != "product_id_desc" {
		return errors.New("cursor requires product_id_desc sort")
	}
	if request.Cursor != nil && strings.TrimSpace(*request.Cursor) != "" && !uuidCursorPattern.MatchString(strings.TrimSpace(*request.Cursor)) {
		return errors.New("invalid cursor")
	}
	if request.Page == nil && request.PageURLs == nil && request.PageUnique == nil && request.Sort != "product_id_desc" {
		return errors.New("sort parameter is not provided")
	}
	return nil
}

type productRow struct {
	variantID, productID, slug, title, subtitle, brand, model, category, shortDesc, guarantee string
	priceRial, compareAtRial                                                                  int64
	compareAtValid, available                                                                 bool
	images                                                                                    []string
	spec                                                                                      map[string]any
	addedAt, updatedAt                                                                        time.Time
}

func (s *Service) Products(ctx context.Context, request ProductRequest) (ProductResponse, error) {
	settings, err := s.Settings(ctx)
	if err != nil {
		return ProductResponse{}, err
	}
	if !settings.Enabled || !settings.ProductAPIEnabled || settings.StoreURL == "" {
		return ProductResponse{}, ErrDisabled
	}
	if err := request.Validate(); err != nil {
		return ProductResponse{}, err
	}

	where := []string{"p.state='active'", "v.is_active"}
	args := []any{}
	add := func(value any) string {
		args = append(args, value)
		return "$" + strconvI(len(args))
	}
	currentPage := 1
	order := "v.created_at DESC,v.id DESC"
	limit := 0
	offset := 0
	cursorMode := request.Sort == "product_id_desc" && request.Page == nil && request.PageURLs == nil && request.PageUnique == nil
	if request.PageURLs != nil {
		variantIDs := make([]string, 0, len(request.PageURLs))
		for _, raw := range request.PageURLs {
			parsed, parseErr := urlParse(raw)
			if parseErr == nil {
				if value := parsed.Query().Get("variant"); value != "" {
					variantIDs = append(variantIDs, value)
				}
			}
		}
		if len(variantIDs) == 0 {
			return emptyProductResponse(), nil
		}
		where = append(where, "v.id::text=ANY("+add(variantIDs)+")")
	} else if request.PageUnique != nil {
		where = append(where, "v.id::text=ANY("+add(request.PageUnique)+")")
	} else if cursorMode {
		order = "v.id DESC"
		limit = pageSize + 1
		if request.Cursor != nil && strings.TrimSpace(*request.Cursor) != "" {
			where = append(where, "v.id < "+add(strings.TrimSpace(*request.Cursor))+"::uuid")
		}
	} else {
		currentPage = *request.Page
		limit = pageSize
		offset = (currentPage - 1) * pageSize
		if request.Sort == "date_updated_desc" {
			order = "GREATEST(p.updated_at,COALESCE(vp.updated_at,p.updated_at),COALESCE(i.updated_at,p.updated_at)) DESC,v.id DESC"
		}
	}

	base := ` FROM products p JOIN product_variants v ON v.product_id=p.id
		LEFT JOIN variant_prices vp ON vp.variant_id=v.id
		LEFT JOIN inventory i ON i.variant_id=v.id
		LEFT JOIN brands b ON b.id=p.brand_id
		LEFT JOIN categories c ON c.id=p.primary_category_id
		LEFT JOIN LATERAL (
			SELECT COALESCE(array_agg(pm.url ORDER BY (pm.variant_id=v.id) DESC,pm.is_primary DESC,pm.position,pm.id),'{}'::text[]) images
			FROM product_media pm WHERE pm.product_id=p.id AND pm.kind='image' AND (pm.variant_id IS NULL OR pm.variant_id=v.id)
		) media ON true
		LEFT JOIN LATERAL (
			SELECT COALESCE(jsonb_object_agg(spec_values.name,spec_values.value),'{}'::jsonb) spec FROM (
				SELECT a.name,COALESCE(ao.label,pav.text_value,trim_scale(pav.numeric_value)::text,CASE WHEN pav.bool_value THEN 'بله' ELSE 'خیر' END) value
				FROM product_attribute_values pav JOIN attributes a ON a.id=pav.attribute_id LEFT JOIN attribute_options ao ON ao.id=pav.option_id WHERE pav.product_id=p.id
				UNION ALL
				SELECT a.name,ao.label FROM variant_attribute_values vav JOIN attributes a ON a.id=vav.attribute_id JOIN attribute_options ao ON ao.id=vav.option_id WHERE vav.variant_id=v.id
			) spec_values
		) attrs ON true WHERE ` + strings.Join(where, " AND ")

	var total *int
	var maxPages *int
	if !cursorMode {
		count := 0
		if err := s.DB.QueryRow(ctx, `SELECT count(*)`+base, args...).Scan(&count); err != nil {
			return ProductResponse{}, err
		}
		total = &count
		pages := int(math.Ceil(float64(count) / pageSize))
		if pages < 1 {
			pages = 1
		}
		maxPages = &pages
	}

	query := `SELECT v.id::text,p.id::text,p.slug,p.name,CASE WHEN v.title='پیش‌فرض' THEN '' ELSE v.title END,COALESCE(b.name,''),COALESCE(p.model,''),
		COALESCE(c.name,''),COALESCE(p.short_description,''),concat_ws(' - ',NULLIF(p.service_info->>'warranty_provider',''),CASE WHEN p.service_info ? 'warranty_months' THEN p.service_info->>'warranty_months'||' ماه' END),
		COALESCE(vp.price_rial,0),COALESCE(vp.compare_at_rial,0),vp.compare_at_rial IS NOT NULL,
		(COALESCE(vp.price_rial,0)>0 AND COALESCE(i.on_hand-i.reserved,0)>0),media.images,attrs.spec,
		v.created_at,GREATEST(p.updated_at,COALESCE(vp.updated_at,p.updated_at),COALESCE(i.updated_at,p.updated_at))` + base + ` ORDER BY ` + order
	if limit > 0 {
		query += ` LIMIT ` + add(limit)
	}
	if offset > 0 {
		query += ` OFFSET ` + add(offset)
	}
	rows, err := s.DB.Query(ctx, query, args...)
	if err != nil {
		return ProductResponse{}, err
	}
	defer rows.Close()
	items := make([]productRow, 0, pageSize+1)
	for rows.Next() {
		var row productRow
		if err := rows.Scan(&row.variantID, &row.productID, &row.slug, &row.title, &row.subtitle, &row.brand, &row.model, &row.category, &row.shortDesc, &row.guarantee, &row.priceRial, &row.compareAtRial, &row.compareAtValid, &row.available, &row.images, &row.spec, &row.addedAt, &row.updatedAt); err != nil {
			return ProductResponse{}, err
		}
		items = append(items, row)
	}
	if err := rows.Err(); err != nil {
		return ProductResponse{}, err
	}

	var nextCursor *string
	if cursorMode && len(items) > pageSize {
		items = items[:pageSize]
		value := items[len(items)-1].variantID
		nextCursor = &value
	}
	products := make([]Product, 0, len(items))
	for _, row := range items {
		images := make([]string, 0, len(row.images))
		for _, image := range row.images {
			images = append(images, truncate(absoluteURL(settings.StoreURL, image), 1000))
		}
		price := toman(row.priceRial)
		if !row.available {
			price = 0
		}
		var oldPrice *int64
		if row.compareAtValid && row.compareAtRial > row.priceRial {
			value := toman(row.compareAtRial)
			oldPrice = &value
		}
		model := domain.StorefrontModel(row.title, row.model)
		if row.brand != "" {
			row.spec["برند"] = row.brand
		}
		if model != "" {
			row.spec["مدل"] = model
			if row.subtitle == "" {
				row.subtitle = model
			}
		}
		products = append(products, Product{PageUnique: row.variantID, PageURL: truncate(settings.ProductURL(row.slug, row.variantID), 1500), ProductGroup: row.productID, Title: truncate(row.title, 500), Subtitle: truncate(row.subtitle, 500), CurrentPrice: price, OldPrice: oldPrice, Availability: row.available, CategoryName: truncate(row.category, 200), ImageLinks: images, Spec: row.spec, Guarantee: truncate(row.guarantee, 200), ShortDesc: truncate(row.shortDesc, 500), DateAdded: row.addedAt, DateUpdated: row.updatedAt})
	}
	response := ProductResponse{APIVersion: "torob_api_v3", Total: total, MaxPages: maxPages, NextCursor: nextCursor, Products: products}
	if !cursorMode {
		response.CurrentPage = &currentPage
	}
	return response, nil
}

func emptyProductResponse() ProductResponse {
	page, total, pages := 1, 0, 1
	return ProductResponse{APIVersion: "torob_api_v3", CurrentPage: &page, Total: &total, MaxPages: &pages, Products: []Product{}}
}

func strconvI(value int) string { return fmt.Sprintf("%d", value) }

func urlParse(value string) (*url.URL, error) { return url.Parse(value) }

var ErrDisabled = errors.New("torob integration is disabled")

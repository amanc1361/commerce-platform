package httpapi

import (
	"commerce-platform/backend/internal/domain"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"commerce-platform/backend/internal/catalog"
	"commerce-platform/backend/internal/changehistory"
	"commerce-platform/backend/internal/stocktrace"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const structuredDescriptionPrefix = "dysonkala:blocks:v1\n"

func descriptionHasContent(value string) bool {
	value = strings.TrimSpace(value)
	if !strings.HasPrefix(value, structuredDescriptionPrefix) {
		return value != ""
	}
	var blocks []struct {
		Text  string   `json:"text"`
		Items []string `json:"items"`
		Spans []struct {
			Text string `json:"text"`
		} `json:"spans"`
	}
	if json.Unmarshal([]byte(strings.TrimPrefix(value, structuredDescriptionPrefix)), &blocks) != nil {
		return false
	}
	for _, block := range blocks {
		if strings.TrimSpace(block.Text) != "" {
			return true
		}
		for _, item := range block.Items {
			if strings.TrimSpace(item) != "" {
				return true
			}
		}
		for _, span := range block.Spans {
			if strings.TrimSpace(span.Text) != "" {
				return true
			}
		}
	}
	return false
}

func (s *Server) adminProduct(w http.ResponseWriter, r *http.Request) {
	item, err := s.catalogAdmin.Product(r.Context(), chi.URLParam(r, "id"))
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, http.StatusNotFound, "not_found", "محصول پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "دریافت اطلاعات محصول انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": item})
}

func (s *Server) adminUpdateProductDetails(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Revision          *int64   `json:"revision"`
		Slug              string   `json:"slug"`
		Name              string   `json:"name"`
		Model             string   `json:"model"`
		BrandID           *string  `json:"brand_id"`
		PrimaryCategoryID *string  `json:"primary_category_id"`
		ShortDescription  string   `json:"short_description"`
		Description       string   `json:"description"`
		State             string   `json:"state"`
		CategoryIDs       []string `json:"category_ids"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if !requireEditRevision(w, body.Revision) {
		return
	}
	body.Slug = strings.ToLower(strings.TrimSpace(body.Slug))
	body.Name = strings.TrimSpace(body.Name)
	if !slugPattern.MatchString(body.Slug) || body.Name == "" || !validProductState(body.State) {
		problem(w, http.StatusUnprocessableEntity, "invalid_product", "نام، نشانی یا وضعیت محصول معتبر نیست.")
		return
	}
	body.BrandID = cleanOptionalID(body.BrandID)
	body.PrimaryCategoryID = cleanOptionalID(body.PrimaryCategoryID)
	if body.State == "active" {
		missing := make([]string, 0, 5)
		if body.PrimaryCategoryID == nil {
			missing = append(missing, "دسته اصلی")
		}
		if strings.TrimSpace(body.ShortDescription) == "" {
			missing = append(missing, "معرفی کوتاه")
		}
		if !descriptionHasContent(body.Description) {
			missing = append(missing, "توضیحات محصول")
		}
		var hasPrimaryImage, hasValidPrice bool
		err := s.db.QueryRow(r.Context(), `
			SELECT
				EXISTS(SELECT 1 FROM product_media WHERE product_id=$1 AND kind='image' AND is_primary),
				EXISTS(SELECT 1 FROM product_variants v JOIN variant_prices vp ON vp.variant_id=v.id WHERE v.product_id=$1 AND v.is_active AND vp.price_rial>0)
		`, chi.URLParam(r, "id")).Scan(&hasPrimaryImage, &hasValidPrice)
		if err != nil {
			problem(w, http.StatusInternalServerError, "internal_error", "بررسی آمادگی انتشار محصول انجام نشد.")
			return
		}
		if !hasPrimaryImage {
			missing = append(missing, "تصویر اصلی")
		}
		if !hasValidPrice {
			missing = append(missing, "قیمت معتبر")
		}
		if len(missing) > 0 {
			problem(w, http.StatusUnprocessableEntity, "product_not_ready", "برای انتشار این موارد را کامل کنید: "+strings.Join(missing, "، ")+".")
			return
		}
	}
	if body.PrimaryCategoryID != nil && !contains(body.CategoryIDs, *body.PrimaryCategoryID) {
		body.CategoryIDs = append(body.CategoryIDs, *body.PrimaryCategoryID)
	}
	err := s.catalogAdmin.UpdateProduct(r.Context(), chi.URLParam(r, "id"), catalog.ProductUpdate{Revision: body.Revision,
		Slug: body.Slug, Name: body.Name, Model: strings.TrimSpace(body.Model), BrandID: body.BrandID,
		PrimaryCategoryID: body.PrimaryCategoryID, ShortDescription: strings.TrimSpace(body.ShortDescription),
		Description: strings.TrimSpace(body.Description), State: body.State, CategoryIDs: body.CategoryIDs,
	})
	if errors.Is(err, catalog.ErrConcurrentEdit) {
		editConflict(w)
		return
	}
	var specializedError *pgconn.PgError
	if errors.As(err, &specializedError) && specializedError.Code == "23514" {
		if specializedError.Message == "upload a private file before publishing" {
			problem(w, 422, "download_required", "پیش از انتشار فایل دانلودی، حداقل یک فایل خصوصی در بخش نوع محصول اضافه کنید.")
			return
		}
		if specializedError.Message == "service details are incomplete" {
			problem(w, 422, "service_incomplete", "پیش از انتشار خدمت، مدت، نحوه انجام و راهنمای مشتری را در بخش نوع محصول ذخیره کنید.")
			return
		}
	}
	if errors.Is(err, catalog.ErrMissingFeatures) {
		problem(w, 422, "missing_features", err.Error())
		return
	}
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, http.StatusNotFound, "not_found", "محصول پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, http.StatusConflict, "conflict", "ویرایش محصول انجام نشد؛ نشانی، برند و دسته‌ها را بررسی کنید.")
		return
	}
	write(w, http.StatusOK, map[string]any{"ok": true, "data": map[string]any{"revision": *body.Revision + 1}})
}

func (s *Server) adminUpdateProductSEO(w http.ResponseWriter, r *http.Request) {
	var body catalog.AdminProductSEO
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if !requireEditRevision(w, body.Revision) {
		return
	}
	if !contains([]string{"", "index,follow", "noindex,nofollow", "noindex,follow"}, body.Robots) {
		problem(w, http.StatusUnprocessableEntity, "invalid_seo", "تنظیم نمایش در موتور جستجو معتبر نیست.")
		return
	}
	var savedRevision int64
	err := s.db.QueryRow(r.Context(), `INSERT INTO seo_metadata(product_id,title,description,canonical_url,robots,og_image_url,revision)
		VALUES($1,NULLIF($2,''),NULLIF($3,''),NULLIF($4,''),NULLIF($5,''),NULLIF($6,''),1)
		ON CONFLICT(product_id) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,
		canonical_url=EXCLUDED.canonical_url,robots=EXCLUDED.robots,og_image_url=EXCLUDED.og_image_url WHERE seo_metadata.revision=$7 RETURNING revision`,
		chi.URLParam(r, "id"), strings.TrimSpace(body.Title), strings.TrimSpace(body.Description),
		strings.TrimSpace(body.CanonicalURL), body.Robots, strings.TrimSpace(body.OGImageURL), body.Revision).Scan(&savedRevision)
	if errors.Is(err, pgx.ErrNoRows) {
		editConflict(w)
		return
	}
	if err != nil {
		problem(w, http.StatusConflict, "conflict", "ذخیره تنظیمات سئو انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"ok": true, "data": map[string]any{"revision": savedRevision}})
}

type adminVariantBody struct {
	PreviousStock *int     `json:"previous_stock"`
	KeepStock     bool     `json:"keep_stock"`
	SKU           string   `json:"sku"`
	Title         string   `json:"title"`
	Barcode       string   `json:"barcode"`
	IsActive      bool     `json:"is_active"`
	WeightGrams   *int     `json:"weight_grams"`
	PriceRial     int64    `json:"price_rial"`
	CompareAtRial *int64   `json:"compare_at_rial"`
	OnHand        int      `json:"on_hand"`
	OptionIDs     []string `json:"option_ids"`
}

func (b *adminVariantBody) valid() bool {
	b.SKU = strings.TrimSpace(b.SKU)
	b.Title = strings.TrimSpace(b.Title)
	b.Barcode = strings.TrimSpace(b.Barcode)
	if b.Title == "" {
		b.Title = "پیش‌فرض"
	}
	return b.SKU != "" && b.PriceRial >= 0 && b.OnHand >= 0 && (b.WeightGrams == nil || *b.WeightGrams >= 0) && (b.CompareAtRial == nil || *b.CompareAtRial >= b.PriceRial)
}

func (b adminVariantBody) input() catalog.VariantInput {
	return catalog.VariantInput{SKU: b.SKU, Title: b.Title, Barcode: b.Barcode, IsActive: b.IsActive, WeightGrams: b.WeightGrams, PriceRial: b.PriceRial, CompareAtRial: b.CompareAtRial, OnHand: b.OnHand, KeepStock: b.KeepStock, PreviousStock: b.PreviousStock, OptionIDs: b.OptionIDs}
}

func (s *Server) adminCreateVariant(w http.ResponseWriter, r *http.Request) {
	var body adminVariantBody
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if !body.valid() {
		problem(w, http.StatusUnprocessableEntity, "invalid_variant", "اطلاعات تنوع، قیمت یا موجودی معتبر نیست.")
		return
	}
	id, err := s.catalogAdmin.CreateVariant(r.Context(), chi.URLParam(r, "id"), body.input())
	if err != nil {
		problem(w, http.StatusConflict, "conflict", "تنوع ایجاد نشد؛ محصول، SKU و گزینه‌ها را بررسی کنید.")
		return
	}
	write(w, http.StatusCreated, map[string]any{"data": map[string]string{"id": id}})
}

func (s *Server) adminStopProductSales(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")
	err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := changehistory.SetActor(ctx, tx); err != nil {
			return err
		}
		var productID string
		if err := tx.QueryRow(ctx, `SELECT id::text FROM products WHERE id=$1 FOR UPDATE`, id).Scan(&productID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE product_variants SET is_active=false WHERE product_id=$1 AND is_active`, productID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `SELECT refresh_catalog_listing($1)`, productID)
		return err
	})
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, http.StatusNotFound, "not_found", "محصول پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, http.StatusConflict, "stop_sales_failed", "توقف فروش محصول انجام نشد.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) adminVariantMatrix(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Rows []catalog.MatrixRow `json:"rows"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if len(body.Rows) < 1 || len(body.Rows) > 200 {
		problem(w, 422, "invalid_matrix", "بین یک تا ۲۰۰ ردیف انتخاب کنید.")
		return
	}
	if err := s.catalogAdmin.SaveMatrix(r.Context(), chi.URLParam(r, "id"), body.Rows); err != nil {
		message := "ذخیره انجام نشد. یکتایی SKU، ترکیب گزینه‌ها و قیمت مقایسه‌ای را بررسی کنید."
		if errors.Is(err, catalog.ErrMatrixConflict) || errors.Is(err, stocktrace.ErrManagedStock) {
			message = err.Error()
		}
		problem(w, 409, "matrix_conflict", message)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) adminUpdateVariant(w http.ResponseWriter, r *http.Request) {
	var body adminVariantBody
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if !body.valid() {
		problem(w, http.StatusUnprocessableEntity, "invalid_variant", "اطلاعات تنوع، قیمت یا موجودی معتبر نیست.")
		return
	}
	err := s.catalogAdmin.UpdateVariant(r.Context(), chi.URLParam(r, "id"), body.input())
	if errors.Is(err, stocktrace.ErrStockChanged) {
		problem(w, 409, "stock_changed", err.Error())
		return
	}
	if errors.Is(err, stocktrace.ErrManagedStock) {
		problem(w, 409, "managed_stock", err.Error())
		return
	}
	if errors.Is(err, catalog.ErrInventoryBelowReserved) {
		problem(w, http.StatusUnprocessableEntity, "inventory_below_reserved", "موجودی نمی‌تواند از تعداد رزروشده کمتر باشد.")
		return
	}
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, http.StatusNotFound, "not_found", "تنوع پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, http.StatusConflict, "conflict", "ویرایش تنوع انجام نشد؛ SKU و گزینه‌ها را بررسی کنید.")
		return
	}
	write(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) adminQuickUpdateVariant(w http.ResponseWriter, r *http.Request) {
	var body struct {
		PriceRial     *int64 `json:"price_rial"`
		OnHand        *int   `json:"on_hand"`
		PreviousStock *int   `json:"previous_stock"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if (body.OnHand == nil && body.PriceRial == nil) || (body.OnHand != nil && *body.OnHand < 0) || (body.PriceRial != nil && *body.PriceRial < 0) {
		problem(w, http.StatusUnprocessableEntity, "invalid_variant", "قیمت یا موجودی معتبر نیست.")
		return
	}
	err := s.catalogAdmin.QuickUpdateVariantChecked(r.Context(), chi.URLParam(r, "id"), body.PriceRial, body.OnHand, body.PreviousStock)
	if errors.Is(err, stocktrace.ErrStockChanged) {
		problem(w, 409, "stock_changed", err.Error())
		return
	}
	if errors.Is(err, stocktrace.ErrManagedStock) {
		problem(w, 409, "managed_stock", err.Error())
		return
	}
	if errors.Is(err, catalog.ErrInventoryBelowReserved) {
		problem(w, http.StatusUnprocessableEntity, "inventory_below_reserved", "موجودی نمی‌تواند از تعداد رزروشده کمتر باشد.")
		return
	}
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, http.StatusNotFound, "not_found", "تنوع پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, http.StatusConflict, "conflict", "ذخیره سریع قیمت و موجودی انجام نشد.")
		return
	}
	var saved struct {
		PriceRial *int64 `json:"price_rial"`
		OnHand    int    `json:"on_hand"`
		Reserved  int    `json:"reserved"`
	}
	err = s.db.QueryRow(r.Context(), `SELECT vp.price_rial,COALESCE(i.on_hand,0),COALESCE(i.reserved,0)
        FROM product_variants v LEFT JOIN variant_prices vp ON vp.variant_id=v.id
        LEFT JOIN inventory i ON i.variant_id=v.id WHERE v.id=$1`, chi.URLParam(r, "id")).Scan(&saved.PriceRial, &saved.OnHand, &saved.Reserved)
	if err != nil {
		problem(w, http.StatusInternalServerError, "refresh_failed", "ذخیره انجام شد، اما دریافت مقدار جدید ممکن نشد. فهرست را تازه کنید.")
		return
	}
	write(w, http.StatusOK, map[string]any{"ok": true, "data": saved})
}

func (s *Server) adminAttributes(w http.ResponseWriter, r *http.Request) {
	items, err := s.catalogAdmin.Attributes(r.Context())
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "دریافت ویژگی‌ها انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": items})
}

func (s *Server) adminCreateAttribute(w http.ResponseWriter, r *http.Request) {
	var body catalog.Attribute
	if decodeJSON(w, r, &body) != nil {
		return
	}
	body.Code = strings.ToLower(strings.TrimSpace(body.Code))
	body.Name = strings.TrimSpace(body.Name)
	if !slugPattern.MatchString(body.Code) || body.Name == "" || !contains([]string{"text", "number", "boolean", "option"}, body.DataType) || (body.IsVariantAxis && body.DataType != "option") {
		problem(w, http.StatusUnprocessableEntity, "invalid_attribute", "تعریف ویژگی معتبر نیست؛ محور تنوع باید از نوع گزینه‌ای باشد.")
		return
	}
	id, err := s.catalogAdmin.CreateAttribute(r.Context(), body)
	if err != nil {
		problem(w, http.StatusConflict, "conflict", "ویژگی ایجاد نشد؛ کد ویژگی باید یکتا باشد.")
		return
	}
	write(w, http.StatusCreated, map[string]any{"data": map[string]string{"id": id}})
}

func (s *Server) adminCreateAttributeOption(w http.ResponseWriter, r *http.Request) {
	var body catalog.AttributeOption
	if decodeJSON(w, r, &body) != nil {
		return
	}
	body.Label = strings.TrimSpace(body.Label)
	body.Value = strings.TrimSpace(body.Value)
	if body.Label == "" || body.Value == "" {
		problem(w, http.StatusUnprocessableEntity, "invalid_option", "عنوان و مقدار گزینه الزامی است.")
		return
	}
	id, err := s.catalogAdmin.CreateOption(r.Context(), chi.URLParam(r, "id"), body)
	if err != nil {
		problem(w, http.StatusConflict, "conflict", "گزینه ایجاد نشد؛ مقدار باید در این ویژگی یکتا باشد.")
		return
	}
	write(w, http.StatusCreated, map[string]any{"data": map[string]string{"id": id}})
}

func (s *Server) adminSetCategoryAttributes(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Attributes []catalog.CategoryAttribute `json:"attributes"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if err := s.catalogAdmin.SetCategoryAttributes(r.Context(), chi.URLParam(r, "id"), body.Attributes); err != nil {
		problem(w, http.StatusConflict, "conflict", "اتصال ویژگی‌ها به دسته انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) adminSetProductAttributes(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Attributes []catalog.ProductAttributeValue `json:"attributes"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if err := s.catalogAdmin.SetProductAttributes(r.Context(), chi.URLParam(r, "id"), body.Attributes); err != nil {
		if errors.Is(err, catalog.ErrMissingFeatures) {
			problem(w, 422, "missing_features", err.Error())
			return
		}
		problem(w, http.StatusUnprocessableEntity, "invalid_attributes", "مقادیر ویژگی‌های محصول معتبر نیستند.")
		return
	}
	write(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) adminAddProductMedia(w http.ResponseWriter, r *http.Request) {
	var body catalog.AdminMedia
	if decodeJSON(w, r, &body) != nil {
		return
	}
	body.Kind = strings.TrimSpace(body.Kind)
	body.URL = strings.TrimSpace(body.URL)
	body.Alt = strings.TrimSpace(body.Alt)
	body.VariantID = strings.TrimSpace(body.VariantID)
	body.OptionID = strings.TrimSpace(body.OptionID)
	if !contains([]string{"image", "video", "document"}, body.Kind) || body.URL == "" || body.Position < 0 || (body.VariantID != "" && body.OptionID != "") || (body.IsPrimary && (body.Kind != "image" || body.VariantID != "" || body.OptionID != "")) {
		problem(w, http.StatusUnprocessableEntity, "invalid_media", "نوع، نشانی یا ترتیب رسانه معتبر نیست.")
		return
	}
	id, err := s.catalogAdmin.AddMedia(r.Context(), chi.URLParam(r, "id"), body)
	if err != nil {
		problem(w, http.StatusConflict, "conflict", "افزودن رسانه انجام نشد؛ محصول و تنوع را بررسی کنید.")
		return
	}
	write(w, http.StatusCreated, map[string]any{"data": map[string]string{"id": id}})
}

func (s *Server) adminDeleteProductMedia(w http.ResponseWriter, r *http.Request) {
	err := s.catalogAdmin.DeleteMedia(r.Context(), chi.URLParam(r, "id"))
	if errors.Is(err, catalog.ErrPrimaryImageRequired) {
		problem(w, http.StatusConflict, "primary_image_required", "محصول فعال باید تصویر اصلی داشته باشد؛ ابتدا تصویر دیگری اضافه کنید.")
		return
	}
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, http.StatusNotFound, "not_found", "رسانه پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "حذف رسانه انجام نشد.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) adminSetPrimaryMedia(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "تغییر تصویر اصلی انجام نشد.")
		return
	}
	defer tx.Rollback(r.Context())
	if err := changehistory.SetActor(r.Context(), tx); err != nil {
		problem(w, 500, "internal_error", "ثبت تغییر رسانه انجام نشد.")
		return
	}
	var productID string
	err = tx.QueryRow(r.Context(), `SELECT product_id::text FROM product_media WHERE id=$1 AND kind='image' AND variant_id IS NULL FOR UPDATE`, id).Scan(&productID)
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, http.StatusNotFound, "not_found", "تصویر محصول پیدا نشد.")
		return
	}
	if err == nil {
		_, err = tx.Exec(r.Context(), `UPDATE product_media SET is_primary=false WHERE product_id=$1 AND kind='image' AND variant_id IS NULL`, productID)
	}
	if err == nil {
		_, err = tx.Exec(r.Context(), `UPDATE product_media SET is_primary=true WHERE id=$1`, id)
	}
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "تغییر تصویر اصلی انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) adminUpdateProductMedia(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Alt       string `json:"alt"`
		Position  int    `json:"position"`
		VariantID string `json:"variant_id"`
		OptionID  string `json:"option_id"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if body.Position < 0 {
		problem(w, http.StatusUnprocessableEntity, "invalid_media", "ترتیب تصویر معتبر نیست.")
		return
	}
	body.VariantID = strings.TrimSpace(body.VariantID)
	body.OptionID = strings.TrimSpace(body.OptionID)
	if body.VariantID != "" && body.OptionID != "" {
		problem(w, http.StatusUnprocessableEntity, "invalid_media", "هر تصویر فقط می‌تواند یک ارتباط داشته باشد.")
		return
	}
	var found bool
	err := pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		if err := changehistory.SetActor(r.Context(), tx); err != nil {
			return err
		}
		tag, err := tx.Exec(r.Context(), `UPDATE product_media m SET alt=$2,position=$3,variant_id=NULLIF($4,'')::uuid,option_id=NULLIF($5,'')::uuid WHERE m.id=$1 AND (NOT m.is_primary OR ($4='' AND $5='')) AND (NULLIF($4,'') IS NULL OR EXISTS(SELECT 1 FROM product_variants v WHERE v.id=NULLIF($4,'')::uuid AND v.product_id=m.product_id)) AND (NULLIF($5,'') IS NULL OR EXISTS(SELECT 1 FROM variant_attribute_values vv JOIN product_variants v ON v.id=vv.variant_id WHERE vv.option_id=NULLIF($5,'')::uuid AND v.product_id=m.product_id))`, chi.URLParam(r, "id"), strings.TrimSpace(body.Alt), body.Position, body.VariantID, body.OptionID)
		found = tag.RowsAffected() != 0
		return err
	})
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "ویرایش تصویر انجام نشد.")
		return
	}
	if !found {
		problem(w, http.StatusNotFound, "not_found", "رسانه پیدا نشد.")
		return
	}
	write(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) adminReorderProductMedia(w http.ResponseWriter, r *http.Request) {
	var body struct {
		MediaIDs []string `json:"media_ids"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if len(body.MediaIDs) > 100 {
		problem(w, http.StatusUnprocessableEntity, "invalid_media_order", "تعداد رسانه‌های گالری معتبر نیست.")
		return
	}
	seen := make(map[string]bool, len(body.MediaIDs))
	for index := range body.MediaIDs {
		body.MediaIDs[index] = strings.TrimSpace(body.MediaIDs[index])
		if body.MediaIDs[index] == "" || seen[body.MediaIDs[index]] {
			problem(w, http.StatusUnprocessableEntity, "invalid_media_order", "ترتیب رسانه‌ها شامل مقدار خالی یا تکراری است.")
			return
		}
		seen[body.MediaIDs[index]] = true
	}
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "ذخیره ترتیب گالری انجام نشد.")
		return
	}
	defer tx.Rollback(r.Context())
	if err := changehistory.SetActor(r.Context(), tx); err != nil {
		problem(w, 500, "internal_error", "ثبت تغییر رسانه انجام نشد.")
		return
	}
	productID := chi.URLParam(r, "id")
	var mediaCount int
	if err = tx.QueryRow(r.Context(), `SELECT count(*) FROM product_media WHERE product_id=$1`, productID).Scan(&mediaCount); err != nil || mediaCount != len(body.MediaIDs) {
		problem(w, http.StatusConflict, "media_order_changed", "فهرست رسانه‌ها تغییر کرده است؛ صفحه را دوباره بارگذاری کنید.")
		return
	}
	for position, mediaID := range body.MediaIDs {
		tag, updateErr := tx.Exec(r.Context(), `UPDATE product_media SET position=$3 WHERE id=$1 AND product_id=$2`, mediaID, productID, position)
		if updateErr != nil || tag.RowsAffected() != 1 {
			problem(w, http.StatusConflict, "media_order_changed", "ذخیره ترتیب گالری انجام نشد؛ فهرست رسانه‌ها را تازه کنید.")
			return
		}
	}
	if err = tx.Commit(r.Context()); err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "ذخیره ترتیب گالری انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]bool{"ok": true})
}

func validProductState(state string) bool {
	return contains([]string{"draft", "active", "archived"}, state)
}

func cleanOptionalID(value *string) *string {
	if value == nil {
		return nil
	}
	clean := strings.TrimSpace(*value)
	if clean == "" {
		return nil
	}
	return &clean
}

func contains(values []string, wanted string) bool {
	for _, value := range values {
		if value == wanted {
			return true
		}
	}
	return false
}

func (s *Server) saveProductServiceInfo(w http.ResponseWriter, r *http.Request) {
	var value domain.ProductServiceInfo
	if decodeJSON(w, r, &value) != nil {
		return
	}
	value.WarrantyProvider = strings.TrimSpace(value.WarrantyProvider)
	value.Installation = strings.TrimSpace(value.Installation)
	value.BoxContents = strings.TrimSpace(value.BoxContents)
	if (value.WarrantyMonths != nil && (*value.WarrantyMonths < 0 || *value.WarrantyMonths > 600)) || utf8.RuneCountInString(value.WarrantyProvider) > 160 || utf8.RuneCountInString(value.Installation) > 2000 || utf8.RuneCountInString(value.BoxContents) > 2000 {
		problem(w, 422, "invalid_service_info", "مدت گارانتی و طول توضیحات را بررسی کنید.")
		return
	}
	tag, err := s.db.Exec(r.Context(), `UPDATE products SET service_info=$2,updated_at=now() WHERE id=$1`, chi.URLParam(r, "id"), value)
	if err != nil {
		problem(w, 500, "save_failed", "ذخیره انجام نشد.")
		return
	}
	if tag.RowsAffected() == 0 {
		problem(w, 404, "missing_product", "محصول پیدا نشد.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

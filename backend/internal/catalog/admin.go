package catalog

import (
	"context"
	"errors"
	"strings"

	"commerce-platform/backend/internal/changehistory"
	"commerce-platform/backend/internal/domain"
	"commerce-platform/backend/internal/stocktrace"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// AdminService owns catalog mutations. Keeping transactions here prevents HTTP
// handlers from partially updating products, prices, inventory, or attributes.
type AdminService struct{ db *pgxpool.Pool }

var ErrInventoryBelowReserved = errors.New("inventory cannot be lower than reserved quantity")
var ErrInvalidRelatedProduct = errors.New("invalid related product")
var ErrConcurrentEdit = errors.New("the record has changed since it was opened")
var ErrPrimaryImageRequired = errors.New("active product requires a primary image")

func NewAdminService(db *pgxpool.Pool) *AdminService { return &AdminService{db: db} }

type AdminProduct struct {
	Revision          int64                     `json:"revision"`
	Kind              string                    `json:"kind"`
	ServiceInfo       domain.ProductServiceInfo `json:"service_info"`
	ID                string                    `json:"id"`
	Slug              string                    `json:"slug"`
	Name              string                    `json:"name"`
	Model             string                    `json:"model"`
	BrandID           string                    `json:"brand_id"`
	PrimaryCategoryID string                    `json:"primary_category_id"`
	ShortDescription  string                    `json:"short_description"`
	Description       string                    `json:"description"`
	State             string                    `json:"state"`
	CategoryIDs       []string                  `json:"category_ids"`
	Variants          []AdminVariant            `json:"variants"`
	Media             []AdminMedia              `json:"media"`
	Attributes        []ProductAttributeValue   `json:"attributes"`
	SEO               AdminProductSEO           `json:"seo"`
}

type AdminProductSEO struct {
	Revision     *int64 `json:"revision"`
	Title        string `json:"title"`
	Description  string `json:"description"`
	CanonicalURL string `json:"canonical_url"`
	Robots       string `json:"robots"`
	OGImageURL   string `json:"og_image_url"`
}

type AdminVariant struct {
	Weighted      bool              `json:"weighted"`
	TrackingMode  string            `json:"tracking_mode"`
	ID            string            `json:"id"`
	SKU           string            `json:"sku"`
	Title         string            `json:"title"`
	Barcode       string            `json:"barcode"`
	IsActive      bool              `json:"is_active"`
	WeightGrams   *int              `json:"weight_grams"`
	PriceRial     *int64            `json:"price_rial"`
	CompareAtRial *int64            `json:"compare_at_rial"`
	OnHand        int               `json:"on_hand"`
	Reserved      int               `json:"reserved"`
	Options       map[string]string `json:"options"`
}

type AdminMedia struct {
	ID        string `json:"id"`
	VariantID string `json:"variant_id"`
	OptionID  string `json:"option_id"`
	Kind      string `json:"kind"`
	URL       string `json:"url"`
	Alt       string `json:"alt"`
	MIMEType  string `json:"mime_type"`
	Position  int    `json:"position"`
	IsPrimary bool   `json:"is_primary"`
}

type ProductAttributeValue struct {
	AttributeID string   `json:"attribute_id"`
	OptionID    *string  `json:"option_id,omitempty"`
	TextValue   *string  `json:"text_value,omitempty"`
	NumberValue *float64 `json:"number_value,omitempty"`
	BoolValue   *bool    `json:"bool_value,omitempty"`
}

type ProductUpdate struct {
	Revision          *int64
	Slug              string
	Name              string
	Model             string
	BrandID           *string
	PrimaryCategoryID *string
	ShortDescription  string
	Description       string
	State             string
	CategoryIDs       []string
}

type VariantInput struct {
	PreviousStock *int
	KeepStock     bool
	SKU           string
	Title         string
	Barcode       string
	IsActive      bool
	WeightGrams   *int
	PriceRial     int64
	CompareAtRial *int64
	OnHand        int
	OptionIDs     []string
}

func (s *AdminService) Product(ctx context.Context, id string) (AdminProduct, error) {
	var p AdminProduct
	err := s.db.QueryRow(ctx, `SELECT id::text,slug,name,COALESCE(model,''),COALESCE(brand_id::text,''),COALESCE(primary_category_id::text,''),COALESCE(short_description,''),COALESCE(description,''),state::text,service_info,kind,revision FROM products WHERE id=$1`, id).
		Scan(&p.ID, &p.Slug, &p.Name, &p.Model, &p.BrandID, &p.PrimaryCategoryID, &p.ShortDescription, &p.Description, &p.State, &p.ServiceInfo, &p.Kind, &p.Revision)
	if err != nil {
		return p, err
	}
	p.SEO.Revision = new(int64)
	err = s.db.QueryRow(ctx, `SELECT COALESCE(title,''),COALESCE(description,''),COALESCE(canonical_url,''),COALESCE(robots,''),COALESCE(og_image_url,''),revision FROM seo_metadata WHERE product_id=$1`, id).
		Scan(&p.SEO.Title, &p.SEO.Description, &p.SEO.CanonicalURL, &p.SEO.Robots, &p.SEO.OGImageURL, &p.SEO.Revision)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return p, err
	}
	p.CategoryIDs = []string{}
	rows, err := s.db.Query(ctx, `SELECT category_id::text FROM product_categories WHERE product_id=$1 ORDER BY category_id`, id)
	if err != nil {
		return p, err
	}
	for rows.Next() {
		var categoryID string
		if err = rows.Scan(&categoryID); err != nil {
			rows.Close()
			return p, err
		}
		p.CategoryIDs = append(p.CategoryIDs, categoryID)
	}
	rows.Close()
	p.Variants = []AdminVariant{}
	rows, err = s.db.Query(ctx, `SELECT v.id::text,v.sku,v.title,COALESCE(v.barcode,''),v.is_active,v.weight_grams,vp.price_rial,vp.compare_at_rial,COALESCE(i.on_hand,0),COALESCE(i.reserved,0),v.sale_step_grams IS NOT NULL,v.tracking_mode FROM product_variants v LEFT JOIN variant_prices vp ON vp.variant_id=v.id LEFT JOIN inventory i ON i.variant_id=v.id WHERE v.product_id=$1 ORDER BY v.created_at,v.id`, id)
	if err != nil {
		return p, err
	}
	for rows.Next() {
		var v AdminVariant
		v.Options = map[string]string{}
		if err = rows.Scan(&v.ID, &v.SKU, &v.Title, &v.Barcode, &v.IsActive, &v.WeightGrams, &v.PriceRial, &v.CompareAtRial, &v.OnHand, &v.Reserved, &v.Weighted, &v.TrackingMode); err != nil {
			rows.Close()
			return p, err
		}
		optionRows, optionErr := s.db.Query(ctx, `SELECT a.id::text,o.id::text FROM variant_attribute_values vv JOIN attributes a ON a.id=vv.attribute_id JOIN attribute_options o ON o.id=vv.option_id WHERE vv.variant_id=$1`, v.ID)
		if optionErr != nil {
			rows.Close()
			return p, optionErr
		}
		for optionRows.Next() {
			var attributeID, optionID string
			if optionErr = optionRows.Scan(&attributeID, &optionID); optionErr != nil {
				optionRows.Close()
				rows.Close()
				return p, optionErr
			}
			v.Options[attributeID] = optionID
		}
		optionRows.Close()
		p.Variants = append(p.Variants, v)
	}
	rows.Close()
	p.Media = []AdminMedia{}
	rows, err = s.db.Query(ctx, `SELECT id::text,COALESCE(variant_id::text,''),COALESCE(option_id::text,''),kind,url,alt,COALESCE(mime_type,''),position,is_primary FROM product_media WHERE product_id=$1 ORDER BY position,id`, id)
	if err != nil {
		return p, err
	}
	for rows.Next() {
		var media AdminMedia
		if err = rows.Scan(&media.ID, &media.VariantID, &media.OptionID, &media.Kind, &media.URL, &media.Alt, &media.MIMEType, &media.Position, &media.IsPrimary); err != nil {
			rows.Close()
			return p, err
		}
		p.Media = append(p.Media, media)
	}
	rows.Close()
	p.Attributes = []ProductAttributeValue{}
	rows, err = s.db.Query(ctx, `SELECT attribute_id::text,option_id::text,text_value,numeric_value::float8,bool_value FROM product_attribute_values WHERE product_id=$1 ORDER BY attribute_id`, id)
	if err != nil {
		return p, err
	}
	defer rows.Close()
	for rows.Next() {
		var value ProductAttributeValue
		if err = rows.Scan(&value.AttributeID, &value.OptionID, &value.TextValue, &value.NumberValue, &value.BoolValue); err != nil {
			return p, err
		}
		p.Attributes = append(p.Attributes, value)
	}
	return p, rows.Err()
}

func (s *AdminService) UpdateProduct(ctx context.Context, id string, in ProductUpdate) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := changehistory.SetActor(ctx, tx); err != nil {
		return err
	}
	if in.State == "active" && in.PrimaryCategoryID != nil {
		var publishing bool
		if err := tx.QueryRow(ctx, "SELECT state!='active' OR primary_category_id IS DISTINCT FROM $2::uuid FROM products WHERE id=$1 FOR UPDATE", id, *in.PrimaryCategoryID).Scan(&publishing); err != nil {
			return err
		}
		if publishing {
			if err := checkFeatures(ctx, tx, id, *in.PrimaryCategoryID); err != nil {
				return err
			}
		}
	}
	tag, err := tx.Exec(ctx, `UPDATE products SET slug=$2,name=$3,model=NULLIF($4,''),brand_id=$5,primary_category_id=$6,short_description=NULLIF($7,''),description=NULLIF($8,''),state=$9::product_state,published_at=CASE WHEN $9::text='active' THEN COALESCE(published_at,now()) ELSE published_at END,updated_at=now() WHERE id=$1 AND ($10::bigint IS NULL OR revision=$10)`, id, in.Slug, in.Name, in.Model, in.BrandID, in.PrimaryCategoryID, in.ShortDescription, in.Description, in.State, in.Revision)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return ErrConcurrentEdit
	}
	if _, err = tx.Exec(ctx, `DELETE FROM product_categories WHERE product_id=$1`, id); err != nil {
		return err
	}
	for _, categoryID := range uniqueStrings(in.CategoryIDs) {
		if _, err = tx.Exec(ctx, `INSERT INTO product_categories(product_id,category_id) VALUES($1,$2)`, id, categoryID); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *AdminService) CreateVariant(ctx context.Context, productID string, in VariantInput) (string, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	if err := changehistory.SetActor(ctx, tx); err != nil {
		return "", err
	}
	var id string
	id, err = insertVariant(ctx, tx, productID, in)
	if err != nil {
		return "", err
	}
	return id, tx.Commit(ctx)
}

func insertVariant(ctx context.Context, tx pgx.Tx, productID string, in VariantInput) (string, error) {
	var id string
	err := tx.QueryRow(ctx, `INSERT INTO product_variants(product_id,sku,title,barcode,is_active,weight_grams) VALUES($1,$2,$3,NULLIF($4,''),$5,$6) RETURNING id::text`, productID, in.SKU, in.Title, in.Barcode, in.IsActive, in.WeightGrams).Scan(&id)
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO variant_prices(variant_id,price_rial,compare_at_rial) VALUES($1,$2,$3)`, id, in.PriceRial, in.CompareAtRial)
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO price_history(variant_id,price_rial,compare_at_rial) VALUES($1,$2,$3)`, id, in.PriceRial, in.CompareAtRial)
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO inventory(variant_id,on_hand) VALUES($1,$2)`, id, in.OnHand)
	}
	if err == nil && in.OnHand > 0 {
		_, err = tx.Exec(ctx, `INSERT INTO inventory_movements(variant_id,delta,reason) VALUES($1,$2,'admin_initial_stock')`, id, in.OnHand)
	}
	if err == nil {
		err = replaceVariantOptions(ctx, tx, id, in.OptionIDs)
	}
	if err != nil {
		return "", err
	}
	return id, nil
}

func (s *AdminService) UpdateVariant(ctx context.Context, id string, in VariantInput) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := changehistory.SetActor(ctx, tx); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `SELECT id FROM product_variants WHERE id=$1 FOR UPDATE`, id); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `SELECT variant_id FROM inventory WHERE variant_id=$1 FOR UPDATE`, id); err != nil {
		return err
	}
	var oldOnHand, reserved int
	var oldPrice, oldCompare *int64
	err = tx.QueryRow(ctx, `SELECT COALESCE(i.on_hand,0),COALESCE(i.reserved,0),vp.price_rial,vp.compare_at_rial FROM product_variants v LEFT JOIN inventory i ON i.variant_id=v.id LEFT JOIN variant_prices vp ON vp.variant_id=v.id WHERE v.id=$1`, id).Scan(&oldOnHand, &reserved, &oldPrice, &oldCompare)
	if err != nil {
		return err
	}
	if !in.KeepStock && in.PreviousStock != nil && *in.PreviousStock != oldOnHand {
		return stocktrace.ErrStockChanged
	}
	if in.KeepStock {
		in.OnHand = oldOnHand
	}
	if in.OnHand != oldOnHand {
		if err := stocktrace.RequireManualStock(ctx, tx, id); err != nil {
			return err
		}
	}
	if in.OnHand < reserved {
		return ErrInventoryBelowReserved
	}
	_, err = tx.Exec(ctx, `UPDATE product_variants SET sku=$2,title=$3,barcode=NULLIF($4,''),is_active=$5,weight_grams=$6 WHERE id=$1`, id, in.SKU, in.Title, in.Barcode, in.IsActive, in.WeightGrams)
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO variant_prices(variant_id,price_rial,compare_at_rial) VALUES($1,$2,$3) ON CONFLICT(variant_id) DO UPDATE SET price_rial=excluded.price_rial,compare_at_rial=excluded.compare_at_rial,updated_at=now()`, id, in.PriceRial, in.CompareAtRial)
	}
	if err == nil && (oldPrice == nil || *oldPrice != in.PriceRial || !sameOptionalInt64(oldCompare, in.CompareAtRial)) {
		_, err = tx.Exec(ctx, `INSERT INTO price_history(variant_id,price_rial,compare_at_rial) VALUES($1,$2,$3)`, id, in.PriceRial, in.CompareAtRial)
	}
	if err == nil && !in.KeepStock && oldOnHand != in.OnHand {
		_, err = tx.Exec(ctx, `INSERT INTO inventory(variant_id,on_hand) VALUES($1,$2) ON CONFLICT(variant_id) DO UPDATE SET on_hand=$2,updated_at=now()`, id, in.OnHand)
	}
	if err == nil && oldOnHand != in.OnHand {
		_, err = tx.Exec(ctx, `INSERT INTO inventory_movements(variant_id,delta,reason) VALUES($1,$2,'admin_stock_adjustment')`, id, in.OnHand-oldOnHand)
	}
	if err == nil {
		err = replaceVariantOptions(ctx, tx, id, in.OptionIDs)
	}
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *AdminService) QuickUpdateVariant(ctx context.Context, id string, price *int64, onHand *int) error {
	return s.QuickUpdateVariantChecked(ctx, id, price, onHand, nil)
}

func (s *AdminService) QuickUpdateVariantChecked(ctx context.Context, id string, price *int64, onHand, previous *int) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := changehistory.SetActor(ctx, tx); err != nil {
		return err
	}
	var oldOnHand, reserved int
	var oldPrice, compareAt *int64
	err = tx.QueryRow(ctx, `SELECT COALESCE(i.on_hand,0),COALESCE(i.reserved,0),vp.price_rial,vp.compare_at_rial
		FROM product_variants v
		LEFT JOIN inventory i ON i.variant_id=v.id
		LEFT JOIN variant_prices vp ON vp.variant_id=v.id
		WHERE v.id=$1 FOR UPDATE OF v`, id).Scan(&oldOnHand, &reserved, &oldPrice, &compareAt)
	if err != nil {
		return err
	}
	if onHand != nil {
		if err := stocktrace.RequireManualStock(ctx, tx, id); err != nil {
			return err
		}
		// Reservations and sales can change inventory without locking the variant.
		err = tx.QueryRow(ctx, `SELECT on_hand,reserved FROM inventory WHERE variant_id=$1 FOR UPDATE`, id).Scan(&oldOnHand, &reserved)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if previous != nil && *previous != oldOnHand {
			return stocktrace.ErrStockChanged
		}
	}
	if onHand != nil && *onHand < reserved {
		return ErrInventoryBelowReserved
	}
	if price != nil {
		if compareAt != nil && *compareAt < *price {
			compareAt = nil
		}
		if _, err = tx.Exec(ctx, `INSERT INTO variant_prices(variant_id,price_rial,compare_at_rial) VALUES($1,$2,$3)
			ON CONFLICT(variant_id) DO UPDATE SET price_rial=excluded.price_rial,compare_at_rial=excluded.compare_at_rial,updated_at=now()`, id, *price, compareAt); err != nil {
			return err
		}
		if oldPrice == nil || *oldPrice != *price {
			if _, err = tx.Exec(ctx, `INSERT INTO price_history(variant_id,price_rial,compare_at_rial) VALUES($1,$2,$3)`, id, *price, compareAt); err != nil {
				return err
			}
		}
	}
	if onHand != nil {
		if _, err = tx.Exec(ctx, `INSERT INTO inventory(variant_id,on_hand) VALUES($1,$2)
            ON CONFLICT(variant_id) DO UPDATE SET on_hand=excluded.on_hand,updated_at=now()`, id, *onHand); err != nil {
			return err
		}
		if oldOnHand != *onHand {
			if _, err = tx.Exec(ctx, `INSERT INTO inventory_movements(variant_id,delta,reason) VALUES($1,$2,'admin_stock_adjustment')`, id, *onHand-oldOnHand); err != nil {
				return err
			}
		}
	}
	return tx.Commit(ctx)
}

func replaceVariantOptions(ctx context.Context, tx pgx.Tx, variantID string, optionIDs []string) error {
	if _, err := tx.Exec(ctx, `DELETE FROM variant_attribute_values WHERE variant_id=$1`, variantID); err != nil {
		return err
	}
	for _, optionID := range uniqueStrings(optionIDs) {
		tag, err := tx.Exec(ctx, `INSERT INTO variant_attribute_values(variant_id,attribute_id,option_id) SELECT $1,attribute_id,id FROM attribute_options WHERE id=$2`, variantID, optionID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return pgx.ErrNoRows
		}
	}
	return nil
}

type Attribute struct {
	ID            string            `json:"id"`
	Code          string            `json:"code"`
	Name          string            `json:"name"`
	DataType      string            `json:"data_type"`
	Unit          string            `json:"unit"`
	IsFilterable  bool              `json:"is_filterable"`
	IsVariantAxis bool              `json:"is_variant_axis"`
	Position      int               `json:"position"`
	Options       []AttributeOption `json:"options"`
}

type AttributeOption struct {
	ID       string `json:"id"`
	Label    string `json:"label"`
	Value    string `json:"value"`
	Position int    `json:"position"`
}

func (s *AdminService) Attributes(ctx context.Context) ([]Attribute, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text,code,name,data_type,COALESCE(unit,''),is_filterable,is_variant_axis,position FROM attributes ORDER BY position,name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Attribute{}
	for rows.Next() {
		var item Attribute
		item.Options = []AttributeOption{}
		if err = rows.Scan(&item.ID, &item.Code, &item.Name, &item.DataType, &item.Unit, &item.IsFilterable, &item.IsVariantAxis, &item.Position); err != nil {
			return nil, err
		}
		optionRows, optionErr := s.db.Query(ctx, `SELECT id::text,label,value,position FROM attribute_options WHERE attribute_id=$1 ORDER BY position,label`, item.ID)
		if optionErr != nil {
			return nil, optionErr
		}
		for optionRows.Next() {
			var option AttributeOption
			if optionErr = optionRows.Scan(&option.ID, &option.Label, &option.Value, &option.Position); optionErr != nil {
				optionRows.Close()
				return nil, optionErr
			}
			item.Options = append(item.Options, option)
		}
		optionRows.Close()
		items = append(items, item)
	}
	return items, rows.Err()
}

func (s *AdminService) CreateAttribute(ctx context.Context, item Attribute) (string, error) {
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO attributes(code,name,data_type,unit,is_filterable,is_variant_axis,position) VALUES($1,$2,$3,NULLIF($4,''),$5,$6,$7) RETURNING id::text`, item.Code, item.Name, item.DataType, item.Unit, item.IsFilterable, item.IsVariantAxis, item.Position).Scan(&id)
	return id, err
}

func (s *AdminService) CreateOption(ctx context.Context, attributeID string, option AttributeOption) (string, error) {
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO attribute_options(attribute_id,label,value,position) VALUES($1,$2,$3,$4) RETURNING id::text`, attributeID, option.Label, option.Value, option.Position).Scan(&id)
	return id, err
}

type CategoryAttribute struct {
	AttributeID string `json:"attribute_id"`
	Required    bool   `json:"required"`
	Position    int    `json:"position"`
}

func (s *AdminService) SetCategoryAttributes(ctx context.Context, categoryID string, values []CategoryAttribute) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `DELETE FROM category_attributes WHERE category_id=$1`, categoryID); err != nil {
		return err
	}
	for _, value := range values {
		if _, err = tx.Exec(ctx, `INSERT INTO category_attributes(category_id,attribute_id,required,position) VALUES($1,$2,$3,$4)`, categoryID, value.AttributeID, value.Required, value.Position); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *AdminService) SetProductAttributes(ctx context.Context, productID string, values []ProductAttributeValue) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var category string
	if err := tx.QueryRow(ctx, "SELECT CASE WHEN state='active' THEN COALESCE(primary_category_id::text,'') ELSE '' END FROM products WHERE id=$1 FOR UPDATE", productID).Scan(&category); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM product_attribute_values WHERE product_id=$1`, productID); err != nil {
		return err
	}
	for _, value := range values {
		count := 0
		for _, present := range []bool{value.OptionID != nil, value.TextValue != nil, value.NumberValue != nil, value.BoolValue != nil} {
			if present {
				count++
			}
		}
		if count != 1 {
			return errors.New("each attribute must have exactly one value")
		}
		_, err = tx.Exec(ctx, `INSERT INTO product_attribute_values(product_id,attribute_id,option_id,text_value,numeric_value,bool_value) VALUES($1,$2,$3,$4,$5,$6)`, productID, value.AttributeID, value.OptionID, value.TextValue, value.NumberValue, value.BoolValue)
		if err != nil {
			return err
		}
	}
	if category != "" {
		if err := checkFeatures(ctx, tx, productID, category); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *AdminService) AddMedia(ctx context.Context, productID string, media AdminMedia) (string, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	if err := changehistory.SetActor(ctx, tx); err != nil {
		return "", err
	}
	var variant any
	var option any
	if strings.TrimSpace(media.VariantID) != "" {
		variant = strings.TrimSpace(media.VariantID)
	}
	if strings.TrimSpace(media.OptionID) != "" {
		option = strings.TrimSpace(media.OptionID)
	}
	if variant != nil && option != nil {
		return "", errors.New("media can only use one binding")
	}
	if variant != nil {
		var valid bool
		if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM product_variants WHERE id=$1 AND product_id=$2)`, variant, productID).Scan(&valid); err != nil || !valid {
			return "", pgx.ErrNoRows
		}
	}
	if option != nil {
		var valid bool
		if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM variant_attribute_values vv JOIN product_variants v ON v.id=vv.variant_id WHERE v.product_id=$1 AND vv.option_id=$2)`, productID, option).Scan(&valid); err != nil || !valid {
			return "", pgx.ErrNoRows
		}
	}
	if media.IsPrimary && variant == nil && media.Kind == "image" {
		if _, err = tx.Exec(ctx, `UPDATE product_media SET is_primary=false WHERE product_id=$1 AND variant_id IS NULL AND kind='image'`, productID); err != nil {
			return "", err
		}
	}
	var id string
	err = tx.QueryRow(ctx, `INSERT INTO product_media(product_id,variant_id,option_id,kind,url,alt,mime_type,position,is_primary) VALUES($1,$2,$3,$4,$5,$6,NULLIF($7,''),$8,$9) RETURNING id::text`, productID, variant, option, media.Kind, media.URL, media.Alt, media.MIMEType, media.Position, media.IsPrimary).Scan(&id)
	if err != nil {
		return "", err
	}
	return id, tx.Commit(ctx)
}

func (s *AdminService) DeleteMedia(ctx context.Context, id string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := changehistory.SetActor(ctx, tx); err != nil {
		return err
	}
	var productID string
	var isPrimary, productIsActive bool
	err = tx.QueryRow(ctx, `SELECT m.product_id::text,m.is_primary,p.state='active' FROM product_media m JOIN products p ON p.id=m.product_id WHERE m.id=$1 FOR UPDATE OF m,p`, id).Scan(&productID, &isPrimary, &productIsActive)
	if err != nil {
		return err
	}
	if isPrimary && productIsActive {
		var replacementExists bool
		err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM product_media WHERE product_id=$1 AND id<>$2 AND kind='image' AND variant_id IS NULL)`, productID, id).Scan(&replacementExists)
		if err != nil {
			return err
		}
		if !replacementExists {
			return ErrPrimaryImageRequired
		}
	}
	if _, err = tx.Exec(ctx, `DELETE FROM product_media WHERE id=$1`, id); err != nil {
		return err
	}
	if isPrimary {
		_, err = tx.Exec(ctx, `UPDATE product_media SET is_primary=true WHERE id=(SELECT id FROM product_media WHERE product_id=$1 AND kind='image' AND variant_id IS NULL ORDER BY position,id LIMIT 1)`, productID)
		if err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func uniqueStrings(values []string) []string {
	seen := map[string]bool{}
	result := make([]string, 0, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value != "" && !seen[value] {
			seen[value] = true
			result = append(result, value)
		}
	}
	return result
}

func sameOptionalInt64(a, b *int64) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

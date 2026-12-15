package basalam

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type localVariant struct {
	ID                string
	SKU               string
	Barcode           string
	WeightGrams       int
	PriceRial         int64
	Stock             int
	RemoteProductID   int64
	RemoteVariationID *int64
	Properties        []map[string]string
}

type localProduct struct {
	ID                    string
	Name                  string
	ShortDescription      string
	Description           string
	Active                bool
	BasalamCategoryID     int64
	PreparationDays       int
	PackageWeightGrams    int
	Variants              []localVariant
	ExistingRemoteProduct int64
	Images                []localMedia
}

type localMedia struct {
	ID       string
	URL      string
	MimeType string
	RemoteID int64
}

func (s *Service) QueueProduct(ctx context.Context, productID string) error {
	settings, err := s.Settings(ctx)
	if err != nil {
		return err
	}
	if !settings.Enabled || !settings.ProductSyncEnabled {
		return nil
	}
	_, err = s.DB.Exec(ctx, `INSERT INTO basalam_sync_jobs(product_id) VALUES($1)
		ON CONFLICT(product_id) DO UPDATE SET queued_at=clock_timestamp(),available_at=now(),last_error=NULL`, productID)
	return err
}

func (s *Service) QueueAllProducts(ctx context.Context) (int64, error) {
	settings, err := s.Settings(ctx)
	if err != nil {
		return 0, err
	}
	if !settings.Enabled || !settings.ProductSyncEnabled {
		return 0, ErrDisabled
	}
	command, err := s.DB.Exec(ctx, `INSERT INTO basalam_sync_jobs(product_id)
		SELECT id FROM products WHERE kind='physical' AND state IN ('active','draft','archived')
		ON CONFLICT(product_id) DO UPDATE SET queued_at=clock_timestamp(),available_at=now(),last_error=NULL`)
	return command.RowsAffected(), err
}

func (s *Service) DispatchOne(ctx context.Context) (bool, error) {
	var productID string
	var attempts int
	var version, lease time.Time
	err := s.DB.QueryRow(ctx, `UPDATE basalam_sync_jobs SET locked_at=now(),attempts=attempts+1
		WHERE product_id=(SELECT product_id FROM basalam_sync_jobs WHERE available_at<=now()
		AND (locked_at IS NULL OR locked_at<now()-interval '5 minutes') ORDER BY available_at,queued_at FOR UPDATE SKIP LOCKED LIMIT 1)
		RETURNING product_id::text,attempts,queued_at,locked_at`).Scan(&productID, &attempts, &version, &lease)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	err = s.SyncProduct(ctx, productID)
	if err == nil {
		result, deleteErr := s.DB.Exec(ctx, `DELETE FROM basalam_sync_jobs WHERE product_id=$1 AND queued_at=$2 AND locked_at=$3`, productID, version, lease)
		if deleteErr == nil && result.RowsAffected() == 0 {
			_, deleteErr = s.DB.Exec(ctx, `UPDATE basalam_sync_jobs SET locked_at=NULL WHERE product_id=$1 AND locked_at=$2`, productID, lease)
		}
		return true, deleteErr
	}
	delay := time.Second * time.Duration(1<<min(max(attempts-1, 0), 10))
	if delay > 15*time.Minute {
		delay = 15 * time.Minute
	}
	_, updateErr := s.DB.Exec(ctx, `UPDATE basalam_sync_jobs SET locked_at=NULL,last_error=$2,available_at=now()+$3::interval WHERE product_id=$1 AND locked_at=$4`, productID, err.Error(), delay.String(), lease)
	if updateErr != nil {
		return true, errors.Join(err, updateErr)
	}
	return true, err
}

func (s *Service) SyncProduct(ctx context.Context, productID string) error {
	var kind string
	if err := s.DB.QueryRow(ctx, `SELECT kind FROM products WHERE id=$1`, productID).Scan(&kind); err != nil {
		return err
	}
	if kind != "physical" {
		return nil
	}
	client, settings, err := s.Client(ctx)
	if err != nil {
		return err
	}
	if !settings.ProductSyncEnabled {
		return ErrDisabled
	}
	product, err := s.loadProduct(ctx, productID, settings)
	if err != nil {
		return err
	}
	if product.BasalamCategoryID <= 0 {
		return errors.New("برای دسته‌بندی محصول، نگاشت دسته‌بندی باسلام ثبت نشده است")
	}
	if len(product.Variants) == 0 {
		return errors.New("محصول تنوع قابل همگام‌سازی ندارد")
	}
	status := 3790
	if product.Active {
		status = 2976
	}
	base := map[string]any{
		"name": product.Name, "brief": product.ShortDescription, "description": product.Description,
		"category_id": product.BasalamCategoryID, "status": status,
		"preparation_days": product.PreparationDays, "package_weight": product.PackageWeightGrams,
		"is_wholesale": false,
	}
	photoIDs, err := s.ensureProductPhotos(ctx, client, settings, product.Images)
	if err != nil {
		return err
	}
	if len(photoIDs) > 0 {
		base["photo"] = photoIDs[0]
		if len(photoIDs) > 1 {
			base["photos"] = photoIDs[1:]
		}
	}
	if product.ExistingRemoteProduct == 0 {
		if len(product.Variants) == 1 && len(product.Variants[0].Properties) == 0 {
			variant := product.Variants[0]
			base["primary_price"] = max(variant.PriceRial/settings.PriceDivisor, 0)
			base["stock"] = max(variant.Stock, 0)
			base["sku"] = variant.SKU
			base["barcode"] = emptyNil(variant.Barcode)
			if variant.WeightGrams > 0 {
				base["weight"] = variant.WeightGrams
			}
		} else {
			remoteVariants := make([]map[string]any, 0, len(product.Variants))
			for _, variant := range product.Variants {
				if len(variant.Properties) == 0 {
					return fmt.Errorf("تنوع %s نگاشت ویژگی باسلام ندارد", variant.SKU)
				}
				remoteVariants = append(remoteVariants, map[string]any{
					"primary_price": max(variant.PriceRial/settings.PriceDivisor, 0), "stock": max(variant.Stock, 0),
					"sku": variant.SKU, "properties": variant.Properties,
				})
			}
			base["variants"] = remoteVariants
		}
		remote, createErr := client.CreateProduct(ctx, settings.VendorID, base)
		if createErr != nil {
			return createErr
		}
		if remote.ID <= 0 {
			return errors.New("باسلام برای محصول ساخته‌شده شناسه برنگرداند")
		}
		for _, variant := range product.Variants {
			var variationID *int64
			for _, item := range remote.Variants {
				if item.ID != nil && (item.SKU == variant.SKU || (len(remote.Variants) == 1 && len(product.Variants) == 1)) {
					variationID = item.ID
					break
				}
			}
			if err = s.saveLink(ctx, variant.ID, remote.ID, variationID, base); err != nil {
				return err
			}
		}
		return nil
	}

	if _, err = client.UpdateProduct(ctx, product.ExistingRemoteProduct, base); err != nil {
		return err
	}
	for _, variant := range product.Variants {
		payload := map[string]any{"primary_price": max(variant.PriceRial/settings.PriceDivisor, 0), "stock": max(variant.Stock, 0), "sku": variant.SKU}
		if variant.RemoteVariationID != nil {
			if err = client.UpdateVariation(ctx, product.ExistingRemoteProduct, *variant.RemoteVariationID, payload); err != nil {
				_ = s.markLinkFailed(ctx, variant.ID, err)
				return err
			}
		} else if len(product.Variants) == 1 {
			if _, err = client.UpdateProduct(ctx, product.ExistingRemoteProduct, payload); err != nil {
				_ = s.markLinkFailed(ctx, variant.ID, err)
				return err
			}
		} else {
			return fmt.Errorf("تنوع %s شناسه تنوع باسلام ندارد", variant.SKU)
		}
		if err = s.saveLink(ctx, variant.ID, product.ExistingRemoteProduct, variant.RemoteVariationID, payload); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) loadProduct(ctx context.Context, productID string, settings Settings) (localProduct, error) {
	var result localProduct
	result.ID = productID
	err := s.DB.QueryRow(ctx, `SELECT p.name,coalesce(p.short_description,''),coalesce(p.description,''),p.state='active',
		coalesce(m.basalam_category_id,0),coalesce(m.preparation_days,$2),coalesce(m.package_weight_grams,$3)
		FROM products p LEFT JOIN basalam_category_mappings m ON m.category_id=p.primary_category_id WHERE p.id=$1`, productID, settings.DefaultPreparation, settings.DefaultPackageWeight).
		Scan(&result.Name, &result.ShortDescription, &result.Description, &result.Active, &result.BasalamCategoryID, &result.PreparationDays, &result.PackageWeightGrams)
	if err != nil {
		return result, err
	}
	rows, err := s.DB.Query(ctx, `SELECT v.id::text,v.sku,coalesce(v.barcode,''),coalesce(v.weight_grams,0),coalesce(vp.price_rial,0),greatest(coalesce(i.on_hand-i.reserved,0),0),
		coalesce(l.basalam_product_id,0),l.basalam_variation_id
		FROM product_variants v LEFT JOIN variant_prices vp ON vp.variant_id=v.id LEFT JOIN inventory i ON i.variant_id=v.id
		LEFT JOIN basalam_catalog_links l ON l.variant_id=v.id WHERE v.product_id=$1 AND v.is_active ORDER BY v.created_at,v.id`, productID)
	if err != nil {
		return result, err
	}
	defer rows.Close()
	for rows.Next() {
		var item localVariant
		if err = rows.Scan(&item.ID, &item.SKU, &item.Barcode, &item.WeightGrams, &item.PriceRial, &item.Stock, &item.RemoteProductID, &item.RemoteVariationID); err != nil {
			return result, err
		}
		if result.ExistingRemoteProduct == 0 && item.RemoteProductID > 0 {
			result.ExistingRemoteProduct = item.RemoteProductID
		}
		if result.ExistingRemoteProduct > 0 && item.RemoteProductID > 0 && result.ExistingRemoteProduct != item.RemoteProductID {
			return result, errors.New("تنوع‌های محصول به بیش از یک محصول باسلام متصل شده‌اند")
		}
		result.Variants = append(result.Variants, item)
	}
	if err = rows.Err(); err != nil {
		return result, err
	}
	properties, err := s.DB.Query(ctx, `SELECT vav.variant_id::text,coalesce(m.basalam_property,''),coalesce(m.basalam_value,''),v.sku,a.name,o.label
		FROM variant_attribute_values vav LEFT JOIN basalam_attribute_mappings m ON m.attribute_id=vav.attribute_id AND m.option_id=vav.option_id
		JOIN attributes a ON a.id=vav.attribute_id JOIN attribute_options o ON o.id=vav.option_id
		JOIN product_variants v ON v.id=vav.variant_id WHERE v.product_id=$1 AND v.is_active ORDER BY v.id,m.basalam_property`, productID)
	if err != nil {
		return result, err
	}
	propertyMap := map[string][]map[string]string{}
	for properties.Next() {
		var variantID, property, value, sku, axis, option string
		if err = properties.Scan(&variantID, &property, &value, &sku, &axis, &option); err != nil {
			properties.Close()
			return result, err
		}
		if result.ExistingRemoteProduct == 0 && (property == "" || value == "") {
			properties.Close()
			return result, fmt.Errorf("نگاشت %s، گزینهٔ %s برای SKU %s کامل نیست", axis, option, sku)
		}
		propertyMap[variantID] = append(propertyMap[variantID], map[string]string{"property": property, "value": value})
	}
	if err = properties.Err(); err != nil {
		properties.Close()
		return result, err
	}
	properties.Close()
	combinations := map[string]string{}
	for index := range result.Variants {
		result.Variants[index].Properties = propertyMap[result.Variants[index].ID]
		if result.ExistingRemoteProduct != 0 {
			continue
		}
		fields := result.Variants[index].Properties
		for i := 1; i < len(fields); i++ {
			if fields[i]["property"] == fields[i-1]["property"] {
				return result, fmt.Errorf("محور تکراری باسلام در SKU %s", result.Variants[index].SKU)
			}
		}
		key, _ := json.Marshal(fields)
		if previous, exists := combinations[string(key)]; exists {
			return result, fmt.Errorf("ترکیب باسلام برای %s و %s یکسان است", previous, result.Variants[index].SKU)
		}
		combinations[string(key)] = result.Variants[index].SKU
	}
	mediaRows, err := s.DB.Query(ctx, `SELECT m.id::text,m.url,coalesce(m.mime_type,''),CASE WHEN l.source_url=m.url THEN l.basalam_file_id ELSE 0 END
		FROM product_media m LEFT JOIN basalam_media_links l ON l.media_id=m.id
		WHERE m.product_id=$1 AND m.kind='image' ORDER BY m.is_primary DESC,m.position,m.id LIMIT 8`, productID)
	if err != nil {
		return result, err
	}
	defer mediaRows.Close()
	for mediaRows.Next() {
		var item localMedia
		if err = mediaRows.Scan(&item.ID, &item.URL, &item.MimeType, &item.RemoteID); err != nil {
			return result, err
		}
		result.Images = append(result.Images, item)
	}
	return result, mediaRows.Err()
}

func (s *Service) ensureProductPhotos(ctx context.Context, client *Client, settings Settings, images []localMedia) ([]int64, error) {
	result := make([]int64, 0, len(images))
	for _, image := range images {
		if image.RemoteID > 0 {
			result = append(result, image.RemoteID)
			continue
		}
		source, err := safeMediaURL(settings.MediaOrigin, image.URL)
		if err != nil {
			return nil, err
		}
		request, err := http.NewRequestWithContext(ctx, http.MethodGet, source.String(), nil)
		if err != nil {
			return nil, err
		}
		mediaClient := &http.Client{Timeout: 20 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
		response, err := mediaClient.Do(request)
		if err != nil {
			return nil, fmt.Errorf("دریافت تصویر محصول انجام نشد: %w", err)
		}
		if response.StatusCode != http.StatusOK {
			_ = response.Body.Close()
			return nil, fmt.Errorf("دریافت تصویر محصول با وضعیت %d ناموفق بود", response.StatusCode)
		}
		limited := io.LimitReader(response.Body, 12<<20)
		content, readErr := io.ReadAll(limited)
		_ = response.Body.Close()
		if readErr != nil || len(content) == 0 || len(content) >= 12<<20 {
			return nil, errors.New("تصویر محصول خالی یا بزرگ‌تر از ۱۲ مگابایت است")
		}
		contentType := strings.TrimSpace(response.Header.Get("Content-Type"))
		if contentType == "" {
			contentType = image.MimeType
		}
		if !strings.HasPrefix(contentType, "image/") {
			return nil, errors.New("فایل رسانه محصول تصویر معتبر نیست")
		}
		fileID, err := client.UploadProductPhoto(ctx, path.Base(source.Path), contentType, content)
		if err != nil {
			return nil, err
		}
		if _, err = s.DB.Exec(ctx, `INSERT INTO basalam_media_links(media_id,basalam_file_id,source_url) VALUES($1,$2,$3)
			ON CONFLICT(media_id) DO UPDATE SET basalam_file_id=excluded.basalam_file_id,source_url=excluded.source_url,uploaded_at=now()`, image.ID, fileID, image.URL); err != nil {
			return nil, err
		}
		result = append(result, fileID)
	}
	return result, nil
}

func safeMediaURL(origin, value string) (*url.URL, error) {
	base, err := url.Parse(strings.TrimRight(origin, "/"))
	if err != nil || base.Host == "" || (base.Scheme != "https" && !(base.Scheme == "http" && base.Hostname() == "localhost")) {
		return nil, errors.New("مبدأ عمومی تصاویر معتبر نیست")
	}
	resolved, err := url.Parse(strings.TrimSpace(value))
	if err != nil {
		return nil, errors.New("نشانی تصویر معتبر نیست")
	}
	if !resolved.IsAbs() {
		resolved = base.ResolveReference(resolved)
	}
	if resolved.Scheme != base.Scheme || resolved.Host != base.Host || resolved.User != nil {
		return nil, errors.New("نشانی تصویر خارج از مبدأ مجاز است")
	}
	return resolved, nil
}

func (s *Service) saveLink(ctx context.Context, variantID string, productID int64, variationID *int64, payload any) error {
	encoded, _ := json.Marshal(payload)
	digest := sha256.Sum256(encoded)
	externalID := strconv.FormatInt(productID, 10)
	if variationID != nil {
		externalID += ":" + strconv.FormatInt(*variationID, 10)
	}
	_, err := s.DB.Exec(ctx, `INSERT INTO basalam_catalog_links(variant_id,basalam_product_id,basalam_variation_id,sync_hash,sync_status,last_error,last_synced_at,updated_at)
		VALUES($1,$2,$3,$4,'synced',NULL,now(),now()) ON CONFLICT(variant_id) DO UPDATE SET basalam_product_id=excluded.basalam_product_id,
		basalam_variation_id=excluded.basalam_variation_id,sync_hash=excluded.sync_hash,sync_status='synced',last_error=NULL,last_synced_at=now(),updated_at=now()`, variantID, productID, variationID, hex.EncodeToString(digest[:]))
	if err != nil {
		return err
	}
	_, err = s.DB.Exec(ctx, `INSERT INTO external_catalog_keys(provider,variant_id,external_id) VALUES('basalam',$1,$2)
		ON CONFLICT(provider,variant_id) DO UPDATE SET external_id=excluded.external_id`, variantID, externalID)
	return err
}

func (s *Service) markLinkFailed(ctx context.Context, variantID string, cause error) error {
	_, err := s.DB.Exec(ctx, `UPDATE basalam_catalog_links SET sync_status='failed',last_error=$2,updated_at=now() WHERE variant_id=$1`, variantID, cause.Error())
	return err
}

func emptyNil(value string) any {
	if strings.TrimSpace(value) == "" {
		return nil
	}
	return strings.TrimSpace(value)
}

package importer

import (
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"strconv"
	"strings"
)

var domainOrder = []string{"brands", "categories", "attributes", "attribute_options", "products", "variants", "prices", "inventory", "media", "sheet_updates"}

type Record struct {
	Domain string
	Row    int
	Values map[string]string
}

type Issue struct {
	Level   string `json:"level"`
	Domain  string `json:"domain,omitempty"`
	Row     int    `json:"row,omitempty"`
	Field   string `json:"field,omitempty"`
	Message string `json:"message"`
}

type Bundle struct {
	Updates       []SheetUpdate    `json:"updates,omitempty"`
	CreateOnly    bool             `json:"create_only"`
	SchemaVersion int              `json:"schema_version"`
	Brands        []BrandInput     `json:"brands"`
	Categories    []CategoryInput  `json:"categories"`
	Attributes    []AttributeInput `json:"attributes"`
	Products      []ProductInput   `json:"products"`
}

type BrandInput struct {
	ExternalID  string `json:"external_id"`
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Description string `json:"description"`
	LogoURL     string `json:"logo_url"`
}

type CategoryInput struct {
	ExternalID       string `json:"external_id"`
	ParentExternalID string `json:"parent_external_id"`
	Slug             string `json:"slug"`
	Name             string `json:"name"`
	Description      string `json:"description"`
	ImageURL         string `json:"image_url"`
	Position         int    `json:"position"`
	IsActive         *bool  `json:"is_active"`
	IsFeatured       bool   `json:"is_featured"`
}

type AttributeInput struct {
	ExternalID    string                 `json:"external_id"`
	Code          string                 `json:"code"`
	Name          string                 `json:"name"`
	DataType      string                 `json:"data_type"`
	Unit          string                 `json:"unit"`
	IsFilterable  bool                   `json:"is_filterable"`
	IsVariantAxis bool                   `json:"is_variant_axis"`
	Position      int                    `json:"position"`
	Options       []AttributeOptionInput `json:"options"`
}

type AttributeOptionInput struct {
	ExternalID string `json:"external_id"`
	Label      string `json:"label"`
	Value      string `json:"value"`
	Position   int    `json:"position"`
}

type ProductInput struct {
	PrimaryCategoryID         string         `json:"primary_category_id,omitempty"`
	ExternalID                string         `json:"external_id"`
	Slug                      string         `json:"slug"`
	Name                      string         `json:"name"`
	Model                     string         `json:"model"`
	BrandExternalID           string         `json:"brand_external_id"`
	PrimaryCategoryExternalID string         `json:"primary_category_external_id"`
	CategoryExternalIDs       []string       `json:"category_external_ids"`
	ShortDescription          string         `json:"short_description"`
	Description               string         `json:"description"`
	State                     string         `json:"state"`
	Attributes                map[string]any `json:"attributes"`
	Variants                  []VariantInput `json:"variants"`
	Media                     []MediaInput   `json:"media"`
}

type VariantInput struct {
	Color         string            `json:"color,omitempty"`
	Size          string            `json:"size,omitempty"`
	SheetRow      int               `json:"sheet_row,omitempty"`
	SKU           string            `json:"sku"`
	Title         string            `json:"title"`
	Barcode       string            `json:"barcode"`
	IsActive      *bool             `json:"is_active"`
	WeightGrams   *int              `json:"weight_grams"`
	PriceRial     int64             `json:"price_rial"`
	CompareAtRial *int64            `json:"compare_at_rial"`
	OnHand        int               `json:"on_hand"`
	Options       map[string]string `json:"options"`
}

type MediaInput struct {
	SKU       string `json:"sku"`
	Kind      string `json:"kind"`
	MediaKey  string `json:"media_key"`
	Alt       string `json:"alt"`
	MIMEType  string `json:"mime_type"`
	Position  int    `json:"position"`
	IsPrimary bool   `json:"is_primary"`
}

func ParseJSON(reader io.Reader) ([]Record, []Issue, error) {
	var bundle Bundle
	decoder := json.NewDecoder(reader)
	decoder.UseNumber()
	if err := decoder.Decode(&bundle); err != nil {
		return nil, nil, fmt.Errorf("decode JSON: %w", err)
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		if err == nil {
			return nil, nil, fmt.Errorf("decode JSON: multiple root values are not allowed")
		}
		return nil, nil, fmt.Errorf("decode JSON trailing content: %w", err)
	}
	if bundle.SchemaVersion == 3 {
		return parseSheetUpdates(bundle)
	}
	if len(bundle.Updates) > 0 {
		return nil, nil, fmt.Errorf("updates requires schema_version 3")
	}
	if bundle.SchemaVersion == 2 && bundle.CreateOnly {
		if len(bundle.Products) == 0 || len(bundle.Brands)+len(bundle.Attributes)+len(bundle.Categories) > 0 {
			return nil, nil, fmt.Errorf("فقط محصولات جدید مجاز هستند")
		}
		seen := map[string]bool{}
		skus := map[string]bool{}
		for i, p := range bundle.Products {
			if p.State != "draft" || len(p.Variants) == 0 || len(p.Media) > 101 || clean(p.ExternalID) == "" || seen[clean(p.ExternalID)] {
				return nil, nil, fmt.Errorf("ردیف %d باید پیش‌نویس جدید با حداقل یک مدل و کد یکتا باشد", i+1)
			}
			seen[clean(p.ExternalID)] = true
			titles := map[string]bool{}
			images := map[string]bool{}
			imageRows := map[string]bool{}
			for _, m := range p.Media {
				identity := m.SKU + ":" + strconv.Itoa(m.Position)
				if m.Kind != "image" || clean(m.MediaKey) == "" || m.Position < 0 || imageRows[identity] || m.IsPrimary && (m.SKU != "" || m.Position != 0) || !oneOf(m.MIMEType, "image/png", "image/jpeg", "image/webp", "image/gif") {
					return nil, nil, fmt.Errorf("تصویر محصول %d معتبر نیست", i+1)
				}
				images[m.SKU] = true
				imageRows[identity] = true
			}
			combinations := map[[2]string]bool{}
			for _, v := range p.Variants {
				sku, title := strings.ToUpper(clean(v.SKU)), strings.ToLower(clean(v.Title))
				if sku == "" || skus[sku] || title == "" || titles[title] || v.PriceRial <= 0 || v.OnHand < 0 || v.SheetRow < 0 || v.SheetRow > 1001 {
					return nil, nil, fmt.Errorf("محصول %d — کد، عنوان مدل، قیمت یا موجودی نامعتبر یا تکراری است", i+1)
				}
				delete(images, v.SKU)
				pair := [2]string{strings.ToLower(clean(v.Color)), strings.ToLower(clean(v.Size))}
				if pair != [2]string{} {
					if combinations[pair] || len(v.Options) > 0 {
						return nil, nil, fmt.Errorf("ترکیب رنگ و سایز محصول %d تکراری یا ناسازگار است", i+1)
					}
					combinations[pair] = true
				}
				skus[sku], titles[title] = true, true
				if len(skus) > 1000 {
					return nil, nil, fmt.Errorf("حداکثر ۱۰۰۰ ردیف مجاز است")
				}
			}
			delete(images, "") // one optional shared primary image, in addition to model images
			if len(images) > 0 {
				return nil, nil, fmt.Errorf("تصویر به مدل همین محصول تعلق ندارد")
			}
		}
	} else if bundle.SchemaVersion != 1 || bundle.CreateOnly {
		return nil, []Issue{{Level: "error", Field: "schema_version", Message: "unsupported schema_version or create_only mode"}}, nil
	}
	records := make([]Record, 0)
	for index, item := range bundle.Brands {
		records = append(records, Record{Domain: "brands", Row: index + 1, Values: map[string]string{"external_id": item.ExternalID, "slug": item.Slug, "name": item.Name, "description": item.Description, "logo_url": item.LogoURL}})
	}
	for index, item := range bundle.Categories {
		active := "true"
		if item.IsActive != nil {
			active = strconv.FormatBool(*item.IsActive)
		}
		records = append(records, Record{Domain: "categories", Row: index + 1, Values: map[string]string{"external_id": item.ExternalID, "parent_external_id": item.ParentExternalID, "slug": item.Slug, "name": item.Name, "description": item.Description, "image_url": item.ImageURL, "position": strconv.Itoa(item.Position), "is_active": active, "is_featured": strconv.FormatBool(item.IsFeatured)}})
	}
	for index, item := range bundle.Attributes {
		records = append(records, Record{Domain: "attributes", Row: index + 1, Values: map[string]string{"external_id": item.ExternalID, "code": item.Code, "name": item.Name, "data_type": item.DataType, "unit": item.Unit, "is_filterable": strconv.FormatBool(item.IsFilterable), "is_variant_axis": strconv.FormatBool(item.IsVariantAxis), "position": strconv.Itoa(item.Position)}})
		for optionIndex, option := range item.Options {
			records = append(records, Record{Domain: "attribute_options", Row: optionIndex + 1, Values: map[string]string{"external_id": option.ExternalID, "attribute_external_id": item.ExternalID, "label": option.Label, "value": option.Value, "position": strconv.Itoa(option.Position)}})
		}
	}
	for index, item := range bundle.Products {
		state := item.State
		if state == "" {
			state = "draft"
		}
		values := map[string]string{"external_id": item.ExternalID, "slug": item.Slug, "name": item.Name, "model": item.Model, "brand_external_id": item.BrandExternalID, "primary_category_external_id": item.PrimaryCategoryExternalID, "category_external_ids": strings.Join(item.CategoryExternalIDs, ";"), "short_description": item.ShortDescription, "description": item.Description, "state": state}
		if item.PrimaryCategoryID != "" {
			if !bundle.CreateOnly {
				return nil, nil, fmt.Errorf("primary_category_id is only supported for new sheet products")
			}
			values["primary_category_id"] = item.PrimaryCategoryID
		}
		if len(item.Attributes) > 0 {
			encoded, _ := json.Marshal(item.Attributes)
			values["attributes_json"] = string(encoded)
		}
		productRow := index + 1
		if bundle.CreateOnly && item.Variants[0].SheetRow > 0 {
			productRow = item.Variants[0].SheetRow
		}
		records = append(records, Record{Domain: "products", Row: productRow, Values: values})
		for variantIndex, variant := range item.Variants {
			row := variantIndex + 1
			if bundle.CreateOnly {
				row = index + 1
				if variant.SheetRow > 0 {
					row = variant.SheetRow
				}
			}
			active := "true"
			if variant.IsActive != nil {
				active = strconv.FormatBool(*variant.IsActive)
			}
			optionJSON, _ := json.Marshal(variant.Options)
			weight, compare := "", ""
			if variant.WeightGrams != nil {
				weight = strconv.Itoa(*variant.WeightGrams)
			}
			if variant.CompareAtRial != nil {
				compare = strconv.FormatInt(*variant.CompareAtRial, 10)
			}
			records = append(records, Record{Domain: "variants", Row: row, Values: map[string]string{"product_external_id": item.ExternalID, "sku": variant.SKU, "title": variant.Title, "barcode": variant.Barcode, "is_active": active, "weight_grams": weight, "options_json": string(optionJSON)}})
			if bundle.CreateOnly {
				values := records[len(records)-1].Values
				values["sheet_color"], values["sheet_size"] = variant.Color, variant.Size
			}
			records = append(records, Record{Domain: "prices", Row: row, Values: map[string]string{"sku": variant.SKU, "price_rial": strconv.FormatInt(variant.PriceRial, 10), "compare_at_rial": compare}})
			records = append(records, Record{Domain: "inventory", Row: row, Values: map[string]string{"sku": variant.SKU, "on_hand": strconv.Itoa(variant.OnHand)}})
		}
		for mediaIndex, media := range item.Media {
			records = append(records, Record{Domain: "media", Row: mediaIndex + 1, Values: map[string]string{"product_external_id": item.ExternalID, "sku": media.SKU, "kind": media.Kind, "media_key": media.MediaKey, "alt": media.Alt, "mime_type": media.MIMEType, "position": strconv.Itoa(media.Position), "is_primary": strconv.FormatBool(media.IsPrimary)}})
		}
	}
	if bundle.CreateOnly {
		for i := range records {
			records[i].Values["create_only"] = "true"
		}
	}
	return sortRecords(records), []Issue{}, nil
}

type domainSpec struct {
	Required []string
	Allowed  []string
}

var csvSpecs = map[string]domainSpec{
	"brands":            {[]string{"external_id", "slug", "name"}, []string{"external_id", "slug", "name", "description", "logo_url"}},
	"categories":        {[]string{"external_id", "slug", "name"}, []string{"external_id", "parent_external_id", "slug", "name", "description", "image_url", "position", "is_active", "is_featured"}},
	"attributes":        {[]string{"external_id", "code", "name", "data_type"}, []string{"external_id", "code", "name", "data_type", "unit", "is_filterable", "is_variant_axis", "position"}},
	"attribute_options": {[]string{"external_id", "attribute_external_id", "label", "value"}, []string{"external_id", "attribute_external_id", "label", "value", "position"}},
	"products":          {[]string{"external_id", "slug", "name"}, []string{"external_id", "slug", "name", "model", "brand_external_id", "primary_category_external_id", "category_external_ids", "short_description", "description", "state", "attributes_json"}},
	"variants":          {[]string{"product_external_id", "sku", "title"}, []string{"product_external_id", "sku", "title", "barcode", "is_active", "weight_grams", "options_json"}},
	"prices":            {[]string{"sku", "price_rial"}, []string{"sku", "price_rial", "compare_at_rial"}},
	"inventory":         {[]string{"sku", "on_hand"}, []string{"sku", "on_hand"}},
	"media":             {[]string{"product_external_id", "kind", "media_key"}, []string{"product_external_id", "sku", "kind", "media_key", "alt", "mime_type", "position", "is_primary"}},
}

func ParseCSV(domain string, reader io.Reader) ([]Record, []Issue, error) {
	spec, ok := csvSpecs[domain]
	if !ok {
		return nil, nil, fmt.Errorf("unsupported CSV domain %q", domain)
	}
	csvReader := csv.NewReader(reader)
	csvReader.FieldsPerRecord = -1
	csvReader.ReuseRecord = false
	headers, err := csvReader.Read()
	if err != nil {
		return nil, nil, fmt.Errorf("read CSV header: %w", err)
	}
	if len(headers) > 0 {
		headers[0] = strings.TrimPrefix(headers[0], "\ufeff")
	}
	for index := range headers {
		headers[index] = strings.TrimSpace(strings.ToLower(headers[index]))
	}
	issues := []Issue{}
	headerSet := map[string]bool{}
	allowed := stringSet(spec.Allowed)
	for _, header := range headers {
		headerSet[header] = true
		if !allowed[header] {
			issues = append(issues, Issue{Level: "warning", Domain: domain, Row: 1, Field: header, Message: "unknown column ignored"})
		}
	}
	for _, required := range spec.Required {
		if !headerSet[required] {
			issues = append(issues, Issue{Level: "error", Domain: domain, Row: 1, Field: required, Message: "required column is missing"})
		}
	}
	if hasErrors(issues) {
		return nil, issues, nil
	}
	records := []Record{}
	rowNumber := 1
	for {
		row, readErr := csvReader.Read()
		if readErr == io.EOF {
			break
		}
		rowNumber++
		if readErr != nil {
			return nil, issues, fmt.Errorf("read CSV row %d: %w", rowNumber, readErr)
		}
		values := map[string]string{}
		for index, header := range headers {
			if allowed[header] && index < len(row) {
				values[header] = strings.TrimSpace(row[index])
			}
		}
		records = append(records, Record{Domain: domain, Row: rowNumber, Values: values})
	}
	return records, issues, nil
}

func sortRecords(records []Record) []Record {
	ordered := make([]Record, 0, len(records))
	for _, domain := range domainOrder {
		for _, record := range records {
			if record.Domain == domain {
				ordered = append(ordered, record)
			}
		}
	}
	return ordered
}

func stringSet(values []string) map[string]bool {
	result := make(map[string]bool, len(values))
	for _, value := range values {
		result[value] = true
	}
	return result
}

func hasErrors(issues []Issue) bool {
	for _, issue := range issues {
		if issue.Level == "error" {
			return true
		}
	}
	return false
}

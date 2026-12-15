package domain

type Money struct {
	Amount   int64  `json:"amount"`
	Currency string `json:"currency"`
}
type Specification struct {
	Code  string `json:"code,omitempty"`
	Name  string `json:"name"`
	Value string `json:"value"`
}
type ProductImage struct {
	URL           string `json:"url"`
	Alt           string `json:"alt"`
	Position      int    `json:"position"`
	Kind          string `json:"kind"`
	Primary       bool   `json:"primary"`
	VariantID     string `json:"variantId,omitempty"`
	OptionID      string `json:"optionId,omitempty"`
	AttributeName string `json:"attributeName,omitempty"`
	OptionLabel   string `json:"optionLabel,omitempty"`
}
type ProductCategory struct {
	ID         string `json:"id"`
	Slug       string `json:"slug"`
	Name       string `json:"name"`
	ParentSlug string `json:"parentSlug,omitempty"`
}
type ProductAttribute struct {
	Slug         string   `json:"slug"`
	Name         string   `json:"name"`
	Values       []string `json:"values"`
	ForVariation bool     `json:"forVariation"`
}
type ProductVariant struct {
	SaleStepGrams  int               `json:"saleStepGrams,omitempty"`
	ID             string            `json:"id"`
	SKU            string            `json:"sku"`
	Title          string            `json:"title"`
	Attributes     map[string]string `json:"attributes"`
	WeightGrams    int               `json:"weightGrams,omitempty"`
	AvailableUnits int               `json:"availableUnits"`
	Purchasable    bool              `json:"purchasable"`
	StockStatus    string            `json:"stockStatus"`
	Price          *Money            `json:"price"`
	RegularPrice   *Money            `json:"regularPrice,omitempty"`
	Image          string            `json:"image,omitempty"`
}
type ProductSEO struct {
	Robots       string `json:"robots,omitempty"`
	Title        string `json:"title,omitempty"`
	Description  string `json:"description,omitempty"`
	CanonicalURL string `json:"canonicalUrl,omitempty"`
	OGImage      string `json:"ogImage,omitempty"`
}
type ProductQuality struct {
	Score         int      `json:"score"`
	Status        string   `json:"status"`
	MissingFields []string `json:"missingFields"`
}
type ProductServiceInfo struct {
	WarrantyProvider string `json:"warranty_provider,omitempty"`
	WarrantyMonths   *int   `json:"warranty_months,omitempty"`
	Installation     string `json:"installation,omitempty"`
	BoxContents      string `json:"box_contents,omitempty"`
}
type Product struct {
	Kind             string              `json:"kind"`
	ServiceInfo      *ProductServiceInfo `json:"service_info,omitempty"`
	ID               string              `json:"id"`
	Slug             string              `json:"slug"`
	Name             string              `json:"name"`
	Category         string              `json:"category"`
	Image            string              `json:"image"`
	Model            string              `json:"model,omitempty"`
	Brand            string              `json:"brand,omitempty"`
	ShortDescription string              `json:"shortDescription,omitempty"`
	Description      string              `json:"description,omitempty"`
	Type             string              `json:"type"`
	SaleStatus       string              `json:"saleStatus"`
	StockStatus      string              `json:"stockStatus"`
	Purchasable      bool                `json:"purchasable"`
	Price            *Money              `json:"price"`
	Available        bool                `json:"available"`
	AvailableUnits   int                 `json:"availableUnits"`
	Specifications   []Specification     `json:"specifications,omitempty"`
	Images           []ProductImage      `json:"images,omitempty"`
	Categories       []ProductCategory   `json:"categories,omitempty"`
	Attributes       []ProductAttribute  `json:"attributes,omitempty"`
	Variants         []ProductVariant    `json:"variants,omitempty"`
	SEO              *ProductSEO         `json:"seo,omitempty"`
	Quality          *ProductQuality     `json:"quality,omitempty"`
}

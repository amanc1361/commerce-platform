// Package storefront defines the versioned, theme-independent page contract.
package storefront

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"
)

type Field struct {
	Fallback   bool     `json:"fallback,omitempty"`
	ItemFields []Field  `json:"item_fields,omitempty"`
	Key        string   `json:"key"`
	Label      string   `json:"label"`
	Type       string   `json:"type"`
	Required   bool     `json:"required,omitempty"`
	Options    []string `json:"options,omitempty"`
	Min        *int     `json:"min,omitempty"`
	Max        *int     `json:"max,omitempty"`
}
type Definition struct {
	Type        string   `json:"type"`
	Label       string   `json:"label"`
	Fields      []Field  `json:"fields"`
	Blocks      bool     `json:"blocks"`
	BlockImages bool     `json:"block_images,omitempty"`
	Kinds       []string `json:"kinds,omitempty"`
	Data        string   `json:"data,omitempty"`
}
type SEO struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	Noindex     bool   `json:"noindex,omitempty"`
}
type Block struct {
	Image string `json:"image,omitempty"`
	Href  string `json:"href,omitempty"`
	ID    string `json:"id"`
	Title string `json:"title"`
	Text  string `json:"text"`
}
type Section struct {
	ID       string            `json:"id"`
	Type     string            `json:"type"`
	Hidden   bool              `json:"hidden,omitempty"`
	Settings map[string]string `json:"settings"`
	Blocks   []Block           `json:"blocks,omitempty"`
}
type Document struct {
	Version      int       `json:"version"`
	Theme        string    `json:"theme"`
	ThemeVersion string    `json:"theme_version,omitempty"`
	SEO          SEO       `json:"seo"`
	Sections     []Section `json:"sections"`
}

func Definitions() []Definition {
	return []Definition{
		{Type: "hero", Label: "بنر معرفی", Fields: []Field{{Key: "title", Label: "عنوان", Type: "text"}, {Key: "text", Label: "توضیح", Type: "textarea"}, {Key: "image", Label: "تصویر", Type: "image"}, {Key: "label", Label: "متن دکمه", Type: "text"}, {Key: "href", Label: "نشانی دکمه", Type: "url"}}},
		{Type: "text", Label: "تصویر و متن", Fields: []Field{{Key: "title", Label: "عنوان", Type: "text"}, {Key: "text", Label: "متن", Type: "textarea"}, {Key: "image", Label: "تصویر", Type: "image"}}},
		{Type: "product-grid", Label: "فهرست محصولات", Data: "products", Fields: []Field{{Key: "title", Label: "عنوان", Type: "text"}, {Key: "category", Label: "شناسه دسته برای فیلتر", Type: "text"}, {Key: "limit", Label: "تعداد محصولات (۱ تا ۲۴)", Type: "number"}}},
		{Type: "product-main", Label: "اطلاعات و خرید محصول", Kinds: []string{"product"}, Fields: []Field{}},
		{Type: "specifications", Label: "مشخصات محصول", Kinds: []string{"product"}, Fields: []Field{{Key: "title", Label: "عنوان", Type: "text"}}},
		{Type: "features", Label: "مزیت‌ها", Fields: []Field{{Key: "title", Label: "عنوان", Type: "text"}}, Blocks: true},
		{Type: "faq", Label: "پرسش‌های متداول", Fields: []Field{{Key: "title", Label: "عنوان", Type: "text"}}, Blocks: true},
	}
}

var identifier = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,80}$`)
var bindingTypes = map[string]string{
	"store.name": "text", "store.seo_description": "text", "store.logo_url": "image",
	"product.name": "text", "product.description": "text", "product.shortDescription": "text",
	"product.brand": "text", "product.priceToman": "text", "product.image": "image",
	"category.name": "text", "category.description": "text",
}

func validBinding(kind, fieldType, binding string) bool {
	if fieldType == "textarea" {
		fieldType = "text"
	}
	format, ok := bindingTypes[binding]
	return ok && format == fieldType && (strings.HasPrefix(binding, "store.") || strings.HasPrefix(binding, kind+"."))
}

func ValidKey(key string) bool { return identifier.MatchString(key) }
func ValidKind(kind string) bool {
	return kind == "home" || kind == "product" || kind == "category" || kind == "page"
}
func SafeURL(value string) bool {
	if value == "" {
		return true
	}
	if strings.ContainsAny(value, "\\\r\n\t") {
		return false
	}
	u, e := url.Parse(value)
	if e != nil || u.User != nil {
		return false
	}
	return (u.Scheme == "https" && u.Hostname() != "") || (u.Scheme == "" && u.Host == "" && strings.HasPrefix(value, "/") && !strings.HasPrefix(value, "//"))
}
func (d Document) Validate(kind string) error {
	if d.Theme != "reference" && d.Theme != "classic" {
		return fmt.Errorf("theme must be registered")
	}
	return d.ValidateWith(kind, Definitions())
}
func (d Document) ValidateWith(kind string, definitions []Definition) error {
	if !ValidKind(kind) || d.Version != 1 || !ValidKey(d.Theme) || len(d.Sections) == 0 || len(d.Sections) > 40 || len([]rune(d.SEO.Title)) > 180 || len([]rune(d.SEO.Description)) > 400 {
		return fmt.Errorf("invalid document or version")
	}
	defs := map[string]Definition{}
	for _, def := range definitions {
		defs[def.Type] = def
	}
	seen := map[string]bool{}
	main := 0
	for _, s := range d.Sections {
		def, ok := defs[s.Type]
		if !ok || !ValidKey(s.ID) || seen[s.ID] || s.Settings == nil || len(s.Blocks) > 30 || !def.Blocks && len(s.Blocks) > 0 {
			return fmt.Errorf("invalid section")
		}
		seen[s.ID] = true
		if len(def.Kinds) > 0 && !contains(def.Kinds, kind) {
			return fmt.Errorf("section is unavailable for this page kind")
		}
		if s.Type == "product-main" {
			if kind != "product" {
				return fmt.Errorf("product section requires product template")
			}
			if !s.Hidden {
				main++
			}
		}
		if s.Type == "specifications" && kind != "product" {
			return fmt.Errorf("specifications require product template")
		}
		allowed := map[string]Field{}
		for _, f := range def.Fields {
			allowed[f.Key] = f
		}
		for _, f := range def.Fields {
			if f.Required && strings.TrimSpace(s.Settings[f.Key]) == "" {
				return fmt.Errorf("required setting is missing")
			}
		}
		for k, v := range s.Settings {
			f, ok := allowed[k]
			if !ok || len([]rune(v)) > 12000 {
				return fmt.Errorf("invalid setting")
			}
			if f.Type == "list" {
				if err := validateContentList(v, kind, f); err != nil {
					return err
				}
				continue
			}
			if strings.Contains(v, "{{") {
				binding := strings.TrimSuffix(strings.TrimPrefix(v, "{{"), "}}")
				if v != "{{"+binding+"}}" || !validBinding(kind, f.Type, binding) {
					return fmt.Errorf("invalid dynamic source")
				}
			} else if (f.Type == "url" || f.Type == "image") && !SafeURL(v) {
				return fmt.Errorf("invalid URL")
			}
			if f.Type == "select" && v != "" && !contains(f.Options, v) {
				return fmt.Errorf("invalid option")
			}
			if f.Type == "checkbox" && v != "" && v != "true" && v != "false" {
				return fmt.Errorf("invalid checkbox")
			}
			if f.Type == "number" && v != "" {
				var n int
				minimum, maximum := 0, 1000000
				if f.Min != nil {
					minimum = *f.Min
				}
				if f.Max != nil {
					maximum = *f.Max
				}
				if s.Type == "product-grid" && k == "limit" {
					minimum = 1
					maximum = 24
				}
				if _, e := fmt.Sscanf(v, "%d", &n); e != nil || n < minimum || n > maximum || fmt.Sprint(n) != v {
					return fmt.Errorf("invalid product count")
				}
			}
		}
		ids := map[string]bool{}
		for _, b := range s.Blocks {
			if !ValidKey(b.ID) || ids[b.ID] || len([]rune(b.Title)) > 300 || len([]rune(b.Text)) > 4000 {
				return fmt.Errorf("invalid block")
			}
			if def.BlockImages {
				if b.Image == "" || len(b.Image) > 4096 || len(b.Href) > 4096 || !SafeURL(b.Image) || !SafeURL(b.Href) || strings.Contains(b.Image+b.Href, "{{") {
					return fmt.Errorf("تصویر یا لینک اسلاید %s معتبر نیست", b.ID)
				}
			} else if b.Image != "" || b.Href != "" {
				return fmt.Errorf("این بخش از اسلاید تصویری پشتیبانی نمی‌کند")
			}
			ids[b.ID] = true
		}
	}
	if kind == "product" && main != 1 {
		return fmt.Errorf("product template needs exactly one visible purchase section")
	}
	return nil
}

func contains(items []string, value string) bool {
	for _, item := range items {
		if item == value {
			return true
		}
	}
	return false
}

// SameContentStructure keeps layout and dynamic data bindings owned by the theme.
// Repeated blocks are content entries (FAQ, features), so their count can change.
func SameContentStructure(current, next Document) bool {
	return SameContentStructureWith(current, next, nil)
}

func SameContentStructureWith(current, next Document, definitions []Definition) bool {
	lists := map[string]map[string]bool{}
	for _, definition := range definitions {
		fields := map[string]bool{}
		for _, field := range definition.Fields {
			if field.Type == "list" {
				fields[field.Key] = true
			}
		}
		lists[definition.Type] = fields
	}
	if current.Version != next.Version || current.Theme != next.Theme ||
		current.ThemeVersion != next.ThemeVersion || len(current.Sections) != len(next.Sections) {
		return false
	}
	for i, section := range current.Sections {
		other := next.Sections[i]
		if section.ID != other.ID || section.Type != other.Type || section.Hidden != other.Hidden {
			return false
		}
		checked := map[string]bool{}
		for key := range lists[section.Type] {
			if !sameListSources(section.Settings[key], other.Settings[key]) {
				return false
			}
			checked[key] = true
		}
		for key, value := range section.Settings {
			if checked[key] {
				continue
			}
			if strings.Contains(value, "{{") && other.Settings[key] != value {
				return false
			}
		}
		for key, value := range other.Settings {
			if checked[key] {
				continue
			}
			if strings.Contains(value, "{{") && section.Settings[key] != value {
				return false
			}
		}
	}
	return true
}

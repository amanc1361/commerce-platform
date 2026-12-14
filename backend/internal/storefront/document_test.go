package storefront

import (
	"encoding/json"
	"testing"
)

func TestDocumentRejectsInvalidAndUnsafeSections(t *testing.T) {
	good := Document{Version: 1, Theme: "reference", Sections: []Section{{ID: "main", Type: "product-main", Settings: map[string]string{}}}}
	if e := good.Validate("product"); e != nil {
		t.Fatal(e)
	}
	for name, mutate := range map[string]func(*Document){
		"missing purchase": func(d *Document) { d.Sections[0].Hidden = true },
		"unknown type":     func(d *Document) { d.Sections[0].Type = "javascript" },
		"duplicate id":     func(d *Document) { d.Sections = append(d.Sections, d.Sections[0]) },
		"future version":   func(d *Document) { d.Version = 2 },
		"unknown theme":    func(d *Document) { d.Theme = "remote-code" },
		"unsafe href": func(d *Document) {
			d.Sections = append(d.Sections, Section{ID: "banner", Type: "hero", Settings: map[string]string{"href": "javascript:alert(1)"}})
		},
		"invalid binding": func(d *Document) {
			d.Sections = append(d.Sections, Section{ID: "text", Type: "text", Settings: map[string]string{"text": "{{customer.phone}}"}})
		},
	} {
		t.Run(name, func(t *testing.T) {
			raw, _ := json.Marshal(good)
			var d Document
			json.Unmarshal(raw, &d)
			mutate(&d)
			if d.Validate("product") == nil {
				t.Fatal("invalid document accepted")
			}
		})
	}
}

func TestBindingPageAndFieldTypes(t *testing.T) {
	for _, tc := range []struct {
		kind, key, source string
		valid             bool
	}{
		{"product", "title", "product.priceToman", true},
		{"product", "text", "product.priceToman", true},
		{"product", "image", "product.image", true},
		{"page", "image", "store.logo_url", true},
		{"category", "title", "category.name", true},
		{"product", "image", "product.priceToman", false},
		{"product", "title", "product.image", false},
		{"product", "href", "product.name", false},
		{"product", "title", "category.name", false},
		{"home", "text", "product.priceToman", false},
		{"home", "image", "store.name", false},
		{"home", "text", "store.logo_url", false},
	} {
		doc := Document{Version: 1, Theme: "reference", Sections: []Section{{ID: "intro", Type: "hero", Settings: map[string]string{tc.key: "{{" + tc.source + "}}"}}}}
		if tc.kind == "product" {
			doc.Sections = append(doc.Sections, Section{ID: "buy", Type: "product-main", Settings: map[string]string{}})
		}
		if err := doc.Validate(tc.kind); (err == nil) != tc.valid {
			t.Errorf("%+v: %v", tc, err)
		}
	}
}

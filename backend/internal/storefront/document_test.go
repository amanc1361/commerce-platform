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

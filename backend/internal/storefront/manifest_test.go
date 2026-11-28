package storefront

import "testing"

func TestCustomManifestFieldContract(t *testing.T) {
	low, high := 2, 8
	manifest := Manifest{ID: "studio", Version: "1.2.0", Label: "Studio", ContractVersion: 1, Inherits: "commerce:v1", Sections: []Definition{{Type: "size-guide", Label: "Sizes", Kinds: []string{"product"}, Fields: []Field{{Key: "title", Label: "Title", Type: "text", Required: true}, {Key: "unit", Label: "Unit", Type: "select", Options: []string{"cm", "inch"}}, {Key: "columns", Label: "Columns", Type: "number", Min: &low, Max: &high}, {Key: "notice", Label: "Notice", Type: "checkbox"}}}}}
	if e := manifest.Validate(); e != nil {
		t.Fatal(e)
	}
	doc := Document{Version: 1, Theme: "studio", Sections: []Section{{ID: "main", Type: "product-main", Settings: map[string]string{}}, {ID: "sizes", Type: "size-guide", Settings: map[string]string{"title": "Sizes", "unit": "cm", "columns": "3", "notice": "true"}}}}
	if e := doc.ValidateWith("product", manifest.Definitions()); e != nil {
		t.Fatal(e)
	}
	for key, bad := range map[string]string{"title": "", "unit": "meter", "columns": "9", "notice": "yes", "unknown": "anything"} {
		old, exists := doc.Sections[1].Settings[key]
		doc.Sections[1].Settings[key] = bad
		if e := doc.ValidateWith("product", manifest.Definitions()); e == nil {
			t.Errorf("accepted invalid %s=%s", key, bad)
		}
		if exists {
			doc.Sections[1].Settings[key] = old
		} else {
			delete(doc.Sections[1].Settings, key)
		}
	}
	doc.Sections = doc.Sections[1:]
	if e := doc.ValidateWith("home", manifest.Definitions()); e == nil {
		t.Fatal("accepted product-only section on home")
	}
	manifest.Sections[0].Type = "hero"
	if e := manifest.Validate(); e == nil {
		t.Fatal("accepted override of inherited section")
	}
}

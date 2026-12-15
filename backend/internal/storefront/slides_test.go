package storefront

import "testing"

func TestCustomSlides(t *testing.T) {
	def := Definition{Type: "gallery", Label: "Gallery", Fields: []Field{}, Blocks: true, BlockImages: true}
	m := Manifest{ID: "custom", Version: "2.0.0", ContractVersion: 1, Label: "Shop", Sections: []Definition{def}, Inherits: "commerce:v1"}
	if err := m.Validate(); err != nil {
		t.Fatal(err)
	}
	slide := Block{ID: "first", Title: "Sale", Image: "/media/sale.webp", Href: "/products"}
	old := Document{Version: 1, Theme: "custom", ThemeVersion: "1.0.0", Sections: []Section{{ID: "old", Type: "gallery", Settings: map[string]string{}, Blocks: []Block{slide}}}}
	target := PageDefinition{Kind: "home", SectionMap: map[string]string{"old": "next"}, Document: Document{Version: 1, Theme: m.ID, ThemeVersion: m.Version, Sections: []Section{{ID: "next", Type: "gallery", Settings: map[string]string{}}}}}
	got, err := MigratePage(old, target, m)
	if err != nil || len(got.Sections[0].Blocks) != 1 || got.Sections[0].Blocks[0] != slide {
		t.Fatal(got, err)
	}
	target.Document.Sections[0].Type = "faq"
	if _, err = MigratePage(old, target, m); err == nil {
		t.Fatal("image list transferred into text list")
	}
	for _, invalid := range []Block{{ID: "a"}, {ID: "b", Image: "//example.org"}, {ID: "c", Image: "/photo", Href: "javascript:void(0)"}, {ID: "d", Image: "/photo", Href: "/{{data}}"}} {
		old.Sections[0].Blocks[0] = invalid
		if old.ValidateWith("home", m.Definitions()) == nil {
			t.Fatal(invalid)
		}
	}
	m.Sections[0].Blocks = false
	if m.Validate() == nil {
		t.Fatal("block_images requires blocks")
	}
}

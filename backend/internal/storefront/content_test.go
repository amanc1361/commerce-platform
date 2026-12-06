package storefront

import (
	"encoding/json"
	"testing"
)

func TestContentStructure(t *testing.T) {
	original := Document{Version: 1, Theme: "studio", ThemeVersion: "1.0.0", Sections: []Section{
		{ID: "intro", Type: "hero", Settings: map[string]string{"title": "old", "image": "{{product.image}}"}},
		{ID: "faq", Type: "faq", Settings: map[string]string{}, Blocks: []Block{{ID: "first", Title: "question"}}},
	}}
	tests := []struct {
		name    string
		allowed bool
		edit    func(*Document)
	}{
		{"content and SEO", true, func(d *Document) { d.Sections[0].Settings["title"] = "new"; d.SEO.Title = "SEO" }},
		{"repeated content", true, func(d *Document) { d.Sections[1].Blocks = append(d.Sections[1].Blocks, Block{ID: "second"}) }},
		{"theme", false, func(d *Document) { d.Theme = "other" }},
		{"theme version", false, func(d *Document) { d.ThemeVersion = "2.0.0" }},
		{"document version", false, func(d *Document) { d.Version = 2 }},
		{"reorder", false, func(d *Document) { d.Sections[0], d.Sections[1] = d.Sections[1], d.Sections[0] }},
		{"remove", false, func(d *Document) { d.Sections = d.Sections[:1] }},
		{"add", false, func(d *Document) { d.Sections = append(d.Sections, Section{ID: "extra"}) }},
		{"identity", false, func(d *Document) { d.Sections[0].ID = "new" }},
		{"type", false, func(d *Document) { d.Sections[0].Type = "text" }},
		{"visibility", false, func(d *Document) { d.Sections[0].Hidden = true }},
		{"unbind", false, func(d *Document) { delete(d.Sections[0].Settings, "image") }},
		{"replace binding", false, func(d *Document) { d.Sections[0].Settings["image"] = "/media/image.webp" }},
		{"new binding", false, func(d *Document) { d.Sections[0].Settings["title"] = "{{product.name}}" }},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			raw, _ := json.Marshal(original)
			var next Document
			_ = json.Unmarshal(raw, &next)
			tt.edit(&next)
			if got := SameContentStructure(original, next); got != tt.allowed {
				t.Fatalf("allowed=%v want %v", got, tt.allowed)
			}
		})
	}
}

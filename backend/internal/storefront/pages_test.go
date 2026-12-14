package storefront

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestPageContentMigration(t *testing.T) {
	m := Manifest{ID: "shop", Version: "2.0.0", ContractVersion: 1, Label: "Shop", Inherits: "commerce:v1"}
	old := Document{Version: 1, Theme: "shop", ThemeVersion: "1.0.0", SEO: SEO{Title: "Merchant SEO"}, Sections: []Section{{ID: "old", Type: "text", Settings: map[string]string{"title": "Merchant title", "text": "Merchant copy", "image": "/media/merchant.webp"}}}}
	p := PageDefinition{Kind: "page", Key: "about", Name: "About", SectionMap: map[string]string{"old": "new"}, Document: Document{Version: 1, Theme: "shop", ThemeVersion: "2.0.0", SEO: SEO{}, Sections: []Section{{ID: "new", Type: "text", Settings: map[string]string{"title": "Designer title", "text": "Default", "image": "/assets/default.webp"}}, {ID: "extra", Type: "faq", Settings: map[string]string{}}}}}
	if err := ValidatePages([]PageDefinition{p}, m); err != nil {
		t.Fatal(err)
	}
	before, _ := json.Marshal(old)
	next, err := MigratePage(old, p, m)
	if err != nil {
		t.Fatal(err)
	}
	if next.ThemeVersion != "2.0.0" || next.SEO.Title != "Merchant SEO" || next.Sections[0].Settings["title"] != "Merchant title" || next.Sections[0].Settings["image"] != "/media/merchant.webp" || len(next.Sections) != 2 {
		t.Fatalf("content was not retained: %+v", next)
	}
	after, _ := json.Marshal(old)
	if string(before) != string(after) {
		t.Fatal("source document mutated")
	}
	delete(p.SectionMap, "old")
	if _, err = MigratePage(old, p, m); err == nil || !strings.Contains(err.Error(), "مقصد") {
		t.Fatal("unmapped content must block migration")
	}
}
func TestPageFieldMigrationAndConflicts(t *testing.T) {
	m := Manifest{ID: "shop", Version: "2.0.0", ContractVersion: 1, Label: "Shop", Sections: []Definition{{Type: "copy", Label: "Copy", Fields: []Field{{Key: "heading", Label: "Heading", Type: "text"}}, Blocks: true}}}
	old := Document{Version: 1, Theme: "shop", Sections: []Section{{ID: "copy", Type: "text", Settings: map[string]string{"title": "Saved"}}}}
	p := PageDefinition{Kind: "page", Key: "guide", Name: "Guide", FieldMap: []FieldMapping{{FromSection: "copy", FromField: "title", ToSection: "copy", ToField: "heading"}}, Document: Document{Version: 1, Theme: "shop", ThemeVersion: "2.0.0", SEO: SEO{}, Sections: []Section{{ID: "copy", Type: "copy", Settings: map[string]string{}}}}}
	if err := ValidatePages([]PageDefinition{p}, m); err != nil {
		t.Fatal(err)
	}
	next, err := MigratePage(old, p, m)
	if err != nil || next.Sections[0].Settings["heading"] != "Saved" {
		t.Fatal(next, err)
	}
	old.Sections[0].Blocks = []Block{{ID: "q", Title: "Question", Text: "Answer"}}
	if _, err = MigratePage(old, p, m); err == nil {
		t.Fatal("blocks require an explicit destination")
	}
	p.SectionMap = map[string]string{"copy": "copy"}
	next, err = MigratePage(old, p, m)
	if err != nil || len(next.Sections[0].Blocks) != 1 {
		t.Fatal(next, err)
	}
	p.FieldMap = append(p.FieldMap, p.FieldMap[0])
	if ValidatePages([]PageDefinition{p}, m) == nil {
		t.Fatal("duplicate destination accepted")
	}
}

func TestRealThemePageContract(t *testing.T) {
	file := os.Getenv("THEME_PAGE_FIXTURE")
	if file == "" {
		t.Skip("requires a real external theme fixture")
	}
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Manifest Manifest         `json:"manifest"`
		Pages    []PageDefinition `json:"pageDefinitions"`
	}
	if err = json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}
	if err = fixture.Manifest.Validate(); err != nil {
		t.Fatal(err)
	}
	if err = ValidatePages(fixture.Pages, fixture.Manifest); err != nil {
		t.Fatal(err)
	}
	if len(fixture.Pages) < 4 {
		t.Fatal("expected default and content pages from real template")
	}
	for _, p := range fixture.Pages {
		t.Run(p.Kind+"/"+p.Key, func(t *testing.T) {
			old := p.Document
			old.ThemeVersion = "1.0.0"
			old.SEO = SEO{Title: "Merchant SEO"}
			next, err := MigratePage(old, p, fixture.Manifest)
			if err != nil {
				t.Fatal(err)
			}
			if next.SEO.Title != "Merchant SEO" {
				t.Fatal("SEO lost")
			}
		})
	}
}

func TestMigrationPreservesClearedRepeatedContent(t *testing.T) {
	m := Manifest{ID: "shop", Version: "2.0.0", ContractVersion: 1, Label: "Shop", Inherits: "commerce:v1"}
	old := Document{Version: 1, Theme: "shop", Sections: []Section{{ID: "faq", Type: "faq", Settings: map[string]string{}, Blocks: []Block{}}}}
	p := PageDefinition{Kind: "page", Key: "faq", Name: "FAQ", Document: Document{Version: 1, Theme: "shop", ThemeVersion: "2.0.0", Sections: []Section{{ID: "faq", Type: "faq", Settings: map[string]string{}, Blocks: []Block{{ID: "default", Title: "Designer sample"}}}}}}
	next, err := MigratePage(old, p, m)
	if err != nil {
		t.Fatal(err)
	}
	if len(next.Sections[0].Blocks) != 0 {
		t.Fatal("cleared merchant entries replaced by theme defaults")
	}
}

func TestMigrationUsesUpdatedSourcesWithoutLosingMerchantValues(t *testing.T) {
	m := Manifest{ID: "shop", Version: "2.0.0", ContractVersion: 1, Label: "Shop", Inherits: "commerce:v1"}
	old := Document{Version: 1, Theme: "shop", Sections: []Section{{ID: "intro", Type: "hero", Settings: map[string]string{"title": "{{store.name}}", "image": "{{store.logo_url}}", "text": ""}}}}
	p := PageDefinition{Kind: "home", Key: "default", Name: "Home", Document: Document{Version: 1, Theme: "shop", ThemeVersion: m.Version, Sections: []Section{{ID: "intro", Type: "hero", Settings: map[string]string{"title": "{{store.seo_description}}", "image": "/new.png", "text": "{{store.name}}"}}}}}
	migrated, err := MigratePage(old, p, m)
	if err != nil {
		t.Fatal(err)
	}
	settings := migrated.Sections[0].Settings
	if settings["title"] != "{{store.seo_description}}" || settings["image"] != "/new.png" || settings["text"] != "{{store.name}}" {
		t.Fatalf("stale source: %+v", settings)
	}
	old.Sections[0].Settings["text"] = "فروشگاه من"
	if _, err = MigratePage(old, p, m); err == nil || !strings.Contains(err.Error(), "intro.text") {
		t.Fatal("unmapped merchant content must not get lost")
	}
	p.FieldMap = []FieldMapping{{FromSection: "intro", FromField: "text", ToSection: "intro", ToField: "label"}}
	migrated, err = MigratePage(old, p, m)
	if err != nil || migrated.Sections[0].Settings["label"] != "فروشگاه من" || migrated.Sections[0].Settings["text"] != "{{store.name}}" {
		t.Fatalf("remapping failed: %v %+v", err, migrated)
	}
}

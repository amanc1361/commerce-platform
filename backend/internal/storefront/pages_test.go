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

func TestPageScope(t *testing.T) {
	pages := []PageDefinition{{Kind: "page", Key: "about"}}
	for _, tc := range []struct{ kind, key, want string }{
		{"home", "default", "home"}, {"product", "boots", "uuid"}, {"page", "default", "uuid"}, {"page", "about", "page:about"},
	} {
		if got := PageScope(pages, "uuid", tc.kind, tc.key); got != tc.want {
			t.Errorf("%s/%s got %s", tc.kind, tc.key, got)
		}
	}
}

// Generated by scripts/test-studio-transfer.mjs from an actual saved studio mapping.
func TestStudioTransferContract(t *testing.T) {
	file := os.Getenv("THEME_TRANSFER_FIXTURE")
	if file == "" {
		t.Skip("requires saved Studio transfer fixture")
	}
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Manifest Manifest
		Home     PageDefinition
		Previous Document
	}
	if err = json.Unmarshal(data, &fixture); err != nil {
		t.Fatal(err)
	}
	if err = fixture.Manifest.Validate(); err != nil {
		t.Fatal(err)
	}
	if err = ValidatePages([]PageDefinition{fixture.Home}, fixture.Manifest); err != nil {
		t.Fatal(err)
	}
	for _, state := range []string{"draft", "published"} {
		t.Run(state, func(t *testing.T) {
			old := fixture.Previous
			old.Sections = append([]Section(nil), fixture.Previous.Sections...)
			old.SEO.Title = state
			old.Sections[0].Settings = map[string]string{"photo": "/media/" + state + ".webp", "cta": "button " + state, "copy": "body " + state}
			next, err := MigratePage(old, fixture.Home, fixture.Manifest)
			if err != nil {
				t.Fatal(err)
			}
			got := next.Sections[0].Settings
			if _, ok := fixture.Home.SectionMap["oldFaq"]; ok {
				list := next.Sections[len(next.Sections)-1].Blocks
				if len(list) != 2 || list[0].ID != "q2" || list[1].ID != "q1" || list[0].Title != "ارسال" || list[1].Text != "پاسخ اول" {
					t.Fatal(list)
				}
				old.Sections[1].Blocks = nil
				empty, err := MigratePage(old, fixture.Home, fixture.Manifest)
				if err != nil || len(empty.Sections[len(empty.Sections)-1].Blocks) != 0 {
					t.Fatal("deleted list reappeared", err)
				}
			}
			if next.SEO.Title != state || got["image"] != "/media/"+state+".webp" || got["label"] != "button "+state || got["text"] != "body "+state || got["title"] != "{{store.name}}" {
				t.Fatal(next)
			}
		})
	}
}

package httpapi

import (
	"archive/zip"
	"bytes"
	"commerce-platform/backend/internal/storefront"
	"encoding/json"
	"strings"
	"testing"
)

func TestThemeArchivePages(t *testing.T) {
	m := storefront.Manifest{ID: "shop", Version: "2.0.0", Label: "Shop", ContractVersion: 1, Inherits: "commerce:v1", Sections: []storefront.Definition{}}
	p := themePackage{Format: 1, ID: m.ID, Version: m.Version, Label: m.Label, Contract: 1, Image: "registry.example.com/shop:2.0.0", Digest: "sha256:" + strings.Repeat("a", 64), Platform: "linux/amd64", ManifestPath: "/api/commerce/manifest"}
	doc := storefront.Document{Version: 1, Theme: m.ID, ThemeVersion: m.Version, SEO: storefront.SEO{}, Sections: []storefront.Section{{ID: "copy", Type: "text", Settings: map[string]string{"title": "About"}}}}
	pages := []storefront.PageDefinition{{Kind: "page", Key: "about", Name: "About", Document: doc}}
	archive := func(definitions any, include bool) []byte {
		var b bytes.Buffer
		w := zip.NewWriter(&b)
		entries := map[string]any{"commerce-theme.json": p, "manifest.json": m}
		if include {
			entries["page-definitions.json"] = definitions
		}
		for name, value := range entries {
			f, _ := w.Create(name)
			raw, _ := json.Marshal(value)
			_, _ = f.Write(raw)
		}
		f, _ := w.Create("preview.webp")
		_, _ = f.Write([]byte("RIFF0000WEBP"))
		f, _ = w.Create("README.md")
		_, _ = f.Write([]byte("Theme"))
		_ = w.Close()
		return b.Bytes()
	}
	parsed, _, err := parseThemeArchive(archive(pages, true))
	if err != nil || len(parsed.Pages) != 1 {
		t.Fatal(parsed, err)
	}
	_, _, err = parseThemeArchive(archive(nil, false))
	if err != nil {
		t.Fatal("legacy package rejected", err)
	}
	pages[0].Document.ThemeVersion = "1.0.0"
	if _, _, err = parseThemeArchive(archive(pages, true)); err == nil {
		t.Fatal("mismatched page version accepted")
	}
	for version, want := range map[string]bool{"0.2.0": false, "0.3.0": true, "0.10.0": true, "1.0.0": true, "garbage": false} {
		if supportsPageDefinitions(version) != want {
			t.Fatal(version)
		}
	}
}

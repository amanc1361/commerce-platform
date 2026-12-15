package main

import (
	"bytes"
	"commerce-platform/backend/internal/storefront"
	"encoding/base64"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
)

func TestThemeImageTransfer(t *testing.T) {
	previous := run
	defer func() { run = previous }()
	reads := 0
	run = func(args ...string) (string, error) {
		if args[0] != "exec" || args[1] != "original" || args[5] != "/cover.png" {
			t.Fatalf("unexpected read %v", args)
		}
		reads++
		return base64.StdEncoding.EncodeToString([]byte("original")), nil
	}
	tr := newImageTransfer("preview")
	tr.source = "original"
	tr.save = func(data []byte) (string, error) {
		if string(data) != "original" {
			t.Fatal("incorrect file")
		}
		return "/media/theme-images/cover.png", nil
	}
	for _, raw := range []string{"//host/image.png", "/a/../secret.png", "/%2e%2e/key.png", "/.private/file.png", "/image%5Cfile.png"} {
		if _, err := tr.preserve(raw, true); err == nil {
			t.Fatalf("invalid path accepted: %s", raw)
		}
	}
	for _, raw := range []string{"/media/photo.png", "https://example.test/cover.png", "{{product.image}}", ""} {
		if got, err := tr.preserve(raw, true); err != nil || got != raw {
			t.Fatal(got, err)
		}
	}
	doc := storefront.Document{Theme: "reference", Sections: []storefront.Section{
		{Type: "hero", Settings: map[string]string{"image": "/cover.png?v=2", "href": "/cover.png"}},
		{Type: "text", Settings: map[string]string{"image": "/cover.png", "text": "/cover.png"}},
	}}
	if err := tr.document(nil, &doc, true); err != nil {
		t.Fatal(err)
	}
	gallery := storefront.Document{Sections: []storefront.Section{{Type: "slides", Blocks: []storefront.Block{{Image: "/cover.png", Href: "/cover.png"}, {Image: "/media/keep.png"}}}}}
	manifest := storefront.Manifest{Sections: []storefront.Definition{{Type: "slides", Blocks: true, BlockImages: true}}}
	if err := tr.transferSections(&gallery, manifest, true); err != nil {
		t.Fatal(err)
	}
	slides := gallery.Sections[0].Blocks
	if slides[0].Image != "/media/theme-images/cover.png" || slides[0].Href != "/cover.png" || slides[1].Image != "/media/keep.png" {
		t.Fatal(slides)
	}
	if reads != 1 || doc.Sections[0].Settings["href"] != "/cover.png" || doc.Sections[1].Settings["text"] != "/cover.png" {
		t.Fatal(reads, doc)
	}
	for _, s := range doc.Sections {
		if s.Settings["image"] != "/media/theme-images/cover.png" {
			t.Fatal(s)
		}
	}
}

// Opt-in Docker fixture: two independent storefronts must serve different
// images at /studio-test.png and share one backend via their /media proxy.
func TestThemeImageDocker(t *testing.T) {
	dir := os.Getenv("THEME_IMAGE_TEST_DIR")
	if dir == "" {
		t.Skip("requires disposable two-storefront Docker fixture")
	}
	t.Chdir(dir)
	get := func(url string) []byte {
		t.Helper()
		res, err := httpClient.Get(url)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != http.StatusOK {
			t.Fatal(url, res.Status)
		}
		data, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	old := "http://127.0.0.1:45972"
	next := "http://127.0.0.1:45973"
	name := "/studio-test.png"
	original := get(old + name)
	if !strings.HasPrefix(http.DetectContentType(original), "image/") || bytes.Equal(original, get(next+name)) {
		t.Fatal("invalid fixture")
	}
	candidateID, err := compose("ps", "-q", "candidate")
	if err != nil || candidateID == "" {
		t.Fatal("no candidate")
	}
	preview := newImageTransfer("")
	target, err := preview.preserve(name, true)
	if err != nil || !savedImage.MatchString(target) {
		t.Fatal(target, err)
	}
	if _, err = preview.preserve("/assets/commerce-mark.svg", true); err != nil {
		t.Fatal(err)
	}
	if err = preview.verifyDeferred(candidateID); err != nil {
		t.Fatal(err)
	}
	activation := newImageTransfer(candidateID)
	again, err := activation.preserve(name, true)
	if err != nil || again != target {
		t.Fatal(again, err)
	}
	if _, err = activation.preserve(name, false); err == nil {
		t.Fatal("unselected collision missed")
	}
	if _, err = activation.preserve("/file-not-present.png", true); err == nil {
		t.Fatal("missing image ignored")
	}
	for _, base := range []string{old, next, "http://127.0.0.1:45970"} {
		if !bytes.Equal(get(base+target), original) {
			t.Fatal("different image", base)
		}
	}
	t.Log("verified original bytes", len(original), target)
}

package httpapi

import "testing"

func TestValidContentSlug(t *testing.T) {
	for _, value := range []string{"راهنمای-خرید", "about-us", "صفحه_جدید"} {
		if !validContentSlug(value) {
			t.Fatalf("expected valid slug %q", value)
		}
	}
	for _, value := range []string{"", "a/b", "page?draft=1", "#fragment"} {
		if validContentSlug(value) {
			t.Fatalf("expected invalid slug %q", value)
		}
	}
}

func TestValidLocalPath(t *testing.T) {
	for _, value := range []string{"/old-page", "/product/legacy"} {
		if !validLocalPath(value) {
			t.Fatalf("expected valid path %q", value)
		}
	}
	for _, value := range []string{"old-page", "//example.com", "/line\nbreak"} {
		if validLocalPath(value) {
			t.Fatalf("expected invalid path %q", value)
		}
	}
}

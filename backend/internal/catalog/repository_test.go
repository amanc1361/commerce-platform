package catalog

import "testing"

func TestCatalogSortOrderSupportsCanonicalAndLegacyValues(t *testing.T) {
	tests := map[string]string{
		"newest":     "p.published_at DESC NULLS LAST,p.created_at DESC",
		"unknown":    "p.published_at DESC NULLS LAST,p.created_at DESC",
		"price_asc":  "listing.min_price_rial ASC NULLS LAST",
		"price-asc":  "listing.min_price_rial ASC NULLS LAST",
		"price_desc": "listing.min_price_rial DESC NULLS LAST",
		"name":       "p.name ASC",
	}
	for input, want := range tests {
		if got := catalogSortOrder(input); got != want {
			t.Fatalf("catalogSortOrder(%q) = %q, want %q", input, got, want)
		}
	}
}

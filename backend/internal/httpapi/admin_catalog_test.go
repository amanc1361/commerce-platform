package httpapi

import "testing"

func TestAdminVariantValidation(t *testing.T) {
	valid := adminVariantBody{SKU: " SKU-1 ", Title: "", PriceRial: 100, OnHand: 2, IsActive: true}
	if !valid.valid() || valid.SKU != "SKU-1" || valid.Title != "پیش‌فرض" {
		t.Fatalf("expected normalized variant to be valid: %#v", valid)
	}
	compare := int64(99)
	invalid := adminVariantBody{SKU: "SKU-2", PriceRial: 100, CompareAtRial: &compare}
	if invalid.valid() {
		t.Fatal("compare-at price below sale price must be rejected")
	}
}

func TestValidProductState(t *testing.T) {
	for _, state := range []string{"draft", "active", "archived"} {
		if !validProductState(state) {
			t.Fatalf("state %q should be valid", state)
		}
	}
	if validProductState("deleted") {
		t.Fatal("unknown product state should be invalid")
	}
}

package catalog

import "testing"

func TestValidRelationType(t *testing.T) {
	for _, value := range []string{"related", "accessory", "alternative", "upsell"} {
		if !ValidRelationType(value) {
			t.Fatalf("expected valid relation type %q", value)
		}
	}
	for _, value := range []string{"", "similar", "RELATED"} {
		if ValidRelationType(value) {
			t.Fatalf("expected invalid relation type %q", value)
		}
	}
}

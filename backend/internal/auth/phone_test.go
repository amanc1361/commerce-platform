package auth

import "testing"

func TestNormalizeIranianMobile(t *testing.T) {
	cases := map[string]string{"09123456789": "+989123456789", "+989123456789": "+989123456789", "۰۹۱۲۳۴۵۶۷۸۹": "+989123456789", "٠٩١٢٣٤٥٦٧٨٩": "+989123456789"}
	for input, want := range cases {
		got, err := NormalizeIranianMobile(input)
		if err != nil || got != want {
			t.Fatalf("%q: got %q err=%v", input, got, err)
		}
	}
}

func TestRejectsInvalidMobile(t *testing.T) {
	if _, err := NormalizeIranianMobile("02112345678"); err == nil {
		t.Fatal("expected validation error")
	}
}

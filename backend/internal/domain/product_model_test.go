package domain

import "testing"

func TestStorefrontModel(t *testing.T) {
	for _, tc := range []struct{ name, stored, want string }{
		{"چای ساز بوش مدل TTA5883", "۲۸۰۰۰۰۰۷۱۹۴۳۲", "TTA5883"},
		{"آسیاب مدل KG 521.M", "KG", "KG 521.M"},
		{"کالا مدل MC-CJ915", "", "MC-CJ915"},
		{"کالا مدل MC-CJ915", "MC-CJ917", "MC-CJ917"},
		{"اسپرسوساز مدل EC9555.M LA SPECIALISTA OPERA", "EC9555.M", "EC9555.M"},
		{"کالا", "۷.۸۹۴E+۲۲", ""},
	} {
		if got := StorefrontModel(tc.name, tc.stored); got != tc.want {
			t.Errorf("StorefrontModel(%q, %q) = %q, want %q", tc.name, tc.stored, got, tc.want)
		}
	}
}

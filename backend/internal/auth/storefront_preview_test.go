package auth

import (
	"strings"
	"testing"
	"time"
)

func TestStorefrontPreviewTokensAreScoped(t *testing.T) {
	s := NewTokenService(strings.Repeat("a", 32), strings.Repeat("b", 32), time.Minute, time.Hour)
	token := s.StorefrontPreviewToken("template-one", 3)
	if rev, ok := s.VerifyStorefrontPreview("template-one", token); !ok || rev != 3 {
		t.Fatal("valid preview rejected")
	}
	if _, ok := s.VerifyStorefrontPreview("template-two", token); ok {
		t.Fatal("token reused for different template")
	}
	if _, ok := s.VerifyStorefrontPreview("template-one", token+"x"); ok {
		t.Fatal("tampered token accepted")
	}
	if _, e := s.VerifyAccess(token); e == nil {
		t.Fatal("preview grants account access")
	}
	if _, ok := s.VerifyStorefrontPreview("template-one", s.OrderPaymentToken("template-one")); ok {
		t.Fatal("payment token accepted as preview")
	}
}

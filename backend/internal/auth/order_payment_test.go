package auth

import (
	"testing"
	"time"
)

func TestOrderPaymentTokenIsScopedToOrderAndKey(t *testing.T) {
	tokens := NewTokenService("test-access", "test-refresh", time.Minute, time.Hour)
	token := tokens.OrderPaymentToken("order-1")
	if !tokens.VerifyOrderPaymentToken("order-1", token) {
		t.Fatal("valid payment token rejected")
	}
	if tokens.VerifyOrderPaymentToken("order-2", token) || tokens.VerifyOrderPaymentToken("order-1", token+"x") {
		t.Fatal("unscoped payment token accepted")
	}
	if NewTokenService("other-key", "test-refresh", time.Minute, time.Hour).VerifyOrderPaymentToken("order-1", token) {
		t.Fatal("other key accepted")
	}
	if _, err := tokens.VerifyAccess(token); err == nil {
		t.Fatal("payment token accepted as account token")
	}
	access, _, err := tokens.Pair("user-1", "administrator")
	if err != nil {
		t.Fatal(err)
	}
	if tokens.VerifyOrderPaymentToken("order-1", access) {
		t.Fatal("login token accepted as payment token")
	}
}

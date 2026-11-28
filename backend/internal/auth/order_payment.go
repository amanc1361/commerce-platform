package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
)

// OrderPaymentToken grants access only to the payment page of one manual order.
// Its lifetime is enforced by that order's persisted reservation deadline.
func (s *TokenService) OrderPaymentToken(orderID string) string {
	mac := hmac.New(sha256.New, s.access)
	mac.Write([]byte("manual-order-payment:" + orderID))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (s *TokenService) VerifyOrderPaymentToken(orderID, token string) bool {
	return len(token) == 43 && hmac.Equal([]byte(token), []byte(s.OrderPaymentToken(orderID)))
}

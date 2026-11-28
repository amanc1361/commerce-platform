package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"strconv"
	"strings"
	"time"
)

func (s *TokenService) StorefrontPreviewToken(id string, revision int64) string {
	payload := id + ":" + strconv.FormatInt(revision, 10) + ":" + strconv.FormatInt(time.Now().Add(15*time.Minute).Unix(), 10)
	mac := hmac.New(sha256.New, s.access)
	mac.Write([]byte("storefront-preview:" + payload))
	return base64.RawURLEncoding.EncodeToString([]byte(payload)) + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}
func (s *TokenService) VerifyStorefrontPreview(id, token string) (int64, bool) {
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return 0, false
	}
	raw, e := base64.RawURLEncoding.DecodeString(parts[0])
	if e != nil {
		return 0, false
	}
	fields := strings.Split(string(raw), ":")
	if len(fields) != 3 || fields[0] != id {
		return 0, false
	}
	revision, e := strconv.ParseInt(fields[1], 10, 64)
	if e != nil || revision < 1 {
		return 0, false
	}
	expiry, e := strconv.ParseInt(fields[2], 10, 64)
	if e != nil || expiry <= time.Now().Unix() || expiry > time.Now().Add(16*time.Minute).Unix() {
		return 0, false
	}
	mac := hmac.New(sha256.New, s.access)
	mac.Write([]byte("storefront-preview:" + string(raw)))
	expected := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return revision, hmac.Equal([]byte(parts[1]), []byte(expected))
}

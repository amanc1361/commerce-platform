package torob

import (
	"crypto/ed25519"
	"errors"
	"net/http"
	"strings"

	"github.com/golang-jwt/jwt/v5"
)

const publicKeyPEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAt6Mu4T0pBORY11W+QeM35UsmLO3vsf+6yKpFDEImFk0=
-----END PUBLIC KEY-----`

type TokenVerifier struct {
	key ed25519.PublicKey
}

func NewTokenVerifier() (*TokenVerifier, error) {
	key, err := jwt.ParseEdPublicKeyFromPEM([]byte(publicKeyPEM))
	if err != nil {
		return nil, err
	}
	ed25519Key, ok := key.(ed25519.PublicKey)
	if !ok {
		return nil, errors.New("torob public key is not ed25519")
	}
	return &TokenVerifier{key: ed25519Key}, nil
}

func (v *TokenVerifier) VerifyRequest(r *http.Request) error {
	if v == nil || len(v.key) == 0 {
		return errors.New("torob verifier is not configured")
	}
	if r.Header.Get("X-Torob-Token-Version") != "1" {
		return errors.New("unsupported torob token version")
	}
	tokenValue := strings.TrimSpace(r.Header.Get("X-Torob-Token"))
	if tokenValue == "" || strings.TrimSpace(r.Host) == "" {
		return errors.New("missing torob authentication")
	}
	parser := jwt.NewParser(
		jwt.WithAudience(r.Host),
		jwt.WithExpirationRequired(),
		jwt.WithValidMethods([]string{jwt.SigningMethodEdDSA.Alg()}),
	)
	token, err := parser.Parse(tokenValue, func(token *jwt.Token) (any, error) {
		if token.Method.Alg() != jwt.SigningMethodEdDSA.Alg() {
			return nil, errors.New("unexpected signing method")
		}
		return v.key, nil
	})
	if err != nil || !token.Valid {
		return errors.New("invalid torob token")
	}
	return nil
}

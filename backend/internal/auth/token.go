package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"github.com/golang-jwt/jwt/v5"
	"time"
)

type TokenService struct {
	access, refresh       []byte
	accessTTL, refreshTTL time.Duration
}
type Claims struct{ UserID, Role string }

func NewTokenService(a, r string, at, rt time.Duration) *TokenService {
	return &TokenService{[]byte(a), []byte(r), at, rt}
}
func (s *TokenService) Pair(userID, role string) (string, string, error) {
	a, err := s.sign(userID, role, "access", s.accessTTL, s.access)
	if err != nil {
		return "", "", err
	}
	r, err := s.sign(userID, role, "refresh", s.refreshTTL, s.refresh)
	return a, r, err
}
func (s *TokenService) sign(id, role, kind string, ttl time.Duration, key []byte) (string, error) {
	nonce := make([]byte, 16)
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	now := time.Now()
	claims := jwt.MapClaims{"sub": id, "role": role, "typ": kind, "iat": now.Unix(), "exp": now.Add(ttl).Unix(), "jti": hex.EncodeToString(nonce)}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(key)
}
func (s *TokenService) VerifyAccess(raw string) (Claims, error) {
	token, err := jwt.Parse(raw, func(token *jwt.Token) (any, error) {
		if token.Method != jwt.SigningMethodHS256 {
			return nil, fmt.Errorf("unexpected signing method")
		}
		return s.access, nil
	}, jwt.WithValidMethods([]string{"HS256"}))
	if err != nil || !token.Valid {
		return Claims{}, fmt.Errorf("invalid token")
	}
	values, ok := token.Claims.(jwt.MapClaims)
	if !ok || values["typ"] != "access" {
		return Claims{}, fmt.Errorf("invalid claims")
	}
	id, idOK := values["sub"].(string)
	role, roleOK := values["role"].(string)
	if !idOK || !roleOK {
		return Claims{}, fmt.Errorf("invalid claims")
	}
	return Claims{UserID: id, Role: role}, nil
}
func (s *TokenService) VerifyRefresh(raw string) (Claims, error) {
	token, err := jwt.Parse(raw, func(token *jwt.Token) (any, error) {
		if token.Method != jwt.SigningMethodHS256 {
			return nil, fmt.Errorf("unexpected signing method")
		}
		return s.refresh, nil
	}, jwt.WithValidMethods([]string{"HS256"}))
	if err != nil || !token.Valid {
		return Claims{}, fmt.Errorf("invalid token")
	}
	values, ok := token.Claims.(jwt.MapClaims)
	if !ok || values["typ"] != "refresh" {
		return Claims{}, fmt.Errorf("invalid claims")
	}
	id, idOK := values["sub"].(string)
	role, roleOK := values["role"].(string)
	if !idOK || !roleOK {
		return Claims{}, fmt.Errorf("invalid claims")
	}
	return Claims{UserID: id, Role: role}, nil
}
func HashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

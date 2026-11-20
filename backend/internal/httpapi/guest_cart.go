package httpapi

import (
	"crypto/rand"
	"encoding/hex"
	"net/http"

	"github.com/dysonkala/platform/backend/internal/auth"
	"github.com/go-chi/chi/v5"
)

const guestCookie = "dysonkala_guest_cart"

func guestHash(r *http.Request) string {
	c, err := r.Cookie(guestCookie)
	if err != nil || len(c.Value) != 64 {
		return ""
	}
	if _, err = hex.DecodeString(c.Value); err != nil {
		return ""
	}
	return auth.HashToken(c.Value)
}

func (s *Server) guestCookie(w http.ResponseWriter, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: guestCookie, Value: value, Path: "/", HttpOnly: true, Secure: !s.development, SameSite: http.SameSiteStrictMode, MaxAge: age})
}

func (s *Server) guestCart(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	hash := guestHash(r)
	var token string
	var body struct {
		ProductID string `json:"product_id"`
		VariantID string `json:"variant_id"`
		Quantity  int    `json:"quantity"`
	}
	if r.Method == "POST" || r.Method == "PATCH" {
		if decodeJSON(w, r, &body) != nil {
			return
		}
	}
	if r.Method == "POST" {
		if body.ProductID == "" && body.VariantID == "" {
			problem(w, 400, "invalid_item", "کالا را انتخاب کنید.")
			return
		}
		if hash == "" {
			var key [32]byte
			if _, err := rand.Read(key[:]); err != nil {
				problem(w, 500, "guest_cart_failed", "ایجاد سبد انجام نشد.")
				return
			}
			token = hex.EncodeToString(key[:])
			hash = auth.HashToken(token)
		}
	} else {
		body.VariantID = chi.URLParam(r, "variantID")
	}
	cart, err := s.commerce.GuestCart(r.Context(), hash, r.Method, body.ProductID, body.VariantID, body.Quantity)
	if handleCommerceError(w, err) {
		return
	}
	if token != "" {
		s.guestCookie(w, token, 30*86400)
	}
	write(w, 200, map[string]any{"data": cart})
}

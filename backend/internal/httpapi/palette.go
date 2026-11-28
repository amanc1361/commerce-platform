package httpapi

import (
	"errors"
	"net/http"
	"regexp"

	"github.com/jackc/pgx/v5"
)

var paletteHex = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func (s *Server) storefrontPalette(w http.ResponseWriter, r *http.Request) {
	var colors []string
	err := s.db.QueryRow(r.Context(), `SELECT colors FROM storefront_palette WHERE singleton`).Scan(&colors)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		problem(w, 500, "palette_unavailable", "خواندن پالت انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": colors})
}

func (s *Server) saveStorefrontPalette(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Colors []string `json:"colors"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	valid := len(body.Colors) == 7 || len(body.Colors) == 12 || len(body.Colors) == 17
	for _, color := range body.Colors {
		valid = valid && paletteHex.MatchString(color)
	}
	if !valid {
		problem(w, 422, "invalid_palette", "تعداد رنگ‌ها یا کدهای HEX شش‌رقمی معتبر نیست.")
		return
	}
	_, err := s.db.Exec(r.Context(), `INSERT INTO storefront_palette (colors) VALUES ($1)
		ON CONFLICT (singleton) DO UPDATE SET colors = EXCLUDED.colors`, body.Colors)
	if err != nil {
		problem(w, 500, "palette_save_failed", "ذخیره پالت انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": body.Colors})
}

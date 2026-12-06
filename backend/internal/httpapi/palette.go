package httpapi

import (
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"
)

func (s *Server) storefrontPalette(w http.ResponseWriter, r *http.Request) {
	var colors []string
	err := s.db.QueryRow(r.Context(), `SELECT colors FROM storefront_palette WHERE singleton`).Scan(&colors)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		problem(w, 500, "palette_unavailable", "خواندن پالت انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": colors})
}

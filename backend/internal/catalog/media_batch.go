package catalog

import (
	"context"
	"errors"
	"reflect"
	"sort"
	"strings"

	"commerce-platform/backend/internal/changehistory"
	"github.com/jackc/pgx/v5"
)

var ErrMediaChanged = errors.New("gallery changed since it was opened")
var ErrInvalidMedia = errors.New("invalid gallery")

// SaveMedia commits the gallery as a unit, preserving existing media identifiers
// and rejecting stale editors instead of silently overwriting another edit.
func (s *AdminService) SaveMedia(ctx context.Context, productID string, base, items []AdminMedia) ([]AdminMedia, error) {
	if len(items) > 100 || len(base) > 100 {
		return nil, ErrInvalidMedia
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if err = changehistory.SetActor(ctx, tx); err != nil {
		return nil, err
	}
	var active bool
	if err = tx.QueryRow(ctx, `SELECT state='active' FROM products WHERE id=$1 FOR UPDATE`, productID).Scan(&active); err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, `SELECT id::text,COALESCE(variant_id::text,''),COALESCE(option_id::text,''),kind,url,alt,COALESCE(mime_type,''),position,is_primary FROM product_media WHERE product_id=$1 ORDER BY id FOR UPDATE`, productID)
	if err != nil {
		return nil, err
	}
	current, err := pgx.CollectRows(rows, pgx.RowToStructByPos[AdminMedia])
	if err != nil {
		return nil, err
	}
	baseline := append([]AdminMedia{}, base...)
	sort.Slice(baseline, func(i, j int) bool { return baseline[i].ID < baseline[j].ID })
	if len(current) != len(baseline) || (len(current) > 0 && !reflect.DeepEqual(current, baseline)) {
		return nil, ErrMediaChanged
	}
	existing := map[string]bool{}
	for _, m := range current {
		existing[m.ID] = true
	}
	kept := []string{}
	seen := map[string]bool{}
	primary := 0
	for i := range items {
		m := &items[i]
		m.URL = strings.TrimSpace(m.URL)
		m.Alt = strings.TrimSpace(m.Alt)
		if m.URL == "" || (m.Kind != "image" && m.Kind != "video" && m.Kind != "document") || (m.VariantID != "" && m.OptionID != "") {
			return nil, ErrInvalidMedia
		}
		if m.ID != "" {
			if !existing[m.ID] || seen[m.ID] {
				return nil, ErrInvalidMedia
			}
			seen[m.ID] = true
			kept = append(kept, m.ID)
		}
		if m.IsPrimary {
			if m.Kind != "image" || m.VariantID != "" || m.OptionID != "" {
				return nil, ErrInvalidMedia
			}
			primary++
		}
		if m.VariantID != "" {
			var valid bool
			if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM product_variants WHERE id=$1 AND product_id=$2)`, m.VariantID, productID).Scan(&valid); err != nil {
				return nil, err
			}
			if !valid {
				return nil, ErrInvalidMedia
			}
		}
		if m.OptionID != "" {
			var valid bool
			if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM variant_attribute_values vv JOIN product_variants v ON v.id=vv.variant_id WHERE vv.option_id=$1 AND v.product_id=$2)`, m.OptionID, productID).Scan(&valid); err != nil {
				return nil, err
			}
			if !valid {
				return nil, ErrInvalidMedia
			}
		}
		m.Position = i
	}
	if primary > 1 {
		return nil, ErrInvalidMedia
	}
	if active && primary != 1 {
		return nil, ErrPrimaryImageRequired
	}
	if _, err = tx.Exec(ctx, `UPDATE product_media SET is_primary=false WHERE product_id=$1 AND is_primary`, productID); err != nil {
		return nil, err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM product_media WHERE product_id=$1 AND NOT(id::text=ANY($2::text[]))`, productID, kept); err != nil {
		return nil, err
	}
	for i := range items {
		m := &items[i]
		if m.ID == "" {
			err = tx.QueryRow(ctx, `INSERT INTO product_media(product_id,variant_id,option_id,kind,url,alt,mime_type,position,is_primary) VALUES($1,NULLIF($2,'')::uuid,NULLIF($3,'')::uuid,$4,$5,$6,NULLIF($7,''),$8,$9) RETURNING id::text`, productID, m.VariantID, m.OptionID, m.Kind, m.URL, m.Alt, m.MIMEType, m.Position, m.IsPrimary).Scan(&m.ID)
		} else {
			_, err = tx.Exec(ctx, `UPDATE product_media SET variant_id=NULLIF($2,'')::uuid,option_id=NULLIF($3,'')::uuid,kind=$4,url=$5,alt=$6,mime_type=NULLIF($7,''),position=$8,is_primary=$9 WHERE id=$1 AND product_id=$10`, m.ID, m.VariantID, m.OptionID, m.Kind, m.URL, m.Alt, m.MIMEType, m.Position, m.IsPrimary, productID)
		}
		if err != nil {
			return nil, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, err
	}
	if items == nil {
		items = []AdminMedia{}
	}
	return items, nil
}

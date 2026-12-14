package catalog

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"commerce-platform/backend/internal/changehistory"
	"commerce-platform/backend/internal/stocktrace"
	"github.com/jackc/pgx/v5"
)

type MatrixRow struct {
	ID            string   `json:"id"`
	SKU           string   `json:"sku"`
	Title         string   `json:"title"`
	OptionIDs     []string `json:"option_ids"`
	Price         int64    `json:"price_rial"`
	Stock         int      `json:"on_hand"`
	PreviousPrice *int64   `json:"previous_price"`
	PreviousStock int      `json:"previous_stock"`
}

var ErrMatrixConflict = errors.New("ترکیب، قیمت یا موجودی تغییر کرده است؛ اطلاعات محصول را دوباره بخوانید")

func (s *AdminService) SaveMatrix(ctx context.Context, product string, rows []MatrixRow) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := changehistory.SetActor(ctx, tx); err != nil {
		return err
	}
	var locked string
	if err = tx.QueryRow(ctx, `SELECT id::text FROM products WHERE id=$1 FOR UPDATE`, product).Scan(&locked); err != nil {
		return err
	}
	for _, row := range rows {
		if row.Price <= 0 || row.Stock < 0 {
			return ErrMatrixConflict
		}
		if row.ID == "" {
			if _, err = insertMatrixVariant(ctx, tx, product, row, nil); err != nil {
				return err
			}
			continue
		}
		var sku string
		if err = tx.QueryRow(ctx, `SELECT sku FROM product_variants WHERE product_id=$1 AND id=$2 FOR UPDATE`, product, row.ID).Scan(&sku); err != nil {
			return err
		}
		if row.PreviousPrice == nil || *row.PreviousPrice != row.Price {
			tag, e := tx.Exec(ctx, `INSERT INTO variant_prices(variant_id,price_rial) SELECT $1,$2 WHERE $3::bigint IS NULL OR EXISTS(SELECT 1 FROM variant_prices WHERE variant_id=$1)
			ON CONFLICT(variant_id) DO UPDATE SET price_rial=excluded.price_rial,updated_at=now() WHERE variant_prices.price_rial=$3 AND (variant_prices.compare_at_rial IS NULL OR variant_prices.compare_at_rial >= excluded.price_rial)`, row.ID, row.Price, row.PreviousPrice)
			if e != nil {
				return e
			}
			if tag.RowsAffected() != 1 {
				return fmt.Errorf("%w (%s)", ErrMatrixConflict, sku)
			}
			if _, err = tx.Exec(ctx, `INSERT INTO price_history(variant_id,price_rial,compare_at_rial) SELECT variant_id,price_rial,compare_at_rial FROM variant_prices WHERE variant_id=$1`, row.ID); err != nil {
				return err
			}
		}
		if row.Stock != row.PreviousStock {
			if err := stocktrace.RequireManualStock(ctx, tx, row.ID); err != nil {
				return fmt.Errorf("%w (%s)", err, sku)
			}
			tag, e := tx.Exec(ctx, `UPDATE inventory SET on_hand=$2,updated_at=now() WHERE variant_id=$1 AND on_hand=$3 AND reserved<=$2`, row.ID, row.Stock, row.PreviousStock)
			if e != nil {
				return e
			}
			if tag.RowsAffected() != 1 {
				return fmt.Errorf("%w (%s)", ErrMatrixConflict, sku)
			}
			if _, err = tx.Exec(ctx, `INSERT INTO inventory_movements(variant_id,delta,reason) VALUES($1,$2,'admin_stock_adjustment')`, row.ID, row.Stock-row.PreviousStock); err != nil {
				return err
			}
		}
	}
	return tx.Commit(ctx)
}

// InsertInitialVariants uses the product creation transaction. A failure in
// any row rolls back the product, its attributes, prices and stock together.
func InsertInitialVariants(ctx context.Context, tx pgx.Tx, product string, rows []MatrixRow, base VariantInput) (string, int, error) {
	if rows == nil {
		id, err := insertVariant(ctx, tx, product, base)
		return id, 0, err
	}
	if len(rows) < 1 || len(rows) > 200 {
		return "", 0, ErrMatrixConflict
	}
	var first string
	for i, row := range rows {
		id, err := insertMatrixVariant(ctx, tx, product, row, base.WeightGrams)
		if err != nil {
			return "", i + 1, err
		}
		if i == 0 {
			first = id
		}
	}
	return first, 0, nil
}

func insertMatrixVariant(ctx context.Context, tx pgx.Tx, product string, row MatrixRow, weight *int) (string, error) {
	if row.ID != "" || row.Price <= 0 || row.Stock < 0 || len(row.OptionIDs) == 0 || strings.TrimSpace(row.SKU) == "" || strings.TrimSpace(row.Title) == "" {
		return "", ErrMatrixConflict
	}
	var valid bool
	err := tx.QueryRow(ctx, `WITH chosen AS (SELECT o.id,o.attribute_id FROM attribute_options o JOIN attributes a ON a.id=o.attribute_id WHERE a.is_variant_axis AND o.id=ANY($2::uuid[]))
			SELECT (SELECT count(DISTINCT attribute_id) FROM chosen)=cardinality($2::uuid[]) AND NOT EXISTS(
				SELECT 1 FROM product_variants v WHERE v.product_id=$1 AND
				ARRAY(SELECT option_id FROM variant_attribute_values WHERE variant_id=v.id ORDER BY option_id)=ARRAY(SELECT id FROM chosen ORDER BY id))`, product, row.OptionIDs).Scan(&valid)
	if err != nil {
		return "", err
	}
	if !valid {
		return "", fmt.Errorf("%w (%s)", ErrMatrixConflict, row.SKU)
	}

	return insertVariant(ctx, tx, product, VariantInput{SKU: strings.TrimSpace(row.SKU), Title: strings.TrimSpace(row.Title), PriceRial: row.Price, OnHand: row.Stock, WeightGrams: weight, IsActive: true, OptionIDs: row.OptionIDs})
}

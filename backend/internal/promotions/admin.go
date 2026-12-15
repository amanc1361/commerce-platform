package promotions

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
)

func (s *Service) List(ctx context.Context) ([]Promotion, error) {
	rows, err := s.DB.Query(ctx, `
		SELECT p.id::text,COALESCE(p.code,''),p.is_bundle,p.name,p.kind,p.value::text,p.min_subtotal_rial,p.max_discount_rial,p.starts_at,p.ends_at,p.usage_limit,p.per_user_limit,p.is_active,p.stackable,
		COALESCE((SELECT array_agg(product_id::text ORDER BY product_id) FROM promotion_products WHERE promotion_id=p.id),ARRAY[]::text[]),
		COALESCE((SELECT array_agg(category_id::text ORDER BY category_id) FROM promotion_categories WHERE promotion_id=p.id),ARRAY[]::text[]),
		(SELECT count(*) FROM promotion_redemptions WHERE promotion_id=p.id)
		FROM promotions p ORDER BY p.created_at DESC,p.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Promotion{}
	for rows.Next() {
		var item Promotion
		if err = rows.Scan(&item.ID, &item.Code, &item.IsBundle, &item.Name, &item.Kind, &item.Value, &item.MinSubtotalRial, &item.MaxDiscountRial, &item.StartsAt, &item.EndsAt, &item.UsageLimit, &item.PerUserLimit, &item.IsActive, &item.Stackable, &item.ProductIDs, &item.CategoryIDs, &item.Redemptions); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (s *Service) Create(ctx context.Context, input Promotion) (Promotion, error) {
	input.Code = NormalizeCode(input.Code)
	if input.IsBundle && input.Code == "" {
		var key [10]byte
		if _, err := rand.Read(key[:]); err != nil {
			return Promotion{}, err
		}
		input.Code = "BND_" + strings.ToUpper(hex.EncodeToString(key[:]))
	}
	input.Name = strings.TrimSpace(input.Name)
	if input.Kind == "free_shipping" {
		input.Value = "0"
	}
	if err := Validate(input); err != nil {
		return Promotion{}, err
	}
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
	if err != nil {
		return Promotion{}, err
	}
	defer tx.Rollback(ctx)
	err = tx.QueryRow(ctx, `INSERT INTO promotions(code,name,kind,value,min_subtotal_rial,max_discount_rial,starts_at,ends_at,usage_limit,per_user_limit,is_active,stackable,is_bundle,bundle_product_count)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)RETURNING id::text`, input.Code, input.Name, input.Kind, input.Value, input.MinSubtotalRial, input.MaxDiscountRial, input.StartsAt, input.EndsAt, input.UsageLimit, input.PerUserLimit, input.IsActive, input.Stackable, input.IsBundle, len(input.ProductIDs)).Scan(&input.ID)
	if err != nil {
		return Promotion{}, ErrConflict
	}
	if err = validateBundleTargets(ctx, tx, input); err != nil {
		return Promotion{}, err
	}
	if err = replaceTargets(ctx, tx, input.ID, input.ProductIDs, input.CategoryIDs); err != nil {
		return Promotion{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Promotion{}, err
	}
	return input, nil
}

func (s *Service) Update(ctx context.Context, id string, input Promotion) (Promotion, error) {
	input.Code = NormalizeCode(input.Code)
	if input.IsBundle && input.Code == "" {
		var key [10]byte
		if _, err := rand.Read(key[:]); err != nil {
			return Promotion{}, err
		}
		input.Code = "BND_" + strings.ToUpper(hex.EncodeToString(key[:]))
	}
	input.Name = strings.TrimSpace(input.Name)
	if input.Kind == "free_shipping" {
		input.Value = "0"
	}
	if err := Validate(input); err != nil {
		return Promotion{}, err
	}
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
	if err != nil {
		return Promotion{}, err
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `UPDATE promotions SET code=$2,name=$3,kind=$4,value=$5,min_subtotal_rial=$6,max_discount_rial=$7,starts_at=$8,ends_at=$9,usage_limit=$10,per_user_limit=$11,is_active=$12,stackable=$13,is_bundle=$14,bundle_product_count=$15 WHERE id=$1`, id, input.Code, input.Name, input.Kind, input.Value, input.MinSubtotalRial, input.MaxDiscountRial, input.StartsAt, input.EndsAt, input.UsageLimit, input.PerUserLimit, input.IsActive, input.Stackable, input.IsBundle, len(input.ProductIDs))
	if err != nil {
		return Promotion{}, ErrConflict
	}
	if tag.RowsAffected() == 0 {
		return Promotion{}, ErrNotFound
	}
	if err = validateBundleTargets(ctx, tx, input); err != nil {
		return Promotion{}, err
	}
	if err = replaceTargets(ctx, tx, id, input.ProductIDs, input.CategoryIDs); err != nil {
		return Promotion{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Promotion{}, err
	}
	input.ID = id
	return input, nil
}

func replaceTargets(ctx context.Context, tx pgx.Tx, promotionID string, productIDs, categoryIDs []string) error {
	if _, err := tx.Exec(ctx, `DELETE FROM promotion_products WHERE promotion_id=$1`, promotionID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM promotion_categories WHERE promotion_id=$1`, promotionID); err != nil {
		return err
	}
	if len(productIDs) > 0 {
		tag, err := tx.Exec(ctx, `INSERT INTO promotion_products(promotion_id,product_id) SELECT $1,id FROM products WHERE id=ANY($2::uuid[]) ON CONFLICT DO NOTHING`, promotionID, productIDs)
		if err != nil || tag.RowsAffected() != int64(len(productIDs)) {
			return ErrInvalid
		}
	}
	if len(categoryIDs) > 0 {
		tag, err := tx.Exec(ctx, `INSERT INTO promotion_categories(promotion_id,category_id) SELECT $1,id FROM categories WHERE id=ANY($2::uuid[]) ON CONFLICT DO NOTHING`, promotionID, categoryIDs)
		if err != nil || tag.RowsAffected() != int64(len(categoryIDs)) {
			return ErrInvalid
		}
	}
	return nil
}

func IsClientError(err error) bool {
	return errors.Is(err, ErrNotFound) || errors.Is(err, ErrInvalid) || errors.Is(err, ErrMinimum) || errors.Is(err, ErrUsageExhausted) || errors.Is(err, ErrConflict)
}

package catalog

import (
	"context"

	"github.com/dysonkala/platform/backend/internal/domain"
)

type RelatedProduct struct {
	RelationType string         `json:"relation_type"`
	Product      domain.Product `json:"product"`
}

type AdminRelatedProduct struct {
	ProductID    string `json:"product_id"`
	Name         string `json:"name"`
	RelationType string `json:"relation_type"`
	Position     int    `json:"position"`
}

func ValidRelationType(value string) bool {
	return value == "related" || value == "accessory" || value == "alternative" || value == "upsell"
}

func (r *Repository) Related(ctx context.Context, productID string) ([]RelatedProduct, error) {
	rows, err := r.db.Query(ctx, `SELECT rp.relation_type,p.slug FROM related_products rp JOIN products p ON p.id=rp.related_product_id WHERE rp.product_id=$1 AND p.state='active' ORDER BY CASE rp.relation_type WHEN 'accessory' THEN 1 WHEN 'alternative' THEN 2 WHEN 'upsell' THEN 3 ELSE 4 END,rp.position,rp.related_product_id LIMIT 16`, productID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []RelatedProduct{}
	for rows.Next() {
		var relationType, slug string
		if err = rows.Scan(&relationType, &slug); err != nil {
			return nil, err
		}
		product, productErr := r.BySlug(ctx, slug)
		if productErr != nil {
			return nil, productErr
		}
		items = append(items, RelatedProduct{RelationType: relationType, Product: product})
	}
	return items, rows.Err()
}

func (s *AdminService) RelatedProducts(ctx context.Context, productID string) ([]AdminRelatedProduct, error) {
	rows, err := s.db.Query(ctx, `SELECT rp.related_product_id::text,p.name,rp.relation_type,rp.position FROM related_products rp JOIN products p ON p.id=rp.related_product_id WHERE rp.product_id=$1 ORDER BY rp.position,rp.related_product_id`, productID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []AdminRelatedProduct{}
	for rows.Next() {
		var item AdminRelatedProduct
		if err = rows.Scan(&item.ProductID, &item.Name, &item.RelationType, &item.Position); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (s *AdminService) SetRelatedProducts(ctx context.Context, productID string, items []AdminRelatedProduct) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var sourceID string
	if err = tx.QueryRow(ctx, `SELECT id::text FROM products WHERE id=$1 FOR UPDATE`, productID).Scan(&sourceID); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM related_products WHERE product_id=$1`, productID); err != nil {
		return err
	}
	seen := map[string]bool{}
	for position, item := range items {
		key := item.ProductID + ":" + item.RelationType
		if item.ProductID == "" || item.ProductID == productID || !ValidRelationType(item.RelationType) || seen[key] {
			return ErrInvalidRelatedProduct
		}
		seen[key] = true
		if _, err = tx.Exec(ctx, `INSERT INTO related_products(product_id,related_product_id,relation_type,position) VALUES($1,$2,$3,$4)`, productID, item.ProductID, item.RelationType, position); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

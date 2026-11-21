package commerce

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
)

func (s *Service) GuestCart(ctx context.Context, hash string, method string, productID, variantID string, quantity int) (Cart, error) {
	empty := Cart{Items: []CartItem{}}
	if hash == "" {
		return empty, nil
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return Cart{}, err
	}
	defer tx.Rollback(ctx)
	var id string
	if method == "POST" {
		err = tx.QueryRow(ctx, `INSERT INTO carts(guest_token_hash) VALUES($1) ON CONFLICT(guest_token_hash) WHERE status='active' AND guest_token_hash IS NOT NULL DO UPDATE SET updated_at=now() RETURNING id::text`, hash).Scan(&id)
	} else {
		err = tx.QueryRow(ctx, `SELECT id::text FROM carts WHERE guest_token_hash=$1 AND status='active' FOR UPDATE`, hash).Scan(&id)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return empty, nil
	}
	if err != nil {
		return Cart{}, err
	}
	switch method {
	case "POST", "PATCH":
		if quantity < 1 || quantity > 1000000 {
			return Cart{}, ErrConflict
		}
		var stock, cap int
		err = tx.QueryRow(ctx, `SELECT v.id::text,cart_bulk_capacity($3,v.id,i.on_hand-i.reserved),CASE WHEN v.sale_step_grams IS NULL THEN 20 ELSE 1000000 END FROM product_variants v JOIN products p ON p.id=v.product_id JOIN variant_prices vp ON vp.variant_id=v.id JOIN inventory i ON i.variant_id=v.id WHERE ($1='' OR p.id::text=$1) AND ($2='' OR v.id::text=$2) AND p.state='active' AND v.is_active AND vp.price_rial>0 ORDER BY v.created_at,v.id LIMIT 1`, productID, variantID, id).Scan(&variantID, &stock, &cap)
		if errors.Is(err, pgx.ErrNoRows) {
			return Cart{}, ErrNotFound
		}
		if err != nil {
			return Cart{}, err
		}
		if method == "POST" {
			var current int
			if err = tx.QueryRow(ctx, `SELECT coalesce((SELECT quantity FROM cart_items WHERE cart_id=$1 AND variant_id=$2),0)`, id, variantID).Scan(&current); err != nil {
				return Cart{}, err
			}
			quantity += current
		}
		if quantity > stock || quantity > cap {
			return Cart{}, ErrOutOfStock
		}
		if method == "PATCH" {
			tag, e := tx.Exec(ctx, `UPDATE cart_items SET quantity=$3 WHERE cart_id=$1 AND variant_id=$2`, id, variantID, quantity)
			if e != nil {
				return Cart{}, e
			}
			if tag.RowsAffected() == 0 {
				return Cart{}, ErrNotFound
			}
		} else {
			_, err = tx.Exec(ctx, `INSERT INTO cart_items(cart_id,variant_id,quantity) VALUES($1,$2,$3) ON CONFLICT(cart_id,variant_id) DO UPDATE SET quantity=excluded.quantity`, id, variantID, quantity)
		}
	case "DELETE":
		_, err = tx.Exec(ctx, `DELETE FROM cart_items WHERE cart_id=$1 AND variant_id=$2`, id, variantID)
	}
	if err != nil {
		return Cart{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Cart{}, err
	}
	return s.cartByID(ctx, id)
}

func (s *Service) MergeGuestCart(ctx context.Context, hash, userID string) error {
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var guest, account string
	err = tx.QueryRow(ctx, `SELECT id::text FROM carts WHERE guest_token_hash=$1 AND status='active' FOR UPDATE`, hash).Scan(&guest)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if err = tx.QueryRow(ctx, `INSERT INTO carts(user_id) VALUES($1) ON CONFLICT(user_id) WHERE status='active' AND user_id IS NOT NULL DO UPDATE SET updated_at=now() RETURNING id::text`, userID).Scan(&account); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `SELECT set_config('store.merging_cart','yes',true)`); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO cart_items(cart_id,variant_id,quantity) SELECT $1,variant_id,quantity FROM cart_items WHERE cart_id=$2 ORDER BY variant_id ON CONFLICT(cart_id,variant_id) DO UPDATE SET quantity=least(CASE WHEN (SELECT sale_step_grams FROM product_variants WHERE id=excluded.variant_id) IS NULL THEN 20 ELSE 1000000 END,cart_items.quantity+excluded.quantity)`, account, guest)
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM carts WHERE id=$1`, guest); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

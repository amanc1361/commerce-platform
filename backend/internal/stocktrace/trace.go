package stocktrace

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
)

var ErrMismatch = errors.New("stock codes do not match")

type Selection map[string]map[string]int
type Line struct {
	Item     string `json:"item"`
	Stock    string `json:"stock"`
	Name     string `json:"name"`
	SKU      string `json:"sku"`
	Code     string `json:"code"`
	Expires  string `json:"expires"`
	Expired  bool   `json:"expired"`
	Quantity int    `json:"quantity"`
	Returned int    `json:"returned"`
}
type queryer interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}

func Lines(ctx context.Context, q queryer, order string) ([]Line, error) {
	rows, err := q.Query(ctx, `SELECT a.item_id::text,a.stock_id::text,i.product_name,i.sku,c.code,coalesce(c.expires_on::text,''),coalesce(c.expires_on<trace_today(),false),a.quantity,coalesce((SELECT sum(r.quantity) FROM stock_returns r WHERE r.item_id=a.item_id AND r.stock_id=a.stock_id),0) FROM stock_allocations a JOIN stock_codes c ON c.id=a.stock_id JOIN order_items i ON i.id=a.item_id WHERE i.order_id=$1 ORDER BY i.id,c.expires_on,c.code`, order)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Line])
}
func Confirm(ctx context.Context, tx pgx.Tx, order string, checked Selection) error {
	lines, err := Lines(ctx, tx, order)
	if err != nil {
		return err
	}
	for _, l := range lines {
		if l.Expired || checked[l.Item][l.Stock] != l.Quantity {
			return ErrMismatch
		}
	}
	return nil
}

// Receive records the specific physical units returned, including damaged units that cannot be resold.
func Receive(ctx context.Context, tx pgx.Tx, id string, checked Selection, restock bool) error {
	rows, err := tx.Query(ctx, `SELECT ri.order_item_id::text,ri.quantity FROM return_items ri WHERE ri.return_id=$1 AND EXISTS(SELECT FROM stock_allocations a WHERE a.item_id=ri.order_item_id) ORDER BY ri.order_item_id`, id)
	if err != nil {
		return err
	}
	type item struct {
		ID  string
		Qty int
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[item])
	if err != nil {
		return err
	}
	for _, i := range items {
		left := i.Qty
		for stock, qty := range checked[i.ID] {
			if qty == 0 {
				continue
			}
			if qty < 0 || qty > left {
				return ErrMismatch
			}
			var available int
			var expired bool
			err = tx.QueryRow(ctx, `SELECT a.quantity-coalesce((SELECT sum(r.quantity) FROM stock_returns r WHERE r.stock_id=a.stock_id AND r.item_id=a.item_id),0),coalesce(c.expires_on<trace_today(),false) FROM stock_allocations a JOIN stock_codes c ON c.id=a.stock_id WHERE a.item_id=$1 AND a.stock_id=$2 FOR UPDATE OF a,c`, i.ID, stock).Scan(&available, &expired)
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrMismatch
			}
			if err != nil {
				return err
			}
			if qty > available || (restock && expired) {
				return ErrMismatch
			}
			if _, err = tx.Exec(ctx, `INSERT INTO stock_returns(return_id,item_id,stock_id,quantity,restocked) VALUES($1,$2,$3,$4,$5)`, id, i.ID, stock, qty, restock); err != nil {
				return err
			}
			if restock {
				if _, err = tx.Exec(ctx, `UPDATE stock_codes SET free=free+$2 WHERE id=$1`, stock, qty); err != nil {
					return err
				}
			}
			left -= qty
		}
		if left != 0 {
			return ErrMismatch
		}
	}
	return nil
}

type ReceivedLine struct {
	Code      string `json:"code"`
	SKU       string `json:"sku"`
	Expires   string `json:"expires"`
	Quantity  int    `json:"quantity"`
	Restocked bool   `json:"restocked"`
}

func Received(ctx context.Context, q queryer, id string) ([]ReceivedLine, error) {
	rows, err := q.Query(ctx, `SELECT c.code,i.sku,coalesce(c.expires_on::text,''),r.quantity,r.restocked
 FROM stock_returns r JOIN stock_codes c ON c.id=r.stock_id JOIN order_items i ON i.id=r.item_id
 WHERE r.return_id=$1 ORDER BY i.id,c.code`, id)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[ReceivedLine])
}

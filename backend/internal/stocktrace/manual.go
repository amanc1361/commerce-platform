package stocktrace

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

var ErrStockChanged = errors.New("موجودی این مدل تغییر کرده است. صفحه را تازه کنید و تعداد جدید را بررسی کنید.")

var ErrManagedStock = errors.New("موجودی این مدل را در بخش موجودی از طریق وزن مخزن یا ثبت شناسه‌های کالا تغییر دهید.")

// Lock the variant before inventory so a concurrent conversion to a shared
// bin or tracked receipts cannot race a direct quantity change.
func RequireManualStock(ctx context.Context, tx pgx.Tx, id string) error {
	var managed bool
	if err := tx.QueryRow(ctx, `SELECT sale_step_grams IS NOT NULL OR tracking_mode <> 'none' FROM product_variants WHERE id=$1 FOR UPDATE`, id).Scan(&managed); err != nil {
		return err
	}
	if managed {
		return ErrManagedStock
	}
	return nil
}

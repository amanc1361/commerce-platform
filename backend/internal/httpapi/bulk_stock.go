package httpapi

import (
	"commerce-platform/backend/internal/changehistory"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"net/http"
)

func (s *Server) bulkStock(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	ctx := r.Context()
	if r.Method == "PUT" {
		var in struct {
			Step       int   `json:"step"`
			PricePerKg int64 `json:"price_per_kg"`
			Grams      int   `json:"grams"`
			Previous   int   `json:"previous"`
		}
		if decodeJSON(w, r, &in) != nil {
			return
		}
		if in.Step < 1 || in.Step > 1000000 || in.Grams < 0 || in.Grams > 2147483647 || in.PricePerKg <= 0 || in.PricePerKg > 1000000000000 || in.PricePerKg*int64(in.Step)%1000 != 0 {
			problem(w, 422, "weight", "وزن، موجودی و قیمت را بررسی کنید. قیمت هر گام باید ریال صحیح باشد.")
			return
		}
		tx, err := s.db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
		if err != nil {
			problem(w, 500, "stock", "انبار در دسترس نیست.")
			return
		}
		defer tx.Rollback(ctx)
		if err := changehistory.SetActor(ctx, tx); err != nil {
			problem(w, 500, "stock", "ثبت تغییر موجودی انجام نشد.")
			return
		}
		var product string
		// Keep the sale unit immutable once configured. Historical orders and open carts keep their original meaning.
		err = tx.QueryRow(ctx, `UPDATE product_variants v SET sale_step_grams=$2 WHERE v.id=$1 AND (sale_step_grams=$2 OR (sale_step_grams IS NULL AND NOT EXISTS(SELECT 1 FROM order_items WHERE variant_id=v.id) AND NOT EXISTS(SELECT 1 FROM cart_items WHERE variant_id=v.id) AND NOT EXISTS(SELECT 1 FROM inventory WHERE variant_id=v.id AND on_hand<>0))) RETURNING product_id::text`, id, in.Step).Scan(&product)
		if err != nil {
			problem(w, 409, "stock", "برای تغییر واحد کالای دارای سابقه، تنوع جدید با موجودی صفر بسازید.")
			return
		}
		if _, err = tx.Exec(ctx, `INSERT INTO bulk_stock(product_id,grams) VALUES($1,0) ON CONFLICT DO NOTHING`, product); err == nil {
			tag, e := tx.Exec(ctx, `UPDATE bulk_stock SET grams=$2 WHERE product_id=$1 AND grams=$3 AND reserved_grams<=$2`, product, in.Grams, in.Previous)
			err = e
			if err == nil && tag.RowsAffected() != 1 {
				problem(w, 409, "stock", "موجودی تغییر کرده یا بخشی از آن رزرو شده است.")
				return
			}
		}
		if err == nil {
			_, err = tx.Exec(ctx, `INSERT INTO inventory(variant_id) VALUES($1) ON CONFLICT DO NOTHING`, id)
		}
		if err == nil {
			_, err = tx.Exec(ctx, `INSERT INTO variant_prices(variant_id,price_rial) VALUES($1,$2) ON CONFLICT(variant_id) DO UPDATE SET price_rial=excluded.price_rial`, id, in.PricePerKg*int64(in.Step)/1000)
		}
		if err == nil {
			_, err = tx.Exec(ctx, `SELECT sync_bulk_stock($1)`, product)
		}
		if err == nil {
			err = tx.Commit(ctx)
		}
		if err != nil {
			problem(w, 409, "stock", "تنظیم موجودی مشترک انجام نشد.")
			return
		}
	}
	var grams, reserved, step int
	var price int64
	err := s.db.QueryRow(ctx, `SELECT coalesce(b.grams,0),coalesce(b.reserved_grams,0),coalesce(v.sale_step_grams,0),coalesce(vp.price_rial,0) FROM product_variants v LEFT JOIN bulk_stock b ON b.product_id=v.product_id LEFT JOIN variant_prices vp ON vp.variant_id=v.id WHERE v.id=$1`, id).Scan(&grams, &reserved, &step, &price)
	if err != nil {
		problem(w, 404, "stock", "تنوع پیدا نشد.")
		return
	}
	write(w, 200, map[string]any{"data": map[string]any{"grams": grams, "reserved": reserved, "step": step, "price": price}})
}

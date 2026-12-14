package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"regexp"

	"github.com/jackc/pgx/v5"
)

var productRequestKey = regexp.MustCompile(`^[a-zA-Z0-9._:-]{1,128}$`)

// A concurrent INSERT waits for the first transaction. If that transaction
// rolls back, the waiting request owns the key and can safely create the draft.
func reserveProductRequest(w http.ResponseWriter, r *http.Request, tx pgx.Tx, actor, key string, body any) bool {
	ctx := r.Context()
	encoded, err := json.Marshal(body)
	if err != nil {
		problem(w, 422, "invalid_product", "اطلاعات محصول معتبر نیست.")
		return false
	}
	hash := sha256.Sum256(encoded)
	tag, err := tx.Exec(ctx, `INSERT INTO product_creation_requests(actor_id,request_key,request_hash)
 VALUES($1,$2,$3) ON CONFLICT (actor_id,request_key) DO NOTHING`, actor, key, hash[:])
	if err == nil && tag.RowsAffected() == 1 {
		return true
	}
	var previous []byte
	var productID, variantID, slug string
	if err == nil {
		err = tx.QueryRow(ctx, `SELECT c.request_hash,COALESCE(c.product_id::text,''),COALESCE(c.variant_id::text,''),COALESCE(p.slug,'')
 FROM product_creation_requests c LEFT JOIN products p ON p.id=c.product_id
 WHERE c.actor_id=$1 AND c.request_key=$2`, actor, key).Scan(&previous, &productID, &variantID, &slug)
	}
	if err != nil {
		problem(w, 500, "creation_request_failed", "بررسی ثبت قبلی محصول انجام نشد.")
	} else if productID == "" || variantID == "" {
		problem(w, 409, "creation_removed", "محصول یا مدل قبلاً ثبت و حذف شده است. برای ثبت تازه از فرم جدید استفاده کنید.")
	} else if !bytes.Equal(previous, hash[:]) {
		problem(w, 409, "creation_changed", "این فرم قبلاً با اطلاعات دیگری ثبت شده است. محصول قبلی را در فهرست ویرایش کنید.")
	} else {
		write(w, 200, map[string]any{"data": map[string]any{"id": productID, "variant_id": variantID, "slug": slug, "replayed": true}})
	}
	return false
}

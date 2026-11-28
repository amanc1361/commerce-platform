package httpapi

import (
	"errors"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	"commerce-platform/backend/internal/auth"
	"commerce-platform/backend/internal/changehistory"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (s *Server) myAdminPermissions(w http.ResponseWriter, r *http.Request) {
	claims := r.Context().Value(authContextKey{}).(auth.Claims)
	rows, err := s.db.Query(r.Context(), `SELECT DISTINCT p.code FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN role_permissions rp USING(role_id) JOIN permissions p ON p.id=rp.permission_id WHERE u.is_active AND u.id=$1 ORDER BY p.code`, claims.UserID)
	if err == nil {
		codes, e := pgx.CollectRows(rows, pgx.RowTo[string])
		if e == nil {
			write(w, 200, map[string]any{"data": codes})
			return
		}
	}
	problem(w, 500, "permissions_failed", "دریافت مجوزها انجام نشد.")
}

type bulkCatalogExpected struct {
	Price     *int64 `json:"price_rial"`
	CompareAt *int64 `json:"compare_at_rial"`
	State     string `json:"state"`
}
type bulkCatalogInput struct {
	Expected map[string]bulkCatalogExpected `json:"expected,omitempty"`
	IDs      []string                       `json:"ids"`
	Price    *int64                         `json:"price_rial"`
	State    string                         `json:"state"`
}

func (body bulkCatalogInput) valid() bool {
	return len(body.IDs) > 0 && len(body.IDs) <= 100 && (body.Price != nil) != (body.State != "") &&
		(body.Price == nil || *body.Price > 0) && (body.State == "" || body.State == "draft" || body.State == "archived")
}

func (s *Server) bulkCatalog(w http.ResponseWriter, r *http.Request) {
	var body bulkCatalogInput
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if !body.valid() {
		problem(w, 422, "invalid_bulk", "قیمت مثبت یا وضعیت معتبر و حداکثر ۱۰۰ انتخاب لازم است.")
		return
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		problem(w, 500, "transaction_failed", "شروع تغییرات انجام نشد.")
		return
	}
	defer tx.Rollback(ctx)
	if err := changehistory.SetActor(ctx, tx); err != nil {
		problem(w, 500, "transaction_failed", "ثبت تغییرات انجام نشد.")
		return
	}
	sort.Strings(body.IDs)
	for index, id := range body.IDs {
		if index > 0 && body.IDs[index-1] == id {
			continue
		}
		var changed int64
		expected, checkExpected := body.Expected[id]
		if body.Price != nil {
			// Lock the variant before its price, matching quick-edit lock order.
			if _, err = tx.Exec(ctx, `SELECT id FROM product_variants WHERE id=$1 FOR UPDATE`, id); err != nil {
				problem(w, 409, "bulk_conflict", "انتخاب‌ها را بررسی کنید.")
				return
			}
			if _, err = tx.Exec(ctx, `SELECT variant_id FROM variant_prices WHERE variant_id=$1 FOR UPDATE`, id); err != nil {
				problem(w, 409, "bulk_conflict", "انتخاب‌ها را بررسی کنید.")
				return
			}
			if checkExpected {
				var matches bool
				err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM product_variants v LEFT JOIN variant_prices vp ON vp.variant_id=v.id
                    WHERE v.id=$1 AND vp.price_rial IS NOT DISTINCT FROM $2::bigint AND vp.compare_at_rial IS NOT DISTINCT FROM $3::bigint)`, id, expected.Price, expected.CompareAt).Scan(&matches)
				if err != nil || !matches {
					problem(w, 409, "bulk_stale", "قیمت یکی از انتخاب‌ها پس از پیش‌نمایش تغییر کرده است. پیش‌نمایش را دوباره بگیرید.")
					return
				}
			}
			err = tx.QueryRow(ctx, `WITH saved AS (
     INSERT INTO variant_prices(variant_id,price_rial) SELECT id,$2 FROM product_variants WHERE id=$1
     ON CONFLICT(variant_id) DO UPDATE SET price_rial=excluded.price_rial,updated_at=now()
     RETURNING variant_id,price_rial,compare_at_rial
   ), recorded AS (INSERT INTO price_history(variant_id,price_rial,compare_at_rial)
     SELECT variant_id,price_rial,compare_at_rial FROM saved RETURNING 1)
   SELECT count(*) FROM recorded`, id, *body.Price).Scan(&changed)
		} else {
			tag, e := tx.Exec(ctx, `UPDATE products SET state=$2,updated_at=now() WHERE id=$1 AND (NOT $3 OR state::text=$4)`, id, body.State, checkExpected, expected.State)
			err = e
			changed = tag.RowsAffected()
		}
		if err != nil || changed != 1 {
			problem(w, 409, "bulk_conflict", "انتخاب‌ها یا قیمت مقایسه‌ای را بررسی کنید. هیچ تغییری ثبت نشد.")
			return
		}
	}
	if tx.Commit(ctx) != nil {
		problem(w, 500, "commit_failed", "ثبت تغییرات تأیید نشد.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) customerHistory(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT o.id::text,o.number,o.created_at,o.status::text,o.total_rial,
   (SELECT count(*) FROM returns t WHERE t.order_id=o.id) AS returns
   FROM orders o WHERE o.user_id=$1 AND o.number::text LIKE $2 ORDER BY o.created_at DESC,o.id LIMIT $3 OFFSET $4`, chi.URLParam(r, "id"), "%"+r.URL.Query().Get("q")+"%", intParam(r, "limit", 100, 1, 100), intParam(r, "offset", 0, 0, 100000000))
	if err == nil {
		items, e := pgx.CollectRows(rows, pgx.RowToMap)
		if e == nil {
			write(w, 200, map[string]any{"data": items})
			return
		}
	}
	problem(w, 500, "history_failed", "دریافت سابقه مشتری انجام نشد.")
}

func (s *Server) externalCatalogKey(w http.ResponseWriter, r *http.Request) {
	provider := chi.URLParam(r, "provider")
	switch provider {
	case "torob", "basalam", "almaz", "accounting":
	default:
		problem(w, 422, "unknown_provider", "سامانه معتبر نیست.")
		return
	}
	sku := strings.TrimSpace(r.URL.Query().Get("sku"))
	if sku == "" {
		problem(w, 422, "missing_sku", "شناسه تنوع را وارد کنید.")
		return
	}
	var variantID, externalID string
	err := s.db.QueryRow(r.Context(), `SELECT v.id::text,coalesce(k.external_id,'') FROM product_variants v LEFT JOIN external_catalog_keys k ON k.variant_id=v.id AND k.provider=$2 WHERE v.sku=$1`, sku, provider).Scan(&variantID, &externalID)
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 404, "missing_variant", "تنوعی با این SKU پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, 500, "lookup_failed", "خواندن شناسه انجام نشد.")
		return
	}
	if r.Method == http.MethodPut {
		var body struct {
			ExternalID string `json:"external_id"`
		}
		if decodeJSON(w, r, &body) != nil {
			return
		}
		externalID = strings.TrimSpace(body.ExternalID)
		if utf8.RuneCountInString(externalID) > 200 {
			problem(w, 422, "invalid_key", "شناسه حداکثر ۲۰۰ نویسه است.")
			return
		}
		if externalID == "" {
			_, err = s.db.Exec(r.Context(), `DELETE FROM external_catalog_keys WHERE variant_id=$1 AND provider=$2`, variantID, provider)
			if err == nil && provider == "basalam" {
				_, err = s.db.Exec(r.Context(), `DELETE FROM basalam_catalog_links WHERE variant_id=$1`, variantID)
			}
		} else {
			if provider == "basalam" {
				parts := strings.Split(externalID, ":")
				productID, parseErr := strconv.ParseInt(parts[0], 10, 64)
				if parseErr != nil || productID <= 0 || len(parts) > 2 {
					problem(w, 422, "invalid_key", "شناسه باسلام باید به شکل product_id یا product_id:variation_id باشد.")
					return
				}
				var variationID *int64
				if len(parts) == 2 {
					value, variationErr := strconv.ParseInt(parts[1], 10, 64)
					if variationErr != nil || value <= 0 {
						problem(w, 422, "invalid_key", "شناسه تنوع باسلام معتبر نیست.")
						return
					}
					variationID = &value
				}
				_, err = s.db.Exec(r.Context(), `INSERT INTO basalam_catalog_links(variant_id,basalam_product_id,basalam_variation_id,sync_status)
					VALUES($1,$2,$3,'pending') ON CONFLICT(variant_id) DO UPDATE SET basalam_product_id=excluded.basalam_product_id,
					basalam_variation_id=excluded.basalam_variation_id,sync_status='pending',last_error=NULL,updated_at=now()`, variantID, productID, variationID)
				if err != nil {
					problem(w, 409, "mapping_failed", "شناسه محصول یا تنوع باسلام قبلاً به کالای دیگری متصل شده است.")
					return
				}
			}
			_, err = s.db.Exec(r.Context(), `INSERT INTO external_catalog_keys(provider,variant_id,external_id) VALUES($1,$2,$3) ON CONFLICT(provider,variant_id) DO UPDATE SET external_id=excluded.external_id`, provider, variantID, externalID)
		}
		if err != nil {
			problem(w, 409, "mapping_failed", "ثبت شناسه انجام نشد. تعلق شناسه به تنوع دیگر را بررسی کنید.")
			return
		}
		if provider == "basalam" {
			var productID string
			if lookupErr := s.db.QueryRow(r.Context(), `SELECT product_id::text FROM product_variants WHERE id=$1`, variantID).Scan(&productID); lookupErr == nil {
				_ = s.basalam.QueueProduct(r.Context(), productID)
			}
		}
	}
	write(w, 200, map[string]any{"data": map[string]string{"external_id": externalID}})
}

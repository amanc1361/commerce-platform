package importer

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"

	"github.com/jackc/pgx/v5"
)

type SheetSnapshot struct {
	SKU     string `json:"sku"`
	Version string `json:"version"`
}
type SheetUpdate struct {
	SKU     string `json:"sku"`
	Version string `json:"version"`
	Price   int64  `json:"price_rial"`
	OnHand  int    `json:"on_hand"`
}

const sheetVersion = `md5(jsonb_build_array(v.id,v.sku,v.is_active,p.revision,p.state,vp.price_rial,vp.compare_at_rial,vp.updated_at,i.on_hand,i.reserved,i.updated_at)::text)`
const sheetFrom = ` FROM product_variants v JOIN products p ON p.id=v.product_id JOIN variant_prices vp ON vp.variant_id=v.id JOIN inventory i ON i.variant_id=v.id `

var sheetHash = regexp.MustCompile(`^[a-f0-9]{32}$`)

func (s *Service) SheetSnapshots(ctx context.Context, skus []string) ([]SheetSnapshot, error) {
	if len(skus) == 0 || len(skus) > 1000 {
		return nil, errors.New("حداکثر ۱۰۰۰ کد کالا لازم است")
	}
	seen := map[string]bool{}
	for _, sku := range skus {
		if sku == "" || seen[sku] {
			return nil, errors.New("کد کالا خالی یا تکراری است")
		}
		seen[sku] = true
	}
	rows, err := s.db.Query(ctx, "SELECT v.sku,"+sheetVersion+sheetFrom+"WHERE v.sku=ANY($1) ORDER BY v.id", skus)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []SheetSnapshot{}
	for rows.Next() {
		var row SheetSnapshot
		if err = rows.Scan(&row.SKU, &row.Version); err != nil {
			return nil, err
		}
		result = append(result, row)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if len(result) != len(skus) {
		return nil, errors.New("همهٔ کدها باید از قبل با قیمت و موجودی در فروشگاه موجود باشند")
	}
	return result, nil
}

func parseSheetUpdates(bundle Bundle) ([]Record, []Issue, error) {
	if bundle.CreateOnly || len(bundle.Products)+len(bundle.Brands)+len(bundle.Categories)+len(bundle.Attributes) > 0 || len(bundle.Updates) == 0 || len(bundle.Updates) > 1000 {
		return nil, nil, errors.New("نسخهٔ ۳ فقط تغییر کنترل‌شدهٔ قیمت و موجودی کدهای موجود را می‌پذیرد")
	}
	seen := map[string]bool{}
	records := []Record{}
	for index, row := range bundle.Updates {
		if clean(row.SKU) == "" || seen[row.SKU] || !sheetHash.MatchString(row.Version) || row.Price <= 0 || row.OnHand < 0 {
			return nil, nil, fmt.Errorf("ردیف %d برای به‌روزرسانی معتبر نیست", index+1)
		}
		seen[row.SKU] = true
		raw, _ := json.Marshal(row)
		records = append(records, Record{Domain: "sheet_updates", Row: index + 2, Values: map[string]string{"update_json": string(raw), "sku": row.SKU}})
	}
	return records, nil, nil
}

func applySheetUpdate(ctx context.Context, tx pgx.Tx, raw string) (bool, error) {
	var row SheetUpdate
	if err := json.Unmarshal([]byte(raw), &row); err != nil {
		return false, err
	}
	var current string
	var compare *int64
	err := tx.QueryRow(ctx, "SELECT "+sheetVersion+",vp.compare_at_rial"+sheetFrom+"WHERE v.sku=$1 FOR UPDATE OF p,v,vp,i", row.SKU).Scan(&current, &compare)
	if err != nil {
		return false, err
	}
	if current != row.Version {
		return false, fmt.Errorf("کد %s پس از پیش‌نمایش تغییر کرده است؛ بررسی را دوباره انجام دهید", row.SKU)
	}
	values := map[string]string{"sku": row.SKU, "price_rial": strconv.FormatInt(row.Price, 10), "on_hand": strconv.Itoa(row.OnHand)}
	if compare != nil {
		values["compare_at_rial"] = strconv.FormatInt(*compare, 10)
	}
	if _, err = applyPrice(ctx, tx, values); err != nil {
		return false, err
	}
	_, err = applyInventory(ctx, tx, values)
	return false, err
}

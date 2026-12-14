package importer

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

// Keep option creation in the import transaction so dry runs and failed jobs leave no catalog changes.
func attachSheetOptions(ctx context.Context, tx pgx.Tx, variant string, values map[string]string) error {
	for _, axis := range []struct{ code, name string }{{"color", "رنگ"}, {"size", "سایز"}} {
		label := strings.TrimSpace(values["sheet_"+axis.code])
		if label == "" {
			continue
		}
		if len([]rune(label)) > 80 {
			return fmt.Errorf("مقدار %s بیشتر از ۸۰ حرف است", axis.name)
		}
		_, err := tx.Exec(ctx, `INSERT INTO attributes(code,name,data_type,is_filterable,is_variant_axis)
    VALUES($1,$2,'option',true,true) ON CONFLICT(code) DO NOTHING`, axis.code, axis.name)
		if err != nil {
			return err
		}
		var attr string
		err = tx.QueryRow(ctx, `SELECT id::text FROM attributes WHERE code=$1 AND data_type='option' AND is_variant_axis AND is_filterable FOR UPDATE`, axis.code).Scan(&attr)
		if err == pgx.ErrNoRows {
			return fmt.Errorf("ویژگی %s در فروشگاه باید از نوع گزینه‌ای، قابل فیلتر و قابل استفاده برای مدل باشد", axis.code)
		}
		if err != nil {
			return err
		}
		var option string
		err = tx.QueryRow(ctx, `SELECT id::text FROM attribute_options WHERE attribute_id=$1 AND lower(btrim(label))=lower($2) ORDER BY position,id LIMIT 1`, attr, label).Scan(&option)
		if err == pgx.ErrNoRows {
			err = tx.QueryRow(ctx, `INSERT INTO attribute_options(attribute_id,label,value) VALUES($1,$2,'sheet-'||md5(lower($2))) RETURNING id::text`, attr, label).Scan(&option)
		}
		if err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO variant_attribute_values(variant_id,attribute_id,option_id) VALUES($1,$2,$3)`, variant, attr, option); err != nil {
			return err
		}
	}
	return nil
}

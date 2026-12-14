package catalog

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

// InsertCategoryValues belongs to the draft creation transaction. A draft can
// omit required fields, but supplied values must belong to its category.
func InsertCategoryValues(ctx context.Context, tx pgx.Tx, productID, categoryID string, values []ProductAttributeValue) error {
	for _, v := range values {
		kind := ""
		switch {
		case v.OptionID != nil:
			kind = "option"
		case v.NumberValue != nil:
			kind = "number"
		case v.BoolValue != nil:
			kind = "boolean"
		case v.TextValue != nil && strings.TrimSpace(*v.TextValue) != "":
			kind = "text"
		default:
			return errors.New("empty attribute")
		}
		tag, err := tx.Exec(ctx, `INSERT INTO product_attribute_values
   (product_id,attribute_id,option_id,text_value,numeric_value,bool_value)
   SELECT $1,a.id,$3::uuid,$4::text,$5::numeric,$6::boolean
   FROM attributes a JOIN category_attributes ca ON ca.attribute_id=a.id
   WHERE a.id=$2 AND ca.category_id=$7 AND a.data_type=$8
    AND num_nonnulls($3::uuid,$4::text,$5::numeric,$6::boolean)=1`,
			productID, v.AttributeID, v.OptionID, v.TextValue, v.NumberValue, v.BoolValue, categoryID, kind)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return errors.New("attribute does not match category or type")
		}
	}
	return nil
}

var ErrMissingFeatures = errors.New("این مشخصات الزامی را تکمیل کنید")

func checkFeatures(ctx context.Context, tx pgx.Tx, id, category string) error {
	var names []string
	err := tx.QueryRow(ctx, `SELECT ARRAY(
 SELECT a.name FROM category_attributes ca JOIN attributes a ON a.id=ca.attribute_id
 WHERE ca.category_id=$2 AND ca.required AND NOT a.is_variant_axis
 AND NOT EXISTS (SELECT FROM product_attribute_values v WHERE v.product_id=$1 AND v.attribute_id=a.id
 AND CASE a.data_type WHEN 'boolean' THEN v.bool_value IS NOT NULL
 WHEN 'number' THEN v.numeric_value IS NOT NULL
 WHEN 'text' THEN btrim(v.text_value)<>''
 WHEN 'option' THEN EXISTS(SELECT FROM attribute_options o WHERE o.id=v.option_id AND o.attribute_id=a.id) END)
 ORDER BY ca.position,a.name)`, id, category).Scan(&names)
	if err != nil {
		return err
	}
	if len(names) > 0 {
		return fmt.Errorf("%w — %s", ErrMissingFeatures, strings.Join(names, "، "))
	}
	return nil
}

package httpapi

import (
	"github.com/go-chi/chi/v5"
	"net/http"
)

type suggestedField struct {
	Code    string   `json:"code"`
	Name    string   `json:"name"`
	Kind    string   `json:"kind"`
	Unit    string   `json:"unit,omitempty"`
	Options []string `json:"options,omitempty"`
}
type categoryPreset struct {
	ID     string           `json:"id"`
	Name   string           `json:"name"`
	Fields []suggestedField `json:"fields"`
}

var categoryPresets = []categoryPreset{
	{"clothes", "پوشاک", []suggestedField{
		{"fabric", "جنس پارچه", "text", "", nil},
		{"season", "فصل مناسب", "option", "", []string{"بهار", "تابستان", "پاییز", "زمستان", "چهار فصل"}},
		{"length-cm", "قد لباس", "number", "سانتی‌متر", nil},
		{"wash", "روش شست‌وشو", "text", "", nil},
	}},
	{"appliances", "لوازم خانگی", []suggestedField{
		{"power-w", "توان مصرفی", "number", "وات", nil},
		{"litres", "ظرفیت", "number", "لیتر", nil},
		{"rechargeable", "قابل شارژ", "boolean", "", nil},
		{"origin", "کشور سازنده", "text", "", nil},
	}},
	{"mobile", "موبایل و تبلت", []suggestedField{
		{"display-inch", "اندازه نمایشگر", "number", "اینچ", nil},
		{"battery-mah", "ظرفیت باتری", "number", "میلی‌آمپر ساعت", nil},
		{"dual-sim", "دو سیم‌کارت", "boolean", "", nil},
		{"os", "سیستم عامل", "option", "", []string{"Android", "iOS", "سایر"}},
	}},
	{"shoes", "کیف و کفش", []suggestedField{
		{"upper", "جنس رویه", "text", "", nil}, {"sole", "جنس زیره", "text", "", nil}, {"waterproof", "ضد آب", "boolean", "", nil},
	}},
	{"books", "کتاب", []suggestedField{
		{"author", "نویسنده", "text", "", nil}, {"publisher", "ناشر", "text", "", nil}, {"page-count", "تعداد صفحات", "number", "صفحه", nil}, {"isbn", "شابک", "text", "", nil},
	}},
	{"food", "مواد غذایی", []suggestedField{
		{"ingredients", "ترکیبات", "text", "", nil}, {"storage", "شرایط نگهداری", "text", "", nil}, {"net-weight", "وزن خالص", "number", "گرم", nil},
	}},
}

func (s *Server) listCategoryPresets(w http.ResponseWriter, r *http.Request) {
	write(w, 200, map[string]any{"data": categoryPresets})
}

// Add selected fields without replacing existing category links or their required flags.
func (s *Server) addCategoryPreset(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Preset string   `json:"preset"`
		Codes  []string `json:"codes"`
	}
	if decodeJSON(w, r, &body) != nil {
		return
	}
	fields := []suggestedField{}
	for _, preset := range categoryPresets {
		if preset.ID != body.Preset {
			continue
		}
		for _, field := range preset.Fields {
			for _, code := range body.Codes {
				if code == field.Code {
					fields = append(fields, field)
					break
				}
			}
		}
	}
	if len(fields) == 0 || len(fields) != len(body.Codes) {
		problem(w, 422, "invalid_fields", "ویژگی‌های انتخابی را بررسی کنید.")
		return
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		problem(w, 500, "preset_error", "ذخیره ویژگی‌ها انجام نشد.")
		return
	}
	defer tx.Rollback(ctx)
	category := chi.URLParam(r, "id")
	var position int
	if err = tx.QueryRow(ctx, `SELECT coalesce((SELECT max(position)+1 FROM category_attributes WHERE category_id=c.id),0) FROM categories c WHERE c.id=$1 FOR UPDATE`, category).Scan(&position); err != nil {
		problem(w, 404, "missing_category", "دسته پیدا نشد.")
		return
	}
	added := 0
	for _, field := range fields {
		code := "preset-" + field.Code
		var attributeID string
		_, err = tx.Exec(ctx, `INSERT INTO attributes(code,name,data_type,unit,is_filterable)
   VALUES($1,$2,$3,NULLIF($4,''),true) ON CONFLICT(code) DO NOTHING`, code, field.Name, field.Kind, field.Unit)
		if err != nil {
			break
		}
		err = tx.QueryRow(ctx, `SELECT id FROM attributes WHERE code=$1 AND name=$2 AND data_type=$3 AND coalesce(unit,'')=$4 AND NOT is_variant_axis`, code, field.Name, field.Kind, field.Unit).Scan(&attributeID)
		if err != nil {
			break
		}
		for i, label := range field.Options {
			_, err = tx.Exec(ctx, `INSERT INTO attribute_options(attribute_id,label,value,position) VALUES($1,$2,$2,$3) ON CONFLICT(attribute_id,value) DO NOTHING`, attributeID, label, i)
			if err != nil {
				break
			}
		}
		if err != nil {
			break
		}
		tag, e := tx.Exec(ctx, `INSERT INTO category_attributes(category_id,attribute_id,required,position)
    VALUES($1,$2,false,$3) ON CONFLICT(category_id,attribute_id) DO NOTHING`, category, attributeID, position+added)
		if e != nil {
			err = e
			break
		}
		added += int(tag.RowsAffected())
	}
	if err != nil || tx.Commit(ctx) != nil {
		problem(w, 409, "preset_conflict", "ذخیره انجام نشد. مشخصات ویژگی‌های قبلی را بررسی کنید.")
		return
	}
	write(w, 200, map[string]any{"data": map[string]int{"added": added}})
}

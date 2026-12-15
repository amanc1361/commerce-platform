package storefront

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
)

func validateListDefinition(f Field) error {
	if f.Type != "list" {
		if len(f.ItemFields) > 0 {
			return fmt.Errorf("item fields require a list")
		}
		return nil
	}
	if len(f.ItemFields) < 1 || len(f.ItemFields) > 12 || f.Min != nil && (*f.Min < 0 || *f.Min > 50) || f.Max != nil && (*f.Max < 0 || *f.Max > 50) {
		return fmt.Errorf("invalid list definition")
	}
	seen := map[string]bool{}
	for _, child := range f.ItemFields {
		if !ValidKey(child.Key) || child.Key == "id" || child.Key == "__proto__" || child.Key == "constructor" || child.Key == "prototype" || seen[child.Key] || strings.TrimSpace(child.Label) == "" || !contains([]string{"text", "textarea", "image", "url", "number", "select", "checkbox"}, child.Type) || len(child.ItemFields) > 0 || len(child.Options) > 40 || child.Type == "select" && len(child.Options) == 0 || child.Min != nil && child.Max != nil && *child.Min > *child.Max {
			return fmt.Errorf("invalid list item field")
		}
		seen[child.Key] = true
	}
	return nil
}
func validateContentList(raw, kind string, f Field) error {
	if raw == "" && !f.Required {
		return nil
	}
	var cells []map[string]json.RawMessage
	if err := json.Unmarshal([]byte(raw), &cells); err != nil {
		return fmt.Errorf("invalid content list")
	}
	for _, row := range cells {
		for _, cell := range row {
			if strings.TrimSpace(string(cell)) == "null" {
				return fmt.Errorf("null list values are not strings")
			}
		}
	}
	var rows []map[string]string
	if err := json.Unmarshal([]byte(raw), &rows); err != nil || rows == nil {
		return fmt.Errorf("invalid content list")
	}
	min, max := 0, 50
	if f.Min != nil {
		min = *f.Min
	}
	if f.Max != nil {
		max = *f.Max
	}
	if f.Required && min < 1 {
		min = 1
	}
	if len(rows) < min || len(rows) > max {
		return fmt.Errorf("content list size is invalid")
	}
	seen := map[string]bool{}
	fields := map[string]Field{}
	for _, child := range f.ItemFields {
		fields[child.Key] = child
	}
	for _, row := range rows {
		id := row["id"]
		if !ValidKey(id) || seen[id] {
			return fmt.Errorf("invalid or duplicate list row")
		}
		seen[id] = true
		for key := range row {
			if key != "id" {
				if _, ok := fields[key]; !ok {
					return fmt.Errorf("unknown list field")
				}
			}
		}
		for _, child := range f.ItemFields {
			v := row[child.Key]
			if len([]rune(v)) > 4000 || child.Required && strings.TrimSpace(v) == "" {
				return fmt.Errorf("invalid list value")
			}
			if strings.Contains(v, "{{") {
				binding := strings.TrimSuffix(strings.TrimPrefix(v, "{{"), "}}")
				if v != "{{"+binding+"}}" || !validBinding(kind, child.Type, binding) {
					return fmt.Errorf("invalid list data source")
				}
				continue
			}
			if (child.Type == "image" || child.Type == "url") && !SafeURL(v) {
				return fmt.Errorf("invalid list URL")
			}
			if child.Type == "select" && v != "" && !contains(child.Options, v) {
				return fmt.Errorf("invalid list option")
			}
			if child.Type == "checkbox" && !contains([]string{"", "true", "false"}, v) {
				return fmt.Errorf("invalid list checkbox")
			}
			if child.Type == "number" && v != "" {
				n, e := strconv.Atoi(v)
				lo, hi := 0, 1000000
				if child.Min != nil {
					lo = *child.Min
				}
				if child.Max != nil {
					hi = *child.Max
				}
				if e != nil || strconv.Itoa(n) != v || n < lo || n > hi {
					return fmt.Errorf("invalid list number")
				}
			}
		}
	}
	return nil
}

// A rename preserves row IDs and order and never drops a nonempty merchant cell.
func migrateContentList(raw, kind string, target Field, mapping map[string]string) (string, error) {
	if raw == "" {
		return raw, nil
	}
	var rows []map[string]string
	if err := json.Unmarshal([]byte(raw), &rows); err != nil || rows == nil {
		return "", fmt.Errorf("فهرست قبلی قابل خواندن نیست")
	}
	allowed := map[string]bool{}
	for _, field := range target.ItemFields {
		allowed[field.Key] = true
	}
	for _, row := range rows {
		next := map[string]string{"id": row["id"]}
		assigned := map[string]string{}
		for key, value := range row {
			if key == "id" {
				continue
			}
			dest := key
			if mapped, ok := mapping[key]; ok {
				dest = mapped
			}
			if !allowed[dest] {
				if value != "" {
					return "", fmt.Errorf("ستون فهرست %s مقصد ندارد؛ نگاشت ستون‌ها را تکمیل کنید", key)
				}
				continue
			}
			if previous := assigned[dest]; previous != "" && previous != key {
				return "", fmt.Errorf("دو ستون فهرست به مقصد %s اشاره دارند", dest)
			}
			assigned[dest] = key
			next[dest] = value
		}
		for key := range row {
			delete(row, key)
		}
		for key, value := range next {
			row[key] = value
		}
	}
	data, err := json.Marshal(rows)
	if err != nil {
		return "", err
	}
	result := string(data)
	if len([]rune(result)) > 12000 {
		return "", fmt.Errorf("فهرست منتقل‌شده بیش از حد مجاز است")
	}
	if err = validateContentList(result, kind, target); err != nil {
		return "", fmt.Errorf("ستون‌ها یا مقادیر فهرست با مقصد سازگار نیستند: %w", err)
	}
	return result, nil
}

// Binding identity belongs to a row ID and cell key, not the serialized array.
// An unbound cell or row may change without freezing every cell in the list.
func sameListSources(before, after string) bool {
	sources := func(raw string) (map[string]string, bool) {
		result := map[string]string{}
		if raw == "" {
			return result, true
		}
		var rows []map[string]string
		if json.Unmarshal([]byte(raw), &rows) != nil || rows == nil {
			return nil, false
		}
		ids := map[string]bool{}
		for _, row := range rows {
			id := row["id"]
			if !ValidKey(id) || ids[id] {
				return nil, false
			}
			ids[id] = true
			for key, value := range row {
				if strings.Contains(value, "{{") {
					result[id+"/"+key] = value
				}
			}
		}
		return result, true
	}
	old, ok := sources(before)
	if !ok {
		return false
	}
	next, ok := sources(after)
	if !ok || len(old) != len(next) {
		return false
	}
	for key, value := range old {
		if next[key] != value {
			return false
		}
	}
	return true
}

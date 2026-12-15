package storefront

import (
	"encoding/json"
	"fmt"
	"strings"
)

// PageDefinition is supplied by the theme, never designed in the admin panel.
type PageDefinition struct {
	Kind       string            `json:"kind"`
	Key        string            `json:"key"`
	Name       string            `json:"name"`
	Document   Document          `json:"document"`
	SectionMap map[string]string `json:"section_map,omitempty"`
	FieldMap   []FieldMapping    `json:"field_map,omitempty"`
}
type FieldMapping struct {
	ItemMap     map[string]string `json:"item_map,omitempty"`
	FromSection string            `json:"from_section"`
	FromField   string            `json:"from_field"`
	ToSection   string            `json:"to_section"`
	ToField     string            `json:"to_field"`
}

func ValidatePages(pages []PageDefinition, m Manifest) error {
	if len(pages) > 30 {
		return fmt.Errorf("حداکثر ۳۰ صفحه در بسته مجاز است")
	}
	seen := map[string]bool{}
	for _, p := range pages {
		key := p.Kind + "/" + p.Key
		if !ValidKind(p.Kind) || !ValidKey(p.Key) || (p.Kind != "page" && p.Key != "default") || p.Name == "" || len([]rune(p.Name)) > 120 || seen[key] || p.Document.Theme != m.ID || p.Document.ThemeVersion != m.Version {
			return fmt.Errorf("تعریف صفحه یا نسخه قالب معتبر نیست: %s", key)
		}
		seen[key] = true
		raw, _ := json.Marshal(p.Document)
		if len(raw) > 256<<10 {
			return fmt.Errorf("حجم صفحه بیش از حد مجاز است")
		}
		if err := p.Document.ValidateWith(p.Kind, m.Definitions()); err != nil {
			return fmt.Errorf("صفحه %s معتبر نیست: %w", key, err)
		}
		targets := map[string]Section{}
		for _, s := range p.Document.Sections {
			targets[s.ID] = s
		}
		used := map[string]bool{}
		for from, to := range p.SectionMap {
			if !ValidKey(from) || targets[to].ID == "" || used[to] {
				return fmt.Errorf("نگاشت بخش معتبر نیست")
			}
			used[to] = true
		}
		defs := map[string]Definition{}
		for _, d := range m.Definitions() {
			defs[d.Type] = d
		}
		fields := map[string]bool{}
		sources := map[string]bool{}
		for _, f := range p.FieldMap {
			source := f.FromSection + "/" + f.FromField
			target := f.ToSection + "/" + f.ToField
			allowed := false
			for _, field := range defs[targets[f.ToSection].Type].Fields {
				if field.Key == f.ToField {
					allowed = true
				}
			}
			if !ValidKey(f.FromSection) || !ValidKey(f.FromField) || !allowed || fields[target] || sources[source] {
				return fmt.Errorf("نگاشت فیلد معتبر نیست")
			}
			if len(f.ItemMap) > 0 {
				var targetField Field
				for _, field := range defs[targets[f.ToSection].Type].Fields {
					if field.Key == f.ToField {
						targetField = field
					}
				}
				if targetField.Type != "list" || len(f.ItemMap) > 12 {
					return fmt.Errorf("نگاشت ستون فقط برای فهرست مجاز است")
				}
				usedItems := map[string]bool{}
				allowedItems := map[string]bool{}
				for _, field := range targetField.ItemFields {
					allowedItems[field.Key] = true
				}
				for from, to := range f.ItemMap {
					if !ValidKey(from) || from == "id" || !allowedItems[to] || usedItems[to] {
						return fmt.Errorf("نگاشت ستون فهرست معتبر نیست")
					}
					usedItems[to] = true
				}
			}
			fields[target] = true
			sources[source] = true
		}
	}
	return nil
}

func isSource(value string) bool {
	key, ok := strings.CutPrefix(value, "{{")
	if !ok {
		return false
	}
	key, ok = strings.CutSuffix(key, "}}")
	return ok && bindingTypes[key] != ""
}

// MigratePage preserves merchant values, SEO and repeated content. Any value
// without a destination stops activation; it is never silently discarded.
func MigratePage(old Document, p PageDefinition, m Manifest) (Document, error) {
	raw, _ := json.Marshal(p.Document)
	var next Document
	if err := json.Unmarshal(raw, &next); err != nil {
		return next, err
	}
	next.SEO = old.SEO
	defs := map[string]Definition{}
	for _, d := range m.Definitions() {
		defs[d.Type] = d
	}
	targets := map[string]*Section{}
	for i := range next.Sections {
		targets[next.Sections[i].ID] = &next.Sections[i]
	}
	assigned := map[string]string{}
	visibilityAssigned := map[string]string{}
	for _, s := range old.Sections {
		targetID := s.ID
		if mapped, ok := p.SectionMap[s.ID]; ok {
			targetID = mapped
		}
		target := targets[targetID]
		// Implicit matching requires a stable section type; explicit mappings can
		// intentionally move content to a redesigned component.
		if target != nil && target.Type != s.Type && p.SectionMap[s.ID] == "" {
			target = nil
		}
		if target != nil {
			if previous := visibilityAssigned[target.ID]; previous != "" && previous != s.ID {
				return next, fmt.Errorf("وضعیت نمایش دو بخش به یک مقصد اشاره دارد: %s", target.ID)
			}
			visibilityAssigned[target.ID] = s.ID
			target.Hidden = s.Hidden
		} else if s.Hidden {
			return next, fmt.Errorf("بخش پنهان %s مقصد ندارد؛ برای حفظ وضعیت نمایش، نگاشت بخش را تکمیل کنید", s.ID)
		}
		for key, value := range s.Settings {
			// Bindings are part of the design, not merchant-authored text.
			// A new release may change, remove or replace one with a static field.
			if isSource(value) {
				continue
			}
			dest, destKey := target, key
			var itemMap map[string]string
			for _, mapping := range p.FieldMap {
				if mapping.FromSection == s.ID && mapping.FromField == key {
					dest = targets[mapping.ToSection]
					destKey = mapping.ToField
					itemMap = mapping.ItemMap
				}
			}
			if dest == nil {
				if value != "" {
					return next, fmt.Errorf("محتوای %s.%s مقصد ندارد؛ نگاشت قالب را تکمیل کنید", s.ID, key)
				}
				continue
			}
			allowed := false
			for _, field := range defs[dest.Type].Fields {
				if field.Key == destKey {
					allowed = true
				}
			}
			if !allowed {
				if value != "" {
					return next, fmt.Errorf("فیلد %s.%s در قالب جدید مقصد ندارد", s.ID, key)
				}
				continue
			}
			if isSource(dest.Settings[destKey]) {
				if value != "" {
					return next, fmt.Errorf("فیلد %s.%s به دادهٔ زنده متصل شده است. برای حفظ محتوای قبلی، آن را به یک فیلد ثابت نگاشت کنید", s.ID, key)
				}
				continue
			}
			destination := dest.ID + "/" + destKey
			source := s.ID + "/" + key
			if previous := assigned[destination]; previous != "" && previous != source {
				return next, fmt.Errorf("دو فیلد به یک مقصد نگاشت شده‌اند: %s", destination)
			}
			assigned[destination] = source
			for _, field := range defs[dest.Type].Fields {
				if field.Key == destKey && field.Type == "list" {
					migrated, err := migrateContentList(value, p.Kind, field, itemMap)
					if err != nil {
						return next, fmt.Errorf("فهرست %s.%s منتقل نشد: %w", s.ID, key, err)
					}
					value = migrated
				}
			}
			dest.Settings[destKey] = value
		}
		if len(s.Blocks) > 0 || (target != nil && (target.Type == s.Type || p.SectionMap[s.ID] != "") && defs[target.Type].Blocks) {
			if target == nil || !defs[target.Type].Blocks {
				return next, fmt.Errorf("محتوای تکراری بخش %s مقصد ندارد", s.ID)
			}
			destination := target.ID + "/blocks"
			if assigned[destination] != "" {
				return next, fmt.Errorf("نگاشت محتوای تکراری تداخل دارد")
			}
			assigned[destination] = s.ID
			target.Blocks = append([]Block{}, s.Blocks...)
		}
	}
	if err := next.ValidateWith(p.Kind, m.Definitions()); err != nil {
		return next, fmt.Errorf("محتوای فعلی با فیلدهای قالب جدید سازگار نیست: %w", err)
	}
	return next, nil
}
func FindPage(pages []PageDefinition, kind, key string) *PageDefinition {
	for i := range pages {
		if pages[i].Kind == kind && pages[i].Key == key {
			return &pages[i]
		}
	}
	return nil
}

// PageScope identifies the same page in the review report and deployment queue.
// Named content pages without a corresponding package entry keep their UUID,
// even when the merchant chose "default" as their slug.
func PageScope(pages []PageDefinition, id, kind, key string) string {
	if kind == "page" {
		if FindPage(pages, kind, key) != nil {
			return "page:" + key
		}
		return id
	}
	if key == "default" {
		return kind
	}
	return id
}

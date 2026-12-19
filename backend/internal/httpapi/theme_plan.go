package httpapi

import (
	"commerce-platform/backend/internal/storefront"
	"context"
	"encoding/json"
	"fmt"
	"github.com/go-chi/chi/v5"
	"net/http"
)

type themePlanPage struct {
	Scope      string `json:"scope"`
	Name       string `json:"name"`
	Kind       string `json:"kind"`
	Key        string `json:"key"`
	New        bool   `json:"new"`
	Required   bool   `json:"required"`
	Compatible bool   `json:"compatible"`
	Message    string `json:"message"`
}

func (s *Server) themeImportPlan(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !editorialUUID.MatchString(id) {
		problem(w, 404, "not_found", "بسته پیدا نشد.")
		return
	}
	plans, err := s.planThemePages(r.Context(), id)
	if templateError(w, err) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, map[string]any{"data": plans})
}

func (s *Server) planThemePages(ctx context.Context, id string) ([]themePlanPage, error) {
	var versions map[string]string
	var p themePackage
	var m storefront.Manifest
	if err := s.db.QueryRow(ctx, "SELECT package,manifest,CASE WHEN state IN ('ready','failed') AND operation='' THEN preview_versions END FROM storefront_theme_imports WHERE id=$1", id).Scan(&p, &m, &versions); err != nil {
		return nil, err
	}
	rows, e := s.db.Query(ctx, `SELECT id::text,kind,key,name,draft, (SELECT document FROM storefront_releases WHERE id=published_release_id) FROM storefront_templates ORDER BY kind,key`)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	plans := []themePlanPage{}
	seen := map[string]bool{}
	for rows.Next() {
		var id, kind, key, name string
		var draft storefront.Document
		var published json.RawMessage
		if err := rows.Scan(&id, &kind, &key, &name, &draft, &published); err != nil {
			return nil, err
		}
		seen[kind+"/"+key] = true
		scope := storefront.PageScope(p.Pages, id, kind, key)
		plan := themePlanPage{Scope: scope, Name: name, Kind: kind, Key: key, Compatible: true, Message: "محتوای موجود حفظ می‌شود."}
		if published == nil {
			if storefront.FindPage(p.Pages, kind, key) == nil {
				plan.Message = "فقط پیش‌نویس به قالب جدید منتقل می‌شود. صفحه منتشر نمی‌شود."
			} else {
				plan.Message = "محتوای اولیهٔ قالب منتشر می‌شود. پیش‌نویس شما جداگانه حفظ می‌شود."
			}
		}
		for _, raw := range []json.RawMessage{nil, published} {
			current := draft
			if raw != nil {
				// Decode into a fresh document. The draft's maps and omitted properties
				// must not leak into validation of the published version.
				current = storefront.Document{}
				if json.Unmarshal(raw, &current) != nil {
					plan.Compatible = false
					plan.Required = versions != nil
					plan.Message = "ساختار نسخه منتشرشده معتبر نیست."
					break
				}
			}
			if versions != nil && versions[current.Theme] != storefront.ThemeVersion(current.ThemeVersion) {
				plan.Required = true
			}
			if !plan.Compatible {
				continue
			}
			var err error
			if target := storefront.FindPage(p.Pages, kind, key); target != nil {
				_, err = storefront.MigratePage(current, *target, m)
			} else {
				current.Theme = m.ID
				current.ThemeVersion = m.Version
				err = current.ValidateWith(kind, m.Definitions())
			}
			if err != nil {
				plan.Compatible = false
				plan.Message = err.Error()
			}
		}
		plans = append(plans, plan)
	}
	if rows.Err() != nil {
		return nil, rows.Err()
	}
	for _, target := range p.Pages {
		if seen[target.Kind+"/"+target.Key] {
			continue
		}
		scope := target.Kind
		if target.Kind == "page" {
			scope = "page:" + target.Key
		}
		plans = append(plans, themePlanPage{Scope: scope, Name: target.Name, Kind: target.Kind, Key: target.Key, New: true, Compatible: true, Message: "صفحه جدید همراه قالب ایجاد می‌شود."})
	}
	return plans, nil
}

func validateThemeSelection(plans []themePlanPage, scopes []string) error {
	selected := map[string]bool{}
	for _, scope := range scopes {
		selected[scope] = true
	}
	for _, page := range plans {
		if !page.Compatible && (page.Required || selected[page.Scope]) {
			return fmt.Errorf("انتقال صفحهٔ «%s» نیاز به اصلاح دارد. سازگاری را دوباره بررسی کنید.", page.Name)
		}
		if page.Required && !selected[page.Scope] {
			return fmt.Errorf("صفحهٔ «%s» با نسخهٔ قبلی قابل نمایش نیست. آن را هم انتخاب کنید.", page.Name)
		}
		delete(selected, page.Scope)
	}
	if len(selected) > 0 {
		return fmt.Errorf("فهرست صفحه‌ها تغییر کرده است. سازگاری را دوباره بررسی کنید.")
	}
	return nil
}

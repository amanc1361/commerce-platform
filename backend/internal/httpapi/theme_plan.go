package httpapi

import (
	"commerce-platform/backend/internal/storefront"
	"encoding/json"
	"github.com/go-chi/chi/v5"
	"net/http"
)

type themePlanPage struct {
	Scope      string `json:"scope"`
	Name       string `json:"name"`
	Kind       string `json:"kind"`
	Key        string `json:"key"`
	New        bool   `json:"new"`
	Compatible bool   `json:"compatible"`
	Message    string `json:"message"`
}

func (s *Server) themeImportPlan(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !editorialUUID.MatchString(id) {
		problem(w, 404, "not_found", "بسته پیدا نشد.")
		return
	}
	var p themePackage
	var m storefront.Manifest
	if templateError(w, s.db.QueryRow(r.Context(), "SELECT package,manifest FROM storefront_theme_imports WHERE id=$1", id).Scan(&p, &m)) {
		return
	}
	rows, e := s.db.Query(r.Context(), `SELECT id::text,kind,key,name,draft, (SELECT document FROM storefront_releases WHERE id=published_release_id) FROM storefront_templates ORDER BY kind,key`)
	if templateError(w, e) {
		return
	}
	defer rows.Close()
	plans := []themePlanPage{}
	seen := map[string]bool{}
	for rows.Next() {
		var id, kind, key, name string
		var draft storefront.Document
		var published json.RawMessage
		if templateError(w, rows.Scan(&id, &kind, &key, &name, &draft, &published)) {
			return
		}
		seen[kind+"/"+key] = true
		scope := id
		if key == "default" && kind != "page" {
			scope = kind
		}
		if kind == "page" && storefront.FindPage(p.Pages, kind, key) != nil {
			scope = "page:" + key
		}
		plan := themePlanPage{Scope: scope, Name: name, Kind: kind, Key: key, Compatible: true, Message: "محتوای موجود حفظ می‌شود."}
		for _, raw := range []json.RawMessage{nil, published} {
			current := draft
			if raw != nil {
				if json.Unmarshal(raw, &current) != nil {
					plan.Compatible = false
					plan.Message = "ساختار نسخه منتشرشده معتبر نیست."
					break
				}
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
				break
			}
		}
		plans = append(plans, plan)
	}
	if templateError(w, rows.Err()) {
		return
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
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, map[string]any{"data": plans})
}

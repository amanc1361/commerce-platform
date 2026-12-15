package httpapi

import (
	"commerce-platform/backend/internal/storefront"
	"encoding/json"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"net/http"
)

func (s *Server) registeredThemes(r *http.Request) ([]storefront.Manifest, error) {
	manifests := []storefront.Manifest{storefront.Builtin("reference"), storefront.Builtin("classic")}
	rows, e := s.db.Query(r.Context(), `SELECT manifest FROM storefront_themes ORDER BY id,version`)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	for rows.Next() {
		var raw []byte
		var m storefront.Manifest
		if e = rows.Scan(&raw); e != nil {
			return nil, e
		}
		if e = json.Unmarshal(raw, &m); e != nil {
			return nil, e
		}
		manifests = append(manifests, m)
	}
	return manifests, rows.Err()
}
func (s *Server) adminThemeManifest(w http.ResponseWriter, r *http.Request) {
	manifests, e := s.registeredThemes(r)
	if templateError(w, e) {
		return
	}
	selected := "reference"
	if theme := r.URL.Query().Get("theme"); theme != "" {
		selected = theme
	}
	m, e := storefront.LoadManifest(r.Context(), s.db, selected, r.URL.Query().Get("version"))
	if templateError(w, e) {
		return
	}
	names := []string{}
	seen := map[string]bool{}
	for _, theme := range manifests {
		if !seen[theme.ID] {
			names = append(names, theme.ID)
			seen[theme.ID] = true
		}
	}
	write(w, 200, map[string]any{"data": map[string]any{"version": 1, "content_features": []string{"list-v1", "fallback-v1", "studio-handoff-v2"}, "themes": names, "manifests": manifests, "sections": m.Definitions()}})
}
func (s *Server) publicThemeManifest(w http.ResponseWriter, r *http.Request) {
	m, e := storefront.LoadManifest(r.Context(), s.db, chi.URLParam(r, "theme"), chi.URLParam(r, "version"))
	if templateError(w, e) {
		return
	}
	m.Sections = m.Definitions()
	m.Inherits = ""
	write(w, 200, map[string]any{"data": m})
}
func (s *Server) registerTheme(w http.ResponseWriter, r *http.Request) {
	var m storefront.Manifest
	r.Body = http.MaxBytesReader(w, r.Body, 128<<10)
	if decodeJSON(w, r, &m) != nil {
		return
	}
	if e := m.Validate(); e != nil {
		problem(w, 422, "invalid_manifest", "شناسنامه قالب یا تعریف فیلدها معتبر نیست.")
		return
	}
	for i := range m.Sections {
		if m.Sections[i].Fields == nil {
			m.Sections[i].Fields = []storefront.Field{}
		}
	}
	raw, _ := json.Marshal(m)
	claims, _ := s.currentUser(r)
	tag, e := s.db.Exec(r.Context(), `INSERT INTO storefront_themes(id,version,manifest,actor_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, m.ID, m.Version, raw, claims.UserID)
	if templateError(w, e) {
		return
	}
	if tag.RowsAffected() == 0 {
		var same bool
		e = s.db.QueryRow(r.Context(), `SELECT manifest=$3::jsonb FROM storefront_themes WHERE id=$1 AND version=$2`, m.ID, m.Version, raw).Scan(&same)
		if templateError(w, e) {
			return
		}
		if !same {
			problem(w, 409, "immutable_theme_version", "این نسخه قبلاً ثبت شده است؛ برای تغییر شناسنامه شماره نسخه جدید بدهید.")
			return
		}
	}
	write(w, 200, map[string]any{"data": m})
}
func (s *Server) storefrontRules(w http.ResponseWriter, r *http.Request) {
	type rule struct {
		ID                 string `json:"id"`
		CategoryID         string `json:"category_id" db:"category_id"`
		TemplateID         string `json:"template_id" db:"template_id"`
		IncludeDescendants bool   `json:"include_descendants" db:"include_descendants"`
		Priority           int    `json:"priority"`
	}
	if r.Method == http.MethodDelete {
		if !editorialUUID.MatchString(chi.URLParam(r, "id")) {
			problem(w, 422, "invalid_rule", "شناسه معتبر نیست.")
			return
		}
		_, e := s.db.Exec(r.Context(), `DELETE FROM storefront_template_rules WHERE id=$1`, chi.URLParam(r, "id"))
		if templateError(w, e) {
			return
		}
		write(w, 200, map[string]any{"data": true})
		return
	}
	if r.Method == http.MethodPut {
		var in rule
		if decodeJSON(w, r, &in) != nil {
			return
		}
		if !editorialUUID.MatchString(in.CategoryID) || !editorialUUID.MatchString(in.TemplateID) || in.Priority < 0 || in.Priority > 1000 {
			problem(w, 422, "invalid_rule", "دسته، قالب و اولویت را بررسی کنید.")
			return
		}
		tag, e := s.db.Exec(r.Context(), `INSERT INTO storefront_template_rules(category_id,template_id,include_descendants,priority) SELECT c.id,t.id,$3,$4 FROM categories c CROSS JOIN storefront_templates t WHERE c.id=$1 AND t.id=$2 AND t.kind='product' AND t.published_release_id IS NOT NULL ON CONFLICT(category_id) DO UPDATE SET template_id=EXCLUDED.template_id,include_descendants=EXCLUDED.include_descendants,priority=EXCLUDED.priority,updated_at=now()`, in.CategoryID, in.TemplateID, in.IncludeDescendants, in.Priority)
		if templateError(w, e) {
			return
		}
		if tag.RowsAffected() == 0 {
			problem(w, 422, "invalid_rule", "دسته موجود و قالب محصول منتشرشده را انتخاب کنید.")
			return
		}
		write(w, 200, map[string]any{"data": in})
		return
	}
	rows, e := s.db.Query(r.Context(), `SELECT id::text,category_id::text,template_id::text,include_descendants,priority FROM storefront_template_rules ORDER BY priority DESC,updated_at DESC`)
	if templateError(w, e) {
		return
	}
	items, e := pgx.CollectRows(rows, pgx.RowToStructByName[rule])
	if templateError(w, e) {
		return
	}
	if items == nil {
		items = []rule{}
	}
	write(w, 200, map[string]any{"data": items})
}
func (s *Server) storefrontRevision(w http.ResponseWriter, r *http.Request) {
	var epoch string
	var catalog, content int64
	e := s.db.QueryRow(r.Context(), `SELECT epoch::text,catalog_revision,content_revision FROM storefront_state WHERE singleton`).Scan(&epoch, &catalog, &content)
	if templateError(w, e) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, map[string]any{"data": map[string]any{"epoch": epoch, "catalog": catalog, "content": content}})
}

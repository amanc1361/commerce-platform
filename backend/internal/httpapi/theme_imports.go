package httpapi

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"commerce-platform/backend/internal/storefront"
	"github.com/go-chi/chi/v5"
)

type themePackage struct {
	Pages        []storefront.PageDefinition `json:"page_definitions,omitempty"`
	Format       int                         `json:"format_version"`
	ID           string                      `json:"id"`
	Label        string                      `json:"label"`
	Version      string                      `json:"version"`
	Contract     int                         `json:"contract_version"`
	Image        string                      `json:"image"`
	Digest       string                      `json:"digest"`
	Platform     string                      `json:"platform"`
	ManifestPath string                      `json:"manifest_path"`
	Capabilities map[string]string           `json:"capabilities,omitempty"`
}

var imageRef = regexp.MustCompile(`^[a-z0-9]+(?:[.-][a-z0-9]+)+(?::[0-9]{1,5})?/(?:[a-z0-9]+(?:[._-][a-z0-9]+)*/)*[a-z0-9]+(?:[._-][a-z0-9]+)*:[0-9]+\.[0-9]+\.[0-9]+$`)
var imageDigest = regexp.MustCompile(`^sha256:[0-9a-f]{64}$`)

func strictDecode(raw []byte, v any) error {
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if e := d.Decode(v); e != nil {
		return e
	}
	if d.Decode(new(any)) != io.EOF {
		return errors.New("trailing JSON")
	}
	return nil
}
func parseThemeArchive(raw []byte) (p themePackage, m storefront.Manifest, err error) {
	invalid := errors.New("invalid theme archive")
	z, e := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if e != nil || (len(z.File) != 4 && len(z.File) != 5) {
		return p, m, invalid
	}
	var pages []storefront.PageDefinition
	limits := map[string]uint64{"page-definitions.json": 1 << 20, "commerce-theme.json": 4096, "manifest.json": 128 << 10, "preview.webp": 2 << 20, "README.md": 64 << 10}
	for _, f := range z.File {
		n, ok := limits[f.Name]
		if !ok || !f.Mode().IsRegular() || f.UncompressedSize64 > n {
			return p, m, invalid
		}
		delete(limits, f.Name)
		stream, e := f.Open()
		if e != nil {
			return p, m, invalid
		}
		b, e := io.ReadAll(io.LimitReader(stream, int64(n+1)))
		stream.Close()
		if e != nil || uint64(len(b)) > n {
			return p, m, invalid
		}
		switch f.Name {
		case "commerce-theme.json":
			err = strictDecode(b, &p)
		case "manifest.json":
			err = strictDecode(b, &m)
		case "page-definitions.json":
			err = strictDecode(b, &pages)
		case "preview.webp":
			if len(b) < 12 || string(b[:4]) != "RIFF" || string(b[8:12]) != "WEBP" {
				return p, m, invalid
			}
		}
		if err != nil {
			return p, m, invalid
		}
	}
	if _, missing := limits["commerce-theme.json"]; missing {
		return p, m, invalid
	}
	if _, missing := limits["manifest.json"]; missing {
		return p, m, invalid
	}
	if _, missing := limits["preview.webp"]; missing {
		return p, m, invalid
	}
	if _, missing := limits["README.md"]; missing {
		return p, m, invalid
	}
	p.Pages = pages
	if storefront.ValidatePages(pages, m) != nil {
		return p, m, invalid
	}
	for _, section := range m.Sections {
		if section.Fields == nil {
			return p, m, invalid
		}
	}
	if m.Validate() != nil || m.Sections == nil || p.Format != 1 || p.Contract != 1 || p.ID != m.ID || p.Label != m.Label || p.Version != m.Version || !imageRef.MatchString(p.Image) || !strings.HasSuffix(p.Image, ":"+p.Version) || !imageDigest.MatchString(p.Digest) || p.Platform != "linux/amd64" || p.ManifestPath != "/api/commerce/manifest" {
		return p, m, invalid
	}
	if len(p.Capabilities) > 30 {
		return p, m, invalid
	}
	for key, route := range p.Capabilities {
		if !regexp.MustCompile(`^[a-z][a-z0-9_-]{0,40}$`).MatchString(key) || len(route) > 160 || !strings.HasPrefix(route, "/") || strings.HasPrefix(route, "//") || strings.ContainsAny(route, ".\\?\r\n") {
			return p, m, invalid
		}
	}
	return p, m, nil
}
func (s *Server) themeImportRoutes(r chi.Router) {
	admin := r.With(s.requireAccessAdministrator, s.requireAnyPermission("settings.write"))
	admin.Get("/storefront/imports/{id}/plan", s.themeImportPlan)
	admin.Get("/storefront/imports/status", s.themeImportStatus)
	admin.Get("/storefront/imports", s.themeImports)
	admin.Post("/storefront/imports", s.themeImports)
	admin.With(s.requireAnyPermission("content.write")).Post("/storefront/imports/{id}/{action}", s.themeImportAction)
}
func (s *Server) themeImports(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if r.Method == "GET" {
		var rows json.RawMessage
		err := s.db.QueryRow(ctx, `SELECT COALESCE(jsonb_agg(to_jsonb(i) ORDER BY created_at DESC),'[]') FROM (SELECT id,package,state,operation,scope,preview_url,message,created_at,updated_at FROM storefront_theme_imports ORDER BY created_at DESC LIMIT 100) i`).Scan(&rows)
		if !templateError(w, err) {
			write(w, 200, map[string]any{"data": rows})
		}
		return
	}
	raw, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 3<<20))
	if e != nil {
		problem(w, 413, "size", "حجم بسته بیش از حد مجاز است.")
		return
	}
	p, m, e := parseThemeArchive(raw)
	if e != nil {
		problem(w, 422, "package", "ساختار بسته، شناسنامه یا معماری معتبر نیست.")
		return
	}
	claims, _ := s.currentUser(r)
	var id string
	e = s.db.QueryRow(ctx, `WITH imported AS (INSERT INTO storefront_theme_imports(package,manifest,actor) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id), logged AS (INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,metadata) SELECT $3,'theme.upload','storefront_theme_import',id,jsonb_build_object('id',$1::jsonb->>'id','version',$1::jsonb->>'version') FROM imported) SELECT id FROM imported`, p, m, claims.UserID).Scan(&id)
	if e != nil {
		problem(w, 409, "import", "ذخیره بسته انجام نشد؛ نسخه‌های ثبت‌شده را بررسی کنید.")
		return
	}
	write(w, 201, map[string]any{"data": id})
}
func (s *Server) themeImportAction(w http.ResponseWriter, r *http.Request) {
	id, action := chi.URLParam(r, "id"), chi.URLParam(r, "action")
	states := map[string][]string{"prepare": {"uploaded", "failed", "ready"}, "activate": {"ready"}, "rollback": {"active"}}
	allowed, ok := states[action]
	if !ok || !editorialUUID.MatchString(id) {
		problem(w, 404, "action", "عملیات پیدا نشد.")
		return
	}
	var in struct {
		Scope []string `json:"scope"`
	}
	if decodeJSON(w, r, &in) != nil {
		return
	}
	if action == "activate" || action == "prepare" {
		if len(in.Scope) == 0 || len(in.Scope) > 100 {
			problem(w, 422, "scope", "دامنه فعال‌سازی را انتخاب کنید.")
			return
		}
		seen := map[string]bool{}
		for _, k := range in.Scope {
			if seen[k] {
				problem(w, 422, "scope", "انتخاب تکراری است.")
				return
			}
			seen[k] = true
			if k != "home" && k != "category" && k != "product" && !editorialUUID.MatchString(k) && !(strings.HasPrefix(k, "page:") && storefront.ValidKey(strings.TrimPrefix(k, "page:"))) {
				problem(w, 422, "scope", "دامنه نامعتبر است.")
				return
			}
		}
	}
	if action == "activate" || action == "prepare" {
		plans, err := s.planThemePages(r.Context(), id)
		if templateError(w, err) {
			return
		}
		if err := validateThemeSelection(plans, in.Scope); err != nil {
			problem(w, 409, "theme_selection", err.Error())
			return
		}
	}
	var workerVersion string
	err := s.db.QueryRow(r.Context(), "SELECT version FROM storefront_theme_worker WHERE singleton AND heartbeat_at>now()-interval '45 seconds'").Scan(&workerVersion)
	if err != nil || !supportsScopedPreview(workerVersion) {
		problem(w, 409, "worker_upgrade", "برای پیش‌نمایش انتخاب صفحات و بررسی سلامت پس از انتشار و بازگشت، سرویس استقرار نسخه ۰.۵ یا جدیدتر لازم است.")
		return
	}
	claims, _ := s.currentUser(r)
	tx, e := s.db.Begin(r.Context())
	if templateError(w, e) {
		return
	}
	defer tx.Rollback(r.Context())
	var locked bool
	if templateError(w, tx.QueryRow(r.Context(), "SELECT pg_try_advisory_xact_lock(77031051)").Scan(&locked)) {
		return
	}
	if !locked {
		problem(w, 409, "busy", "عملیات قالب در جریان است؛ پس از پایان آن وضعیت را تازه کنید.")
		return
	}
	tag, e := tx.Exec(r.Context(), `UPDATE storefront_theme_imports SET operation=$2,actor=$3,preview_versions=CASE WHEN $2='prepare' THEN NULL ELSE preview_versions END,scope=CASE WHEN $2='prepare' THEN $4 ELSE scope END,message='',updated_at=now() WHERE id=$1 AND operation='' AND state=ANY($5) AND ($2<>'activate' OR (scope @> $4::text[] AND scope <@ $4::text[])) AND NOT EXISTS(SELECT 1 FROM storefront_theme_imports pending WHERE pending.id<>$1 AND pending.operation<>'')`, id, action, claims.UserID, in.Scope, allowed)
	if templateError(w, e) {
		return
	}
	if tag.RowsAffected() != 1 {
		problem(w, 409, "state", "عملیات دیگری در جریان است یا وضعیت و انتخاب صفحات تغییر کرده است؛ وضعیت را تازه کنید و پیش‌نمایش همین انتخاب را آماده کنید.")
		return
	}
	if templateError(w, tx.Commit(r.Context())) {
		return
	}
	write(w, 202, map[string]any{"data": true})
}

func supportsScopedPreview(version string) bool {
	parts := strings.Split(version, ".")
	if len(parts) != 3 {
		return false
	}
	values := [3]int{}
	for i, part := range parts {
		n, err := strconv.Atoi(part)
		if err != nil || n < 0 {
			return false
		}
		values[i] = n
	}
	return values[0] > 0 || values[1] >= 5
}

func (s *Server) themeImportStatus(w http.ResponseWriter, r *http.Request) {
	var online bool
	var version string
	err := s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM storefront_theme_worker WHERE singleton AND heartbeat_at > now()-interval '45 seconds'),coalesce((SELECT version FROM storefront_theme_worker WHERE singleton AND heartbeat_at > now()-interval '45 seconds'),'')`).Scan(&online, &version)
	if !templateError(w, err) {
		write(w, 200, map[string]any{"data": map[string]any{"online": online, "version": version, "list_content": online && supportsListContent(version), "scoped_preview": online && supportsScopedPreview(version)}})
	}
}

func supportsPageDefinitions(version string) bool {
	parts := strings.Split(version, ".")
	if len(parts) != 3 {
		return false
	}
	major, e := strconv.Atoi(parts[0])
	if e != nil {
		return false
	}
	minor, e := strconv.Atoi(parts[1])
	if e != nil {
		return false
	}
	return major > 0 || (major == 0 && minor >= 3)
}

func supportsListContent(version string) bool {
	parts := strings.Split(version, ".")
	if len(parts) != 3 {
		return false
	}
	major, e := strconv.Atoi(parts[0])
	if e != nil || major < 0 {
		return false
	}
	minor, e := strconv.Atoi(parts[1])
	if e != nil || minor < 0 {
		return false
	}
	patch, e := strconv.Atoi(parts[2])
	if e != nil || patch < 0 {
		return false
	}
	return major > 0 || minor >= 4
}

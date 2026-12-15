package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"commerce-platform/backend/internal/storefront"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type storefrontTemplate struct {
	ID                 string              `json:"id"`
	Kind               string              `json:"kind"`
	Key                string              `json:"key"`
	Name               string              `json:"name"`
	Document           storefront.Document `json:"document"`
	Revision           int64               `json:"revision"`
	PublishedReleaseID *string             `json:"published_release_id"`
	UpdatedAt          time.Time           `json:"updated_at"`
}

const templateColumns = `id::text,kind,key,name,draft,revision,published_release_id::text,updated_at`

func scanTemplate(row interface{ Scan(...any) error }) (storefrontTemplate, error) {
	var t storefrontTemplate
	var raw []byte
	e := row.Scan(&t.ID, &t.Kind, &t.Key, &t.Name, &raw, &t.Revision, &t.PublishedReleaseID, &t.UpdatedAt)
	if e == nil {
		e = json.Unmarshal(raw, &t.Document)
	}
	return t, e
}
func (s *Server) storefrontPublicRoutes(r chi.Router) {
	r.Get("/storefront/templates/resolve", s.resolveStorefrontTemplate)
	r.Get("/storefront/revision", s.storefrontRevision)
	r.Get("/storefront/themes/{theme}/{version}", s.publicThemeManifest)
	r.Get("/storefront/pages", s.storefrontPages)
	r.Get("/storefront/index-policy", s.storefrontIndexPolicy)
	r.Get("/storefront/previews/{id}", s.storefrontPreview)
}

// Index policy is read in one query so large sitemaps do not fetch every template.
func (s *Server) storefrontIndexPolicy(w http.ResponseWriter, r *http.Request) {
	rows, e := s.db.Query(r.Context(), `SELECT t.kind,'' AS resource_key,COALESCE((p.document->'seo'->>'noindex')::boolean,false) AS noindex
 FROM storefront_templates t JOIN storefront_releases p ON p.id=t.published_release_id WHERE t.key='default' AND t.kind<>'page'
 UNION ALL SELECT a.kind,a.resource_key,COALESCE((p.document->'seo'->>'noindex')::boolean,false)
 FROM storefront_assignments a JOIN storefront_templates t ON t.id=a.template_id JOIN storefront_releases p ON p.id=t.published_release_id WHERE a.kind='category'
 UNION ALL SELECT 'product',pr.slug,COALESCE((p.document->'seo'->>'noindex')::boolean,false) FROM products pr JOIN storefront_templates t ON t.id=storefront_template_for('product',pr.slug) JOIN storefront_releases p ON p.id=t.published_release_id WHERE pr.state='active' AND t.key<>'default'`)
	if templateError(w, e) {
		return
	}
	type policy struct {
		Kind        string `json:"kind"`
		ResourceKey string `json:"resource_key" db:"resource_key"`
		Noindex     bool   `json:"noindex"`
	}
	items, e := pgx.CollectRows(rows, pgx.RowToStructByName[policy])
	if templateError(w, e) {
		return
	}
	if items == nil {
		items = []policy{}
	}
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, map[string]any{"data": items})
}
func (s *Server) storefrontAdminRoutes(r chi.Router) {
	s.themeImportRoutes(r)
	read := s.requireAnyPermission("content.read")
	edit := s.requireAnyPermission("content.write")
	r.With(read).Get("/storefront/manifest", s.adminThemeManifest)
	r.With(s.requireAnyPermission("settings.write")).Post("/storefront/themes", s.registerTheme)
	r.With(read).Get("/storefront/rules", s.storefrontRules)
	r.With(edit).Put("/storefront/rules", s.storefrontRules)
	r.With(edit).Delete("/storefront/rules/{id}", s.storefrontRules)

	r.With(read).Get("/storefront/templates", s.adminStorefrontTemplates)
	r.With(s.requireAnyPermission("settings.write")).Post("/storefront/templates", s.adminStorefrontTemplates)
	r.With(read).Get("/storefront/templates/{id}", s.adminStorefrontTemplate)
	r.With(s.requireAnyPermission("settings.write")).Put("/storefront/templates/{id}", s.adminStorefrontTemplate)
	r.With(edit).Put("/storefront/templates/{id}/content", s.adminStorefrontTemplate)
	r.With(edit).Post("/storefront/templates/{id}/publish", s.publishStorefrontTemplate)
	r.With(read).Post("/storefront/templates/{id}/preview", s.createStorefrontPreview)
	r.With(read).Get("/storefront/templates/{id}/releases", s.storefrontReleases)
	r.With(edit).Post("/storefront/templates/{id}/restore", s.restoreStorefrontRelease)
	r.With(read).Get("/storefront/assignments", s.storefrontAssignments)
	r.With(edit).Put("/storefront/assignments", s.storefrontAssignments)
}
func templateError(w http.ResponseWriter, e error) bool {
	if e == nil {
		return false
	}
	if errors.Is(e, pgx.ErrNoRows) {
		problem(w, 404, "template_not_found", "قالب یا نسخه موردنظر پیدا نشد.")
	} else {
		problem(w, 500, "template_failed", "عملیات قالب انجام نشد.")
	}
	return true
}
func (s *Server) adminStorefrontTemplates(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPost {
		var in struct {
			Kind     string              `json:"kind"`
			Key      string              `json:"key"`
			Name     string              `json:"name"`
			Document storefront.Document `json:"document"`
		}
		if decodeJSON(w, r, &in) != nil {
			return
		}
		in.Name = strings.TrimSpace(in.Name)
		if !storefront.ValidKey(in.Key) || in.Name == "" || len([]rune(in.Name)) > 120 || storefront.ValidateDocument(r.Context(), s.db, in.Document, in.Kind) != nil {
			problem(w, 422, "invalid_template", "نام، شناسه و ساختار قالب را بررسی کنید.")
			return
		}
		raw, _ := json.Marshal(in.Document)
		t, e := scanTemplate(s.db.QueryRow(r.Context(), `INSERT INTO storefront_templates(kind,key,name,draft) VALUES($1,$2,$3,$4) ON CONFLICT(kind,key) DO NOTHING RETURNING `+templateColumns, in.Kind, in.Key, in.Name, raw))
		if errors.Is(e, pgx.ErrNoRows) {
			problem(w, 409, "duplicate_template", "شناسه این قالب قبلاً ثبت شده است.")
			return
		}
		if templateError(w, e) {
			return
		}
		write(w, 201, map[string]any{"data": t})
		return
	}
	rows, e := s.db.Query(r.Context(), `SELECT `+templateColumns+` FROM storefront_templates ORDER BY kind,name`)
	if templateError(w, e) {
		return
	}
	defer rows.Close()
	list := []storefrontTemplate{}
	for rows.Next() {
		t, e := scanTemplate(rows)
		if templateError(w, e) {
			return
		}
		list = append(list, t)
	}
	if templateError(w, rows.Err()) {
		return
	}
	write(w, 200, map[string]any{"data": list})
}
func (s *Server) adminStorefrontTemplate(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !editorialUUID.MatchString(id) {
		problem(w, 404, "not_found", "قالب پیدا نشد.")
		return
	}
	t, e := scanTemplate(s.db.QueryRow(r.Context(), `SELECT `+templateColumns+` FROM storefront_templates WHERE id=$1`, id))
	if templateError(w, e) {
		return
	}
	if r.Method == http.MethodPut {
		var in struct {
			Revision int64               `json:"revision"`
			Document storefront.Document `json:"document"`
		}
		r.Body = http.MaxBytesReader(w, r.Body, 256<<10)
		if decodeJSON(w, r, &in) != nil {
			return
		}
		manifest, manifestErr := storefront.LoadManifest(r.Context(), s.db, t.Document.Theme, t.Document.ThemeVersion)
		if templateError(w, manifestErr) {
			return
		}
		if strings.HasSuffix(r.URL.Path, "/content") && !storefront.SameContentStructureWith(t.Document, in.Document, manifest.Definitions()) {
			problem(w, 422, "structure_locked", "ساختار صفحه و منابع داده در پروژه قالب تعیین می‌شوند؛ فقط محتوا و سئو قابل ویرایش است.")
			return
		}
		if storefront.ValidateDocument(r.Context(), s.db, in.Document, t.Kind) != nil {
			problem(w, 422, "invalid_document", "ساختار بخش‌ها یا اطلاعات قالب معتبر نیست.")
			return
		}
		raw, _ := json.Marshal(in.Document)
		t, e = scanTemplate(s.db.QueryRow(r.Context(), `UPDATE storefront_templates SET draft=$1,revision=revision+1,updated_at=now() WHERE id=$2 AND revision=$3 RETURNING `+templateColumns, raw, id, in.Revision))
		if errors.Is(e, pgx.ErrNoRows) {
			problem(w, 409, "revision_conflict", "قالب در جای دیگری تغییر کرده است؛ نسخه جدید را دریافت کنید.")
			return
		}
		if templateError(w, e) {
			return
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, map[string]any{"data": t})
}
func (s *Server) publishStorefrontTemplate(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !editorialUUID.MatchString(id) {
		problem(w, 404, "not_found", "قالب پیدا نشد.")
		return
	}
	var in struct {
		Revision int64 `json:"revision"`
	}
	if decodeJSON(w, r, &in) != nil {
		return
	}
	tx, e := s.db.Begin(r.Context())
	if templateError(w, e) {
		return
	}
	defer tx.Rollback(r.Context())
	t, e := scanTemplate(tx.QueryRow(r.Context(), `SELECT `+templateColumns+` FROM storefront_templates WHERE id=$1 FOR UPDATE`, id))
	if templateError(w, e) {
		return
	}
	if in.Revision != t.Revision {
		problem(w, 409, "revision_conflict", "ابتدا آخرین تغییرات قالب را ذخیره کنید.")
		return
	}
	if storefront.ValidateDocument(r.Context(), tx, t.Document, t.Kind) != nil {
		problem(w, 422, "invalid_document", "قالب معتبر نیست.")
		return
	}
	claims, _ := s.currentUser(r)
	raw, _ := json.Marshal(t.Document)
	var release string
	e = tx.QueryRow(r.Context(), `INSERT INTO storefront_releases(template_id,draft_revision,document,actor_id) VALUES($1,$2,$3,$4) ON CONFLICT(template_id,draft_revision) DO NOTHING RETURNING id::text`, id, t.Revision, raw, claims.UserID).Scan(&release)
	if errors.Is(e, pgx.ErrNoRows) {
		e = tx.QueryRow(r.Context(), `SELECT id::text FROM storefront_releases WHERE template_id=$1 AND draft_revision=$2`, id, t.Revision).Scan(&release)
	}
	if templateError(w, e) {
		return
	}
	_, e = tx.Exec(r.Context(), `UPDATE storefront_templates SET published_release_id=$2,updated_at=now() WHERE id=$1`, id, release)
	if templateError(w, e) {
		return
	}
	if templateError(w, tx.Commit(r.Context())) {
		return
	}
	write(w, 200, map[string]any{"data": map[string]any{"release_id": release, "revision": t.Revision}})
}
func (s *Server) resolveStorefrontTemplate(w http.ResponseWriter, r *http.Request) {
	kind := r.URL.Query().Get("kind")
	resource := r.URL.Query().Get("resource")
	if !storefront.ValidKind(kind) || len(resource) > 200 {
		problem(w, 422, "invalid_resource", "نوع صفحه معتبر نیست.")
		return
	}
	var document json.RawMessage
	var id, release string
	e := s.db.QueryRow(r.Context(), `SELECT t.id::text,p.id::text,p.document FROM storefront_templates t JOIN storefront_releases p ON p.id=t.published_release_id
 WHERE t.id=storefront_template_for($1,$2)`, kind, resource).Scan(&id, &release, &document)
	if templateError(w, e) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, map[string]any{"data": map[string]any{"id": id, "kind": kind, "release_id": release, "document": document}})
}
func (s *Server) createStorefrontPreview(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !editorialUUID.MatchString(id) {
		problem(w, 404, "not_found", "قالب پیدا نشد.")
		return
	}
	var revision int64
	e := s.db.QueryRow(r.Context(), `SELECT revision FROM storefront_templates WHERE id=$1`, id).Scan(&revision)
	if templateError(w, e) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, map[string]any{"data": map[string]any{"token": s.tokens.StorefrontPreviewToken(id, revision), "revision": revision, "expires_in": 900}})
}
func (s *Server) storefrontPreview(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	id := chi.URLParam(r, "id")
	revision, ok := s.tokens.VerifyStorefrontPreview(id, r.URL.Query().Get("token"))
	if !ok || !editorialUUID.MatchString(id) {
		problem(w, 404, "not_found", "پیش‌نمایش معتبر نیست یا مهلت آن پایان یافته است.")
		return
	}
	var raw json.RawMessage
	var kind string
	e := s.db.QueryRow(r.Context(), `SELECT kind,draft FROM storefront_templates WHERE id=$1 AND revision=$2`, id, revision).Scan(&kind, &raw)
	if templateError(w, e) {
		return
	}
	write(w, 200, map[string]any{"data": map[string]any{"id": id, "kind": kind, "document": raw, "revision": revision}})
}
func (s *Server) storefrontReleases(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !editorialUUID.MatchString(id) {
		problem(w, 404, "not_found", "قالب پیدا نشد.")
		return
	}
	rows, e := s.db.Query(r.Context(), `SELECT id::text,draft_revision,created_at FROM storefront_releases WHERE template_id=$1 ORDER BY created_at DESC,id LIMIT 30`, id)
	if templateError(w, e) {
		return
	}
	defer rows.Close()
	type release struct {
		ID        string    `json:"id"`
		Revision  int64     `json:"revision"`
		CreatedAt time.Time `json:"created_at"`
	}
	items := []release{}
	for rows.Next() {
		var item release
		if templateError(w, rows.Scan(&item.ID, &item.Revision, &item.CreatedAt)) {
			return
		}
		items = append(items, item)
	}
	if templateError(w, rows.Err()) {
		return
	}
	write(w, 200, map[string]any{"data": items})
}
func (s *Server) restoreStorefrontRelease(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in struct {
		ReleaseID string `json:"release_id"`
		Revision  int64  `json:"revision"`
	}
	if decodeJSON(w, r, &in) != nil {
		return
	}
	if !editorialUUID.MatchString(id) || !editorialUUID.MatchString(in.ReleaseID) {
		problem(w, 422, "invalid_release", "شناسه نسخه معتبر نیست.")
		return
	}
	tx, e := s.db.Begin(r.Context())
	if templateError(w, e) {
		return
	}
	defer tx.Rollback(r.Context())
	current, e := scanTemplate(tx.QueryRow(r.Context(), `SELECT `+templateColumns+` FROM storefront_templates WHERE id=$1 FOR UPDATE`, id))
	if templateError(w, e) {
		return
	}
	var document storefront.Document
	var raw json.RawMessage
	e = tx.QueryRow(r.Context(), `SELECT document FROM storefront_releases WHERE id=$1 AND template_id=$2`, in.ReleaseID, id).Scan(&raw)
	if templateError(w, e) {
		return
	}
	manifest, manifestErr := storefront.LoadManifest(r.Context(), tx, current.Document.Theme, current.Document.ThemeVersion)
	if templateError(w, manifestErr) {
		return
	}
	if json.Unmarshal(raw, &document) != nil || !storefront.SameContentStructureWith(current.Document, document, manifest.Definitions()) {
		problem(w, 422, "structure_locked", "این نسخه متعلق به ساختار دیگری است؛ بازگشت قالب را از بخش بسته‌های قالب انجام دهید.")
		return
	}
	if storefront.ValidateDocument(r.Context(), tx, document, current.Kind) != nil {
		problem(w, 422, "invalid_document", "محتوای نسخه قبلی با قالب فعال سازگار نیست.")
		return
	}
	t, e := scanTemplate(tx.QueryRow(r.Context(), `UPDATE storefront_templates SET draft=$1,revision=revision+1,updated_at=now() WHERE id=$2 AND revision=$3 RETURNING `+templateColumns, raw, id, in.Revision))
	if errors.Is(e, pgx.ErrNoRows) {
		problem(w, 409, "restore_conflict", "نسخه پیدا نشد یا قالب تغییر کرده است.")
		return
	}
	if templateError(w, e) {
		return
	}
	if templateError(w, tx.Commit(r.Context())) {
		return
	}
	write(w, 200, map[string]any{"data": t})
}
func (s *Server) storefrontAssignments(w http.ResponseWriter, r *http.Request) {
	type assignment struct {
		Kind        string `json:"kind"`
		ResourceKey string `json:"resource_key" db:"resource_key"`
		TemplateID  string `json:"template_id" db:"template_id"`
	}
	if r.Method == http.MethodPut {
		var in assignment
		if decodeJSON(w, r, &in) != nil {
			return
		}
		if (in.Kind != "product" && in.Kind != "category") || strings.TrimSpace(in.ResourceKey) == "" || len(in.ResourceKey) > 200 || !editorialUUID.MatchString(in.TemplateID) {
			problem(w, 422, "invalid_assignment", "قالب و محصول یا دسته را مشخص کنید.")
			return
		}
		tag, e := s.db.Exec(r.Context(), `INSERT INTO storefront_assignments(kind,resource_key,template_id) SELECT $1,$2,id FROM storefront_templates WHERE id=$3 AND kind=$1 AND published_release_id IS NOT NULL AND (($1='product' AND EXISTS(SELECT 1 FROM products WHERE slug=$2)) OR ($1='category' AND EXISTS(SELECT 1 FROM categories WHERE slug=$2))) ON CONFLICT(kind,resource_key) DO UPDATE SET template_id=EXCLUDED.template_id`, in.Kind, in.ResourceKey, in.TemplateID)
		if templateError(w, e) {
			return
		}
		if tag.RowsAffected() == 0 {
			problem(w, 422, "template_kind_mismatch", "نوع قالب با صفحه انتخاب‌شده هماهنگ نیست.")
			return
		}
		write(w, 200, map[string]any{"data": in})
		return
	}
	rows, e := s.db.Query(r.Context(), `SELECT kind,resource_key,template_id::text FROM storefront_assignments ORDER BY kind,resource_key`)
	if templateError(w, e) {
		return
	}
	items, e := pgx.CollectRows(rows, pgx.RowToStructByName[assignment])
	if templateError(w, e) {
		return
	}
	if items == nil {
		items = []assignment{}
	}
	write(w, 200, map[string]any{"data": items})
}
func (s *Server) storefrontPages(w http.ResponseWriter, r *http.Request) {
	rows, e := s.db.Query(r.Context(), `SELECT t.key,COALESCE(p.document->'seo'->>'title','') AS title FROM storefront_templates t JOIN storefront_releases p ON p.id=t.published_release_id WHERE t.kind='page' AND COALESCE((p.document->'seo'->>'noindex')::boolean,false)=false ORDER BY t.key`)
	if templateError(w, e) {
		return
	}
	type page struct {
		Key   string `json:"key"`
		Title string `json:"title"`
	}
	items, e := pgx.CollectRows(rows, pgx.RowToStructByName[page])
	if templateError(w, e) {
		return
	}
	if items == nil {
		items = []page{}
	}
	write(w, 200, map[string]any{"data": items})
}

package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type seoValues struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	Canonical   string `json:"canonical_url"`
	Robots      string `json:"robots"`
	Image       string `json:"og_image_url"`
}
type seoResource struct {
	ID          string    `json:"id"`
	Kind        string    `json:"kind"`
	Name        string    `json:"name"`
	Slug        string    `json:"slug"`
	SEO         seoValues `json:"seo"`
	Fingerprint string    `json:"fingerprint"`
	Issues      []string  `json:"issues"`
	Total       int       `json:"-"`
}
type seoChange struct {
	Before seoResource `json:"before"`
	After  seoValues   `json:"after"`
}

func seoTable(kind string) (string, string) {
	switch kind {
	case "product":
		return "products", "product_id"
	case "category":
		return "categories", "category_id"
	case "page":
		return "content_pages", "page_id"
	}
	return "", ""
}
func (s *Server) seoAllowed(w http.ResponseWriter, r *http.Request, kind string, edit bool) bool {
	table, _ := seoTable(kind)
	if table == "" {
		problem(w, 422, "invalid_kind", "نوع صفحه معتبر نیست.")
		return false
	}
	permission := "catalog.read"
	if kind == "page" {
		permission = "content.read"
	}
	if edit {
		permission = strings.TrimSuffix(permission, "read") + "write"
	}
	actor, ok := s.currentUser(r)
	if !ok {
		problem(w, 401, "unauthorized", "ابتدا وارد شوید.")
		return false
	}
	allowed, e := s.permissions.HasAny(r.Context(), actor.UserID, permission)
	if e != nil {
		problem(w, 500, "seo_failed", "بررسی دسترسی انجام نشد.")
		return false
	}
	if !allowed {
		problem(w, 403, "forbidden", "دسترسی کافی ندارید.")
		return false
	}
	return true
}
func seoFingerprint(row seoResource) string {
	raw, _ := json.Marshal(struct {
		ID, Kind, Name, Slug string
		SEO                  seoValues
	}{row.ID, row.Kind, row.Name, row.Slug, row.SEO})
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}
func seoIssues(row seoResource, duplicates, missingImage, missingAlt bool) []string {
	issues := []string{}
	if strings.TrimSpace(row.SEO.Title) == "" {
		issues = append(issues, "missing_title")
	}
	if strings.TrimSpace(row.SEO.Description) == "" {
		issues = append(issues, "missing_description")
	}
	if duplicates {
		issues = append(issues, "duplicate_title")
	}
	if utf8.RuneCountInString(row.SEO.Title) > 70 {
		issues = append(issues, "long_title")
	}
	if utf8.RuneCountInString(row.SEO.Description) > 180 {
		issues = append(issues, "long_description")
	}
	if missingImage {
		issues = append(issues, "missing_image")
	}
	if missingAlt {
		issues = append(issues, "missing_alt")
	}
	if row.SEO.Canonical != "" && !seoURL(row.SEO.Canonical) {
		issues = append(issues, "invalid_canonical")
	}
	if strings.Contains(strings.ToLower(row.SEO.Robots), "noindex") {
		issues = append(issues, "noindex")
	}
	return issues
}
func seoURL(value string) bool {
	if value == "" {
		return true
	}
	u, e := url.Parse(value)
	return e == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Host != "" && u.User == nil && !strings.ContainsAny(value, "\r\n")
}
func validSEO(value seoValues) bool {
	if utf8.RuneCountInString(value.Title) > 300 || utf8.RuneCountInString(value.Description) > 2000 || len(value.Canonical) > 2000 || len(value.Image) > 2000 || !seoURL(value.Canonical) || (!seoURL(value.Image) && !validLocalPath(value.Image)) {
		return false
	}
	switch value.Robots {
	case "", "index,follow", "noindex,follow", "index,nofollow", "noindex,nofollow":
		return true
	}
	return false
}
func (s *Server) seoReport(w http.ResponseWriter, r *http.Request) {
	kind := r.URL.Query().Get("kind")
	if kind == "" {
		kind = "product"
	}
	if !s.seoAllowed(w, r, kind, false) {
		return
	}
	table, column := seoTable(kind)
	name := "name"
	if kind == "page" {
		name = "title"
	}
	offset := seoQueryInt(r, "offset", 0, 0, 1000000)
	limit := seoQueryInt(r, "limit", 40, 1, 100)
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	image := "false,false"
	if kind == "product" {
		image = "NOT EXISTS(SELECT 1 FROM product_media m WHERE m.product_id=p.id AND m.kind='image'),EXISTS(SELECT 1 FROM product_media m WHERE m.product_id=p.id AND m.kind='image' AND btrim(m.alt)='')"
	}
	if kind == "category" {
		image = "COALESCE(p.image_url,'')='',false"
	}
	query := fmt.Sprintf(`WITH resources AS (SELECT p.id::text,p.%s AS name,p.slug,COALESCE(s.title,'') AS title,COALESCE(s.description,'') AS description,COALESCE(s.canonical_url,'') AS canonical_url,COALESCE(s.robots,'') AS robots,COALESCE(s.og_image_url,'') AS og_image_url,count(*) OVER(PARTITION BY lower(btrim(COALESCE(s.title,'')))) AS duplicates,%s FROM %s p LEFT JOIN seo_metadata s ON s.%s=p.id) SELECT *,count(*) OVER() FROM resources WHERE ($1='' OR name ILIKE '%%'||$1||'%%' OR slug ILIKE '%%'||$1||'%%') ORDER BY name,id LIMIT $2 OFFSET $3`, name, image, table, column)
	rows, e := s.db.Query(r.Context(), query, q, limit, offset)
	if templateError(w, e) {
		return
	}
	defer rows.Close()
	items := []seoResource{}
	total := 0
	for rows.Next() {
		row := seoResource{Kind: kind}
		var duplicates int
		var image, alt bool
		if e = rows.Scan(&row.ID, &row.Name, &row.Slug, &row.SEO.Title, &row.SEO.Description, &row.SEO.Canonical, &row.SEO.Robots, &row.SEO.Image, &duplicates, &image, &alt, &total); e != nil {
			templateError(w, e)
			return
		}
		row.Fingerprint = seoFingerprint(row)
		row.Issues = seoIssues(row, row.SEO.Title != "" && duplicates > 1, image, alt)
		items = append(items, row)
	}
	if templateError(w, rows.Err()) {
		return
	}
	write(w, 200, map[string]any{"data": map[string]any{"items": items, "total": total, "limit": limit, "offset": offset}})
}
func loadSEO(r *http.Request, tx pgx.Tx, kind, id string) (seoResource, error) {
	table, column := seoTable(kind)
	row := seoResource{ID: id, Kind: kind}
	name := "name"
	if kind == "page" {
		name = "title"
	}
	e := tx.QueryRow(r.Context(), fmt.Sprintf(`SELECT %s,slug FROM %s WHERE id=$1 FOR UPDATE`, name, table), id).Scan(&row.Name, &row.Slug)
	if e != nil {
		return row, e
	}
	e = tx.QueryRow(r.Context(), fmt.Sprintf(`SELECT COALESCE(title,''),COALESCE(description,''),COALESCE(canonical_url,''),COALESCE(robots,''),COALESCE(og_image_url,'') FROM seo_metadata WHERE %s=$1 FOR UPDATE`, column), id).Scan(&row.SEO.Title, &row.SEO.Description, &row.SEO.Canonical, &row.SEO.Robots, &row.SEO.Image)
	if e != nil && e != pgx.ErrNoRows {
		return row, e
	}
	row.Fingerprint = seoFingerprint(row)
	return row, nil
}
func (s *Server) seoPreview(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Kind  string `json:"kind"`
		Items []struct {
			ID          string    `json:"id"`
			Fingerprint string    `json:"fingerprint"`
			After       seoValues `json:"after"`
		} `json:"items"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	if decodeJSON(w, r, &in) != nil {
		return
	}
	if !s.seoAllowed(w, r, in.Kind, true) {
		return
	}
	if len(in.Items) == 0 || len(in.Items) > 100 {
		problem(w, 422, "invalid_selection", "بین ۱ تا ۱۰۰ صفحه انتخاب کنید.")
		return
	}
	tx, e := s.db.BeginTx(r.Context(), pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if templateError(w, e) {
		return
	}
	defer tx.Rollback(r.Context())
	changes := []seoChange{}
	seen := map[string]bool{}
	for _, item := range in.Items {
		if !editorialUUID.MatchString(item.ID) || seen[item.ID] || !validSEO(item.After) {
			problem(w, 422, "invalid_seo", "فیلدهای سئو یا شناسه صفحه معتبر نیست.")
			return
		}
		seen[item.ID] = true
		before, e := loadSEO(r, tx, in.Kind, item.ID)
		if templateError(w, e) {
			return
		}
		if before.Fingerprint != item.Fingerprint {
			problem(w, 409, "stale_seo", "اطلاعات صفحه تغییر کرده است؛ فهرست را تازه کنید.")
			return
		}
		changes = append(changes, seoChange{Before: before, After: item.After})
	}
	raw, _ := json.Marshal(changes)
	actor, _ := s.currentUser(r)
	var id string
	var expires time.Time
	e = tx.QueryRow(r.Context(), `INSERT INTO seo_bulk_plans(actor_id,payload)VALUES($1,$2)RETURNING id::text,expires_at`, actor.UserID, raw).Scan(&id, &expires)
	if templateError(w, e) {
		return
	}
	if templateError(w, tx.Commit(r.Context())) {
		return
	}
	write(w, 200, map[string]any{"data": map[string]any{"id": id, "expires_at": expires, "changes": changes}})
}
func (s *Server) seoApply(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !editorialUUID.MatchString(id) {
		problem(w, 422, "invalid_plan", "شناسه پیش‌نمایش معتبر نیست.")
		return
	}
	actor, _ := s.currentUser(r)
	tx, e := s.db.BeginTx(r.Context(), pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if templateError(w, e) {
		return
	}
	defer tx.Rollback(r.Context())
	var raw []byte
	var expired, applied bool
	e = tx.QueryRow(r.Context(), `SELECT payload,expires_at<now(),applied_at IS NOT NULL FROM seo_bulk_plans WHERE id=$1 AND actor_id=$2 FOR UPDATE`, id, actor.UserID).Scan(&raw, &expired, &applied)
	if templateError(w, e) {
		return
	}
	var changes []seoChange
	if e = json.Unmarshal(raw, &changes); templateError(w, e) {
		return
	}
	if len(changes) == 0 {
		problem(w, 422, "invalid_plan", "پیش‌نمایش خالی است.")
		return
	}
	if !s.seoAllowed(w, r, changes[0].Before.Kind, true) {
		return
	}
	if applied {
		write(w, 200, map[string]any{"data": map[string]any{"applied": true, "count": len(changes)}})
		return
	}
	if expired {
		problem(w, 409, "expired_plan", "پیش‌نمایش منقضی شده است؛ دوباره بررسی کنید.")
		return
	}
	for _, change := range changes {
		before, e := loadSEO(r, tx, change.Before.Kind, change.Before.ID)
		if e != nil {
			problem(w, 409, "stale_seo", "صفحه تغییر کرده است؛ پیش‌نمایش تازه بسازید.")
			return
		}
		if before.Fingerprint != change.Before.Fingerprint {
			problem(w, 409, "stale_seo", "صفحه تغییر کرده است؛ هیچ تغییری اعمال نشد.")
			return
		}
		_, column := seoTable(before.Kind)
		after := change.After
		_, e = tx.Exec(r.Context(), fmt.Sprintf(`INSERT INTO seo_metadata(%s,title,description,canonical_url,robots,og_image_url)VALUES($1,NULLIF($2,''),NULLIF($3,''),NULLIF($4,''),NULLIF($5,''),NULLIF($6,'')) ON CONFLICT(%s)DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,canonical_url=EXCLUDED.canonical_url,robots=EXCLUDED.robots,og_image_url=EXCLUDED.og_image_url`, column, column), before.ID, after.Title, after.Description, after.Canonical, after.Robots, after.Image)
		if templateError(w, e) {
			return
		}
	}
	_, e = tx.Exec(r.Context(), `UPDATE seo_bulk_plans SET applied_at=now() WHERE id=$1`, id)
	if templateError(w, e) {
		return
	}
	if e = tx.Commit(r.Context()); e != nil {
		problem(w, 409, "seo_conflict", "ذخیره هم‌زمان انجام شده است؛ پیش‌نمایش تازه بسازید.")
		return
	}
	write(w, 200, map[string]any{"data": map[string]any{"applied": true, "count": len(changes)}})
}
func (s *Server) seoRoutes(r chi.Router) {
	read := s.requireAnyPermission("catalog.read", "content.read")
	edit := s.requireAnyPermission("catalog.write", "content.write")
	r.With(read).Get("/seo/report", s.seoReport)
	r.With(edit).Post("/seo/preview", s.seoPreview)
	r.With(edit).Post("/seo/plans/{id}/apply", s.seoApply)
}

func seoQueryInt(r *http.Request, key string, fallback, min, max int) int {
	v, e := strconv.Atoi(r.URL.Query().Get(key))
	if e != nil {
		return fallback
	}
	if v < min {
		return min
	}
	if v > max {
		return max
	}
	return v
}

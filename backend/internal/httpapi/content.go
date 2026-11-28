package httpapi

import (
	"commerce-platform/backend/internal/auth"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"commerce-platform/backend/internal/domain"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type contentSEO struct {
	Title          string          `json:"title"`
	Description    string          `json:"description"`
	CanonicalURL   string          `json:"canonical_url"`
	Robots         string          `json:"robots"`
	OGImageURL     string          `json:"og_image_url"`
	StructuredData json.RawMessage `json:"structured_data,omitempty"`
}

type contentPage struct {
	ID     string     `json:"id"`
	Slug   string     `json:"slug"`
	Title  string     `json:"title"`
	Body   string     `json:"body"`
	Status string     `json:"status"`
	SEO    contentSEO `json:"seo"`
}

type collection struct {
	ID         string           `json:"id"`
	Slug       string           `json:"slug"`
	Title      string           `json:"title"`
	IsActive   bool             `json:"is_active"`
	Position   int              `json:"position"`
	ProductIDs []string         `json:"product_ids"`
	Products   []domain.Product `json:"products,omitempty"`
}

type redirectRule struct {
	SourcePath string `json:"source_path"`
	TargetPath string `json:"target_path"`
	StatusCode int    `json:"status_code"`
}

func validContentSlug(value string) bool {
	value = strings.TrimSpace(value)
	return value != "" && len([]rune(value)) <= 160 && !strings.ContainsAny(value, "/?#")
}

func validLocalPath(value string) bool {
	return strings.HasPrefix(value, "/") && !strings.HasPrefix(value, "//") && len(value) <= 500 && !strings.ContainsAny(value, "\r\n")
}

func scanContentPage(row interface{ Scan(...any) error }) (contentPage, error) {
	var item contentPage
	var structured []byte
	err := row.Scan(&item.ID, &item.Slug, &item.Title, &item.Body, &item.Status, &item.SEO.Title, &item.SEO.Description, &item.SEO.CanonicalURL, &item.SEO.Robots, &item.SEO.OGImageURL, &structured)
	if len(structured) > 0 {
		item.SEO.StructuredData = structured
	}
	return item, err
}

func (s *Server) contentPage(w http.ResponseWriter, r *http.Request) {
	item, err := scanContentPage(s.db.QueryRow(r.Context(), `SELECT p.id::text,p.slug,p.title,p.body,p.status,COALESCE(seo.title,''),COALESCE(seo.description,''),COALESCE(seo.canonical_url,''),COALESCE(seo.robots,''),COALESCE(seo.og_image_url,''),seo.structured_data FROM content_pages p LEFT JOIN seo_metadata seo ON seo.page_id=p.id WHERE p.slug=$1 AND p.status='published'`, chi.URLParam(r, "slug")))
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, http.StatusNotFound, "not_found", "صفحه پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, http.StatusInternalServerError, "internal_error", "دریافت صفحه انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": item})
}

func (s *Server) collections(w http.ResponseWriter, r *http.Request) {
	items, err := s.collectionList(r, true)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت مجموعه‌ها انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}

func (s *Server) resolveRedirect(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimSpace(r.URL.Query().Get("path"))
	if !validLocalPath(path) {
		problem(w, 422, "invalid_path", "مسیر معتبر نیست.")
		return
	}
	var item redirectRule
	err := s.db.QueryRow(r.Context(), `SELECT source_path,target_path,status_code FROM redirects WHERE source_path=$1`, path).Scan(&item.SourcePath, &item.TargetPath, &item.StatusCode)
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 404, "not_found", "انتقالی برای مسیر ثبت نشده است.")
		return
	}
	if err != nil {
		problem(w, 500, "internal_error", "بررسی انتقال انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": item})
}

func (s *Server) collectionList(r *http.Request, public bool) ([]collection, error) {
	query := `SELECT id::text,slug,title,is_active,position FROM collections`
	if public {
		query += ` WHERE is_active`
	}
	query += ` ORDER BY position,title`
	rows, err := s.db.Query(r.Context(), query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []collection{}
	for rows.Next() {
		var item collection
		if err = rows.Scan(&item.ID, &item.Slug, &item.Title, &item.IsActive, &item.Position); err != nil {
			return nil, err
		}
		item.ProductIDs = []string{}
		productRows, e := s.db.Query(r.Context(), `SELECT cp.product_id::text,p.slug FROM collection_products cp JOIN products p ON p.id=cp.product_id WHERE cp.collection_id=$1 AND ($2=false OR p.state='active') ORDER BY cp.position,cp.product_id`, item.ID, public)
		if e != nil {
			return nil, e
		}
		for productRows.Next() {
			var id, slug string
			if e = productRows.Scan(&id, &slug); e != nil {
				productRows.Close()
				return nil, e
			}
			item.ProductIDs = append(item.ProductIDs, id)
			if public {
				product, productErr := s.repo.BySlug(r.Context(), slug)
				if productErr != nil {
					productRows.Close()
					return nil, productErr
				}
				item.Products = append(item.Products, product)
			}
		}
		if e = productRows.Err(); e != nil {
			productRows.Close()
			return nil, e
		}
		productRows.Close()
		items = append(items, item)
	}
	return items, rows.Err()
}

func (s *Server) adminContentPages(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT p.id::text,p.slug,p.title,p.body,p.status,COALESCE(seo.title,''),COALESCE(seo.description,''),COALESCE(seo.canonical_url,''),COALESCE(seo.robots,''),COALESCE(seo.og_image_url,''),seo.structured_data FROM content_pages p LEFT JOIN seo_metadata seo ON seo.page_id=p.id ORDER BY p.updated_at DESC,p.id`)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت صفحات انجام نشد.")
		return
	}
	defer rows.Close()
	items := []contentPage{}
	for rows.Next() {
		item, e := scanContentPage(rows)
		if e != nil {
			problem(w, 500, "internal_error", "دریافت صفحات انجام نشد.")
			return
		}
		items = append(items, item)
	}
	if err = rows.Err(); err != nil {
		problem(w, 500, "internal_error", "دریافت صفحات انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}

func validatePage(item *contentPage) bool {
	item.Slug = strings.TrimSpace(item.Slug)
	item.Title = strings.TrimSpace(item.Title)
	item.Body = strings.TrimSpace(item.Body)
	return validContentSlug(item.Slug) && item.Title != "" && item.Body != "" && (item.Status == "draft" || item.Status == "published")
}

func (s *Server) adminCreateContentPage(w http.ResponseWriter, r *http.Request) {
	var body contentPage
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if !validatePage(&body) {
		problem(w, 422, "invalid_page", "عنوان، نشانی، متن یا وضعیت صفحه معتبر نیست.")
		return
	}
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		problem(w, 500, "internal_error", "ایجاد صفحه انجام نشد.")
		return
	}
	defer tx.Rollback(r.Context())
	if err = tx.QueryRow(r.Context(), `INSERT INTO content_pages(slug,title,body,status)VALUES($1,$2,$3,$4)RETURNING id::text`, body.Slug, body.Title, body.Body, body.Status).Scan(&body.ID); err == nil {
		err = upsertPageSEO(r, tx, body.ID, body.SEO)
	}
	if err != nil {
		problem(w, 409, "conflict", "صفحه با این نشانی وجود دارد یا اطلاعات SEO معتبر نیست.")
		return
	}
	if err = commitPageEditorialDraft(r,tx,"page:new"); err != nil {
		problem(w, 500, "internal_error", "ایجاد صفحه انجام نشد.")
		return
	}
	write(w, 201, map[string]any{"data": body})
}

func (s *Server) adminUpdateContentPage(w http.ResponseWriter, r *http.Request) {
	var body contentPage
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if !validatePage(&body) {
		problem(w, 422, "invalid_page", "عنوان، نشانی، متن یا وضعیت صفحه معتبر نیست.")
		return
	}
	id := chi.URLParam(r, "id")
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		problem(w, 500, "internal_error", "ویرایش صفحه انجام نشد.")
		return
	}
	defer tx.Rollback(r.Context())
	tag, err := tx.Exec(r.Context(), `UPDATE content_pages SET slug=$2,title=$3,body=$4,status=$5,updated_at=now() WHERE id=$1`, id, body.Slug, body.Title, body.Body, body.Status)
	if err == nil && tag.RowsAffected() != 1 {
		problem(w, 404, "not_found", "صفحه پیدا نشد.")
		return
	}
	if err == nil {
		err = upsertPageSEO(r, tx, id, body.SEO)
	}
	if err != nil {
		problem(w, 409, "conflict", "ویرایش صفحه انجام نشد.")
		return
	}
	if err = commitPageEditorialDraft(r,tx,"page:"+id); err != nil {
		problem(w, 500, "internal_error", "ویرایش صفحه انجام نشد.")
		return
	}
	write(w, 200, map[string]bool{"ok": true})
}

func (s *Server) adminDeleteContentPage(w http.ResponseWriter, r *http.Request) {
	tag, err := s.db.Exec(r.Context(), `DELETE FROM content_pages WHERE id=$1`, chi.URLParam(r, "id"))
	if err != nil || tag.RowsAffected() != 1 {
		problem(w, http.StatusNotFound, "not_found", "صفحه پیدا نشد.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func upsertPageSEO(r *http.Request, tx pgx.Tx, pageID string, seo contentSEO) error {
	var structured any
	if len(seo.StructuredData) > 0 && string(seo.StructuredData) != "null" {
		if !json.Valid(seo.StructuredData) {
			return errors.New("invalid structured data")
		}
		structured = seo.StructuredData
	}
	_, err := tx.Exec(r.Context(), `INSERT INTO seo_metadata(page_id,title,description,canonical_url,robots,og_image_url,structured_data)VALUES($1,NULLIF($2,''),NULLIF($3,''),NULLIF($4,''),NULLIF($5,''),NULLIF($6,''),$7) ON CONFLICT(page_id)DO UPDATE SET title=excluded.title,description=excluded.description,canonical_url=excluded.canonical_url,robots=excluded.robots,og_image_url=excluded.og_image_url,structured_data=excluded.structured_data`, pageID, strings.TrimSpace(seo.Title), strings.TrimSpace(seo.Description), strings.TrimSpace(seo.CanonicalURL), strings.TrimSpace(seo.Robots), strings.TrimSpace(seo.OGImageURL), structured)
	return err
}

func (s *Server) adminCollections(w http.ResponseWriter, r *http.Request) {
	items, err := s.collectionList(r, false)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت مجموعه‌ها انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}

func validateCollection(item *collection) bool {
	item.Slug = strings.TrimSpace(item.Slug)
	item.Title = strings.TrimSpace(item.Title)
	return validContentSlug(item.Slug) && item.Title != "" && item.Position >= 0 && len(item.ProductIDs) <= 100
}

func (s *Server) saveCollection(w http.ResponseWriter, r *http.Request, create bool) {
	var body collection
	if decodeJSON(w, r, &body) != nil {
		return
	}
	if !validateCollection(&body) {
		problem(w, 422, "invalid_collection", "اطلاعات مجموعه معتبر نیست.")
		return
	}
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		problem(w, 500, "internal_error", "ذخیره مجموعه انجام نشد.")
		return
	}
	defer tx.Rollback(r.Context())
	if create {
		err = tx.QueryRow(r.Context(), `INSERT INTO collections(slug,title,is_active,position)VALUES($1,$2,$3,$4)RETURNING id::text`, body.Slug, body.Title, body.IsActive, body.Position).Scan(&body.ID)
	} else {
		body.ID = chi.URLParam(r, "id")
		var tag pgconn.CommandTag
		tag, err = tx.Exec(r.Context(), `UPDATE collections SET slug=$2,title=$3,is_active=$4,position=$5 WHERE id=$1`, body.ID, body.Slug, body.Title, body.IsActive, body.Position)
		if err == nil && tag.RowsAffected() != 1 {
			problem(w, 404, "not_found", "مجموعه پیدا نشد.")
			return
		}
	}
	if err == nil {
		_, err = tx.Exec(r.Context(), `DELETE FROM collection_products WHERE collection_id=$1`, body.ID)
	}
	for position, id := range body.ProductIDs {
		if err == nil {
			_, err = tx.Exec(r.Context(), `INSERT INTO collection_products(collection_id,product_id,position)VALUES($1,$2,$3)`, body.ID, id, position)
		}
	}
	if err != nil {
		problem(w, 409, "conflict", "ذخیره مجموعه انجام نشد؛ نشانی و محصولات را بررسی کنید.")
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		problem(w, 500, "internal_error", "ذخیره مجموعه انجام نشد.")
		return
	}
	status := 200
	if create {
		status = 201
	}
	write(w, status, map[string]any{"data": body})
}
func (s *Server) adminCreateCollection(w http.ResponseWriter, r *http.Request) {
	s.saveCollection(w, r, true)
}
func (s *Server) adminUpdateCollection(w http.ResponseWriter, r *http.Request) {
	s.saveCollection(w, r, false)
}
func (s *Server) adminDeleteCollection(w http.ResponseWriter, r *http.Request) {
	tag, err := s.db.Exec(r.Context(), `DELETE FROM collections WHERE id=$1`, chi.URLParam(r, "id"))
	if err != nil || tag.RowsAffected() != 1 {
		problem(w, http.StatusNotFound, "not_found", "ردیف منتخب پیدا نشد.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) adminRedirects(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT source_path,target_path,status_code FROM redirects ORDER BY source_path`)
	if err != nil {
		problem(w, 500, "internal_error", "دریافت انتقال‌ها انجام نشد.")
		return
	}
	defer rows.Close()
	items := []redirectRule{}
	for rows.Next() {
		var item redirectRule
		if err = rows.Scan(&item.SourcePath, &item.TargetPath, &item.StatusCode); err != nil {
			problem(w, 500, "internal_error", "دریافت انتقال‌ها انجام نشد.")
			return
		}
		items = append(items, item)
	}
	if err = rows.Err(); err != nil {
		problem(w, 500, "internal_error", "دریافت انتقال‌ها انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": items})
}
func (s *Server) adminUpsertRedirect(w http.ResponseWriter, r *http.Request) {
	var body redirectRule
	if decodeJSON(w, r, &body) != nil {
		return
	}
	body.SourcePath = strings.TrimSpace(body.SourcePath)
	body.TargetPath = strings.TrimSpace(body.TargetPath)
	if !validLocalPath(body.SourcePath) || !validLocalPath(body.TargetPath) || body.SourcePath == body.TargetPath || (body.StatusCode != 301 && body.StatusCode != 308) {
		problem(w, 422, "invalid_redirect", "مسیر یا وضعیت انتقال معتبر نیست.")
		return
	}
	_, err := s.db.Exec(r.Context(), `INSERT INTO redirects(source_path,target_path,status_code)VALUES($1,$2,$3)ON CONFLICT(source_path)DO UPDATE SET target_path=excluded.target_path,status_code=excluded.status_code`, body.SourcePath, body.TargetPath, body.StatusCode)
	if err != nil {
		problem(w, 409, "conflict", "ذخیره انتقال انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": body})
}
func (s *Server) adminDeleteRedirect(w http.ResponseWriter, r *http.Request) {
	source := r.URL.Query().Get("source")
	tag, err := s.db.Exec(r.Context(), `DELETE FROM redirects WHERE source_path=$1`, source)
	if err != nil || tag.RowsAffected() != 1 {
		problem(w, 404, "not_found", "انتقال پیدا نشد.")
		return
	}
	w.WriteHeader(204)
}

func commitPageEditorialDraft(r *http.Request, tx pgx.Tx, key string) error {
	claims, ok := r.Context().Value(authContextKey{}).(auth.Claims)
	if ok {
		if _,err:=tx.Exec(r.Context(),`DELETE FROM hero_editor_drafts WHERE actor_id=$1 AND editor_key=$2`,claims.UserID,key);err!=nil {return err}
	}
	return tx.Commit(r.Context())
}

package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"commerce-platform/backend/internal/auth"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

var editorialUUID = regexp.MustCompile(`^[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$`)

func (s *Server) adminEditorialDraft(w http.ResponseWriter, r *http.Request) {
	key := chi.URLParam(r, "key")
	kind := chi.URLParam(r, "kind")
	if (kind != "hero" && kind != "page") || (key != "new" && !editorialUUID.MatchString(key)) {
		problem(w, 400, "invalid_draft", "شناسه پیش‌نویس معتبر نیست.")
		return
	}
	if kind == "page" {
		key = "page:" + key
	}
	actor := r.Context().Value(authContextKey{}).(auth.Claims).UserID
	var payload json.RawMessage
	var err error
	if r.Method == http.MethodGet {
		err = s.db.QueryRow(r.Context(), `SELECT payload FROM hero_editor_drafts WHERE actor_id=$1 AND editor_key=$2`, actor, key).Scan(&payload)
		if errors.Is(err, pgx.ErrNoRows) {
			write(w, 200, map[string]any{"data": nil})
			return
		}
	} else {
		r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
		if decodeJSON(w, r, &payload) != nil {
			return
		}
		var draft map[string]json.RawMessage
		if json.Unmarshal(payload, &draft) != nil || draft == nil {
			problem(w, 422, "invalid_draft", "پیش‌نویس معتبر نیست.")
			return
		}
		_, err = s.db.Exec(r.Context(), `INSERT INTO hero_editor_drafts(actor_id,editor_key,payload) VALUES($1,$2,$3)
			ON CONFLICT(actor_id,editor_key) DO UPDATE SET payload=EXCLUDED.payload`, actor, key, payload)
	}
	if err != nil {
		problem(w, 500, "draft_failed", "پیش‌نویس دریافت یا ذخیره نشد.")
		return
	}
	write(w, 200, map[string]any{"data": payload})
}

func (s *Server) adminEditorialVersions(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !editorialUUID.MatchString(id) {
		problem(w, 400, "invalid_slide", "شناسه اسلاید معتبر نیست.")
		return
	}
	var sql string
	switch chi.URLParam(r, "kind") {
	case "hero":
		sql = `SELECT id,created_at,payload FROM hero_editor_versions WHERE slide_id=$1 ORDER BY id DESC LIMIT 25`
	case "page":
		sql = `SELECT id,created_at,payload FROM page_editor_versions WHERE page_id=$1 ORDER BY id DESC LIMIT 25`
	default:
		problem(w, 400, "invalid_content_kind", "نوع محتوا معتبر نیست.")
		return
	}
	rows, err := s.db.Query(r.Context(), sql, id)
	type version struct {
		ID        int64           `json:"id"`
		CreatedAt time.Time       `json:"created_at"`
		Payload   json.RawMessage `json:"payload"`
	}
	if err == nil {
		items, readErr := pgx.CollectRows(rows, pgx.RowToStructByName[version])
		if readErr == nil {
			write(w, 200, map[string]any{"data": items})
			return
		}
	}
	problem(w, 500, "versions_failed", "نسخه‌های قبلی دریافت نشد.")
}

func (s *Server) adminEditorialMedia(w http.ResponseWriter, r *http.Request) {
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if len([]rune(query)) > 120 {
		problem(w, 400, "invalid_search", "عبارت جست‌وجو حداکثر ۱۲۰ نویسه است.")
		return
	}
	rows, err := s.db.Query(r.Context(), editorialMediaSQL, intParam(r, "offset", 0, 0, 100000), query)
	if err == nil {
		items, readErr := pgx.CollectRows(rows, pgx.RowTo[string])
		if readErr == nil {
			write(w, 200, map[string]any{"data": items})
			return
		}
	}
	problem(w, 500, "media_library_failed", "کتابخانه تصاویر دریافت نشد.")
}

// Retain the string-list response used by every existing image selector.
const editorialMediaSQL = `
 WITH documents AS (
   SELECT name,draft AS document,updated_at AS created_at FROM storefront_templates
   UNION ALL SELECT t.name,r.document,r.created_at FROM storefront_releases r
     JOIN storefront_templates t ON t.id=r.template_id
 ), images AS (
   SELECT url,'' AS title,created_at FROM editorial_media_library
   UNION ALL SELECT m.url,p.name,p.created_at FROM product_media m JOIN products p ON p.id=m.product_id WHERE m.kind='image'
   UNION ALL SELECT desktop_image_url,title,created_at FROM hero_slides
   UNION ALL SELECT mobile_image_url,title,created_at FROM hero_slides
   UNION ALL SELECT logo_url,name,created_at FROM brands
   UNION ALL SELECT image_url,name,created_at FROM categories
   UNION ALL SELECT field.value,'مشخصات فروشگاه','-infinity'::timestamptz FROM store_profile,
     LATERAL jsonb_each_text(profile) field WHERE field.key ~ '(image|logo|favicon|seal)'
   UNION ALL SELECT value #>> '{}',name,created_at FROM documents,
     LATERAL jsonb_path_query(document,'$.sections[*].settings.*') value
     WHERE jsonb_typeof(value)='string' AND
       (value #>> '{}' LIKE '/media/%' OR value #>> '{}' ~* '[.](png|jpe?g|webp|gif|svg|avif)([?#].*)?$')
   UNION ALL SELECT value #>> '{}',name,created_at FROM documents,
     LATERAL jsonb_path_query(document,'$.sections[*].blocks[*].image') value
     WHERE jsonb_typeof(value)='string'
 ), normalized AS (
   SELECT CASE WHEN url ~ '^https?://[^/]+/media/' THEN regexp_replace(url,'^https?://[^/]+','') ELSE url END AS url,title,created_at
   FROM images
 )
 SELECT url FROM normalized WHERE url<>'' AND url NOT LIKE '{{%' AND
   ($2='' OR strpos(lower(url),lower($2))>0 OR strpos(lower(title),lower($2))>0)
 GROUP BY url ORDER BY max(created_at) DESC,url LIMIT 100 OFFSET $1
`

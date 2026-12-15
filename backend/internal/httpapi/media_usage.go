package httpapi

import (
	"commerce-platform/backend/internal/auth"
	"github.com/jackc/pgx/v5"
	"net/http"
	"net/url"
	"strings"
)

type mediaUse struct {
	Kind  string `json:"kind"`
	ID    string `json:"id"`
	Name  string `json:"name"`
	Match string `json:"match"`
}

func mediaReference(raw string) string {
	u, err := url.Parse(raw)
	if err == nil && (u.Scheme == "" || u.Scheme == "http" || u.Scheme == "https") && strings.HasPrefix(u.Path, "/media/") {
		return u.EscapedPath()
	}
	return raw
}
func (s *Server) adminMediaUsage(w http.ResponseWriter, r *http.Request) {
	claims, ok := r.Context().Value(authContextKey{}).(auth.Claims)
	if !ok {
		problem(w, 401, "unauthorized", "برای ادامه وارد حساب شوید.")
		return
	}
	target := strings.TrimSpace(r.URL.Query().Get("url"))
	if target == "" || len(target) > 2048 {
		problem(w, 400, "invalid_media", "نشانی تصویر معتبر نیست.")
		return
	}
	permissions := []bool{}
	for _, codes := range [][]string{{"catalog.read", "catalog.write"}, {"content.read", "content.write"}, {"settings.read", "settings.write"}} {
		allowed, err := s.permissions.HasAny(r.Context(), claims.UserID, codes...)
		if err != nil {
			problem(w, 500, "permissions_failed", "بررسی دسترسی انجام نشد.")
			return
		}
		permissions = append(permissions, allowed)
	}
	rows, err := s.db.Query(r.Context(), mediaUsageSQL, mediaReference(target), permissions[0], permissions[1], permissions[2])
	if err != nil {
		problem(w, 500, "media_usage_failed", "دریافت محل استفاده انجام نشد.")
		return
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByName[mediaUse])
	if err != nil {
		problem(w, 500, "media_usage_failed", "دریافت محل استفاده انجام نشد.")
		return
	}
	truncated := len(items) > 100
	if truncated {
		items = items[:100]
	}
	write(w, 200, map[string]any{"data": map[string]any{"items": items, "truncated": truncated}})
}

const mediaUsageSQL = `
 WITH refs AS (
 SELECT 'product' AS kind,id::text AS id,name,to_jsonb(p) AS payload FROM products p WHERE $2
 UNION ALL SELECT 'product',p.id::text,p.name,to_jsonb(m) FROM product_media m JOIN products p ON p.id=m.product_id WHERE $2
 UNION ALL SELECT 'brand',id::text,name,to_jsonb(b) FROM brands b WHERE $2
 UNION ALL SELECT 'category',id::text,name,to_jsonb(c) FROM categories c WHERE $2
 UNION ALL SELECT 'seo',id::text,coalesce(title,'سئو'),to_jsonb(s) FROM seo_metadata s WHERE $2 AND page_id IS NULL
 UNION ALL SELECT 'page',id::text,title,to_jsonb(c) FROM content_pages c WHERE $3
 UNION ALL SELECT 'slide',id::text,title,to_jsonb(h) FROM hero_slides h WHERE $3
 UNION ALL SELECT 'page',p.id::text,p.title,to_jsonb(s) FROM seo_metadata s JOIN content_pages p ON p.id=s.page_id WHERE $3
 UNION ALL SELECT 'slide-version',v.id::text,h.title||' · نسخه '||v.id::text,v.payload FROM hero_editor_versions v JOIN hero_slides h ON h.id=v.slide_id WHERE $3
 UNION ALL SELECT 'page-version',v.id::text,p.title||' · نسخه '||v.id::text,v.payload FROM page_editor_versions v JOIN content_pages p ON p.id=v.page_id WHERE $3
 UNION ALL SELECT 'template-draft',id::text,name,draft FROM storefront_templates WHERE $3
 UNION ALL SELECT 'template-release',r.id::text,t.name||' · نسخه ثبت‌شده',r.document FROM storefront_releases r JOIN storefront_templates t ON t.id=r.template_id WHERE $3
 UNION ALL SELECT 'store','profile','مشخصات فروشگاه',profile FROM store_profile WHERE $4
 ), strings AS (
 SELECT kind,id,name,replace(value #>> '{}',chr(92)||'/', '/') AS raw
 FROM refs CROSS JOIN LATERAL jsonb_path_query(payload,'$.**') value
 WHERE jsonb_typeof(value)='string'
 ), normalized AS (
 SELECT kind,id,name,raw,
 CASE WHEN raw ~ '^(https?://[^/]+)?/media/'
 THEN regexp_replace(regexp_replace(raw,'^https?://[^/]+',''),'[?#].*$','')
 ELSE raw END AS reference
 FROM strings
 ), matches AS (
 SELECT kind,id,name,reference=$1 AS direct
 FROM normalized
 WHERE reference=$1 OR strpos(raw,$1)>0
 )
 SELECT kind,id,name,CASE WHEN bool_or(direct) THEN 'direct' ELSE 'text' END AS match
 FROM matches GROUP BY kind,id,name
 ORDER BY kind,name,id LIMIT 101
`

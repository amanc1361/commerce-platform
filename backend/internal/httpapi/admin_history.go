package httpapi

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/jackc/pgx/v5"
)

type adminHistoryEntry struct {
	ID        string          `json:"id"`
	Kind      string          `json:"kind"`
	EntityID  string          `json:"entity_id"`
	Label     string          `json:"label"`
	Actor     string          `json:"actor"`
	ChangedAt time.Time       `json:"changed_at"`
	Changes   json.RawMessage `json:"changes"`
}

func (s *Server) adminEntityHistory(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	kind, id := query.Get("kind"), query.Get("id")
	if (kind != "" && kind != "product" && kind != "order" && kind != "activity") || (id != "" && kind == "") {
		problem(w, 400, "invalid_history_filter", "فیلتر تاریخچه معتبر نیست.")
		return
	}
	if kind == "activity" {
		claims, _ := s.currentUser(r)
		allowed, err := s.permissions.HasAny(r.Context(), claims.UserID, "users.read")
		if err != nil {
			problem(w, 500, "history_failed", "بررسی دسترسی تاریخچه انجام نشد.")
			return
		}
		if !allowed {
			problem(w, 403, "forbidden", "دسترسی کافی ندارید.")
			return
		}
	}
	rows, err := s.db.Query(r.Context(), `
		WITH entries AS (
			SELECT 'audit:'||a.id AS id, a.entity_type AS kind, a.entity_id,
			       a.actor_id, a.created_at AS changed_at, a.metadata->'changes' AS changes
			FROM audit_logs a
			WHERE a.entity_type IN ('product','order') AND a.action LIKE 'history.%'
			  AND ($1='' OR a.entity_type=$1) AND ($2='' OR a.entity_id=$2)
			UNION ALL
			SELECT 'status:'||h.id,'order',h.order_id::text,h.actor_id,h.created_at,
			       jsonb_build_object('order_status',jsonb_build_object('before',h.from_status,'after',h.to_status))
			FROM order_status_history h
			WHERE ($1='' OR $1='order') AND ($2='' OR h.order_id::text=$2)
            UNION ALL
            SELECT 'activity:'||a.id,'activity',a.entity_id,a.actor_id,a.created_at,
                   jsonb_build_object('operation',jsonb_build_object('before',null,'after',upper(a.metadata->>'method')))
            FROM audit_logs a
            WHERE $1='activity' AND a.entity_type='http_route' AND ($2='' OR a.entity_id=$2)
        ), page AS (
			SELECT entries.* FROM entries LEFT JOIN users actor ON actor.id=entries.actor_id
            WHERE $5='' OR concat_ws(' ',actor.first_name,actor.last_name) ILIKE '%'||$5||'%' OR actor.username ILIKE '%'||$5||'%'
            ORDER BY changed_at DESC,id DESC LIMIT $3 OFFSET $4
		)
		SELECT page.id,page.kind,page.entity_id,
		       COALESCE(p.name,o.number::text,page.entity_id) AS label,
		       COALESCE(NULLIF(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.username,page.actor_id::text,'') AS actor,
		       page.changed_at,page.changes
		FROM page
		LEFT JOIN products p ON page.kind='product' AND p.id::text=page.entity_id
		LEFT JOIN orders o ON page.kind='order' AND o.id::text=page.entity_id
		LEFT JOIN users u ON u.id=page.actor_id
		ORDER BY page.changed_at DESC,page.id DESC
	`, kind, id, intParam(r, "limit", 26, 1, 51), intParam(r, "offset", 0, 0, 1000000), strings.TrimSpace(query.Get("actor")))
	if err == nil {
		items, collectErr := pgx.CollectRows(rows, pgx.RowToStructByName[adminHistoryEntry])
		if collectErr == nil {
			write(w, 200, map[string]any{"data": items})
			return
		}
	}
	problem(w, 500, "history_failed", "دریافت تاریخچه تغییرات انجام نشد.")
}

type staffDailyEntry struct {
	UserID string `json:"user_id"`
	Name   string `json:"name"`
	Count  int64  `json:"count"`
}

func (s *Server) adminStaffDailyHistory(w http.ResponseWriter, r *http.Request) {
	tehran, err := time.LoadLocation("Asia/Tehran")
	if err != nil {
		slog.Error("staff history timezone unavailable", "error", err)
		problem(w, 500, "history_failed", "دریافت آمار فعالیت روزانه انجام نشد.")
		return
	}
	day := r.URL.Query().Get("date")
	if day == "" {
		day = time.Now().In(tehran).Format(time.DateOnly)
	}
	start, err := time.ParseInLocation(time.DateOnly, day, tehran)
	if err != nil {
		problem(w, 400, "invalid_date", "تاریخ انتخاب‌شده معتبر نیست.")
		return
	}
	rows, err := s.db.Query(r.Context(), `
   SELECT u.id::text AS user_id,
          COALESCE(NULLIF(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.username,u.phone,u.id::text) AS name,
          count(a.id) AS count
   FROM users u
   LEFT JOIN audit_logs a ON a.actor_id=u.id AND a.entity_type='http_route'
     AND a.action IN ('admin.post','admin.put','admin.patch','admin.delete')
     AND a.created_at >= $1::timestamptz
     AND a.created_at < $2::timestamptz
   WHERE EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.code<>'customer')
   GROUP BY u.id ORDER BY count DESC,name,u.id
 `, start, start.AddDate(0, 0, 1))
	if err == nil {
		items, collectErr := pgx.CollectRows(rows, pgx.RowToStructByName[staffDailyEntry])
		if collectErr == nil {
			write(w, 200, map[string]any{"data": items})
			return
		}
		err = collectErr
	}
	slog.ErrorContext(r.Context(), "staff daily history query failed", "date", day, "error", err)
	problem(w, 500, "history_failed", "دریافت آمار فعالیت روزانه انجام نشد.")
}

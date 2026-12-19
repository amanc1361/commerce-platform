package httpapi

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type downloadWriter struct {
	http.ResponseWriter
	bytes  int64
	status int
	failed bool
}

func (w *downloadWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }
func (w *downloadWriter) WriteHeader(status int) {
	w.status = status
	w.ResponseWriter.WriteHeader(status)
}
func (w *downloadWriter) Write(data []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	n, err := w.ResponseWriter.Write(data)
	w.bytes += int64(n)
	w.failed = w.failed || err != nil
	return n, err
}

// The order and entitlement row are locked by customerDownload. Active sessions
// reserve quota; only a successfully written final range consumes it permanently.
func (s *Server) servePurchasedFile(w http.ResponseWriter, r *http.Request, tx pgx.Tx, file *os.File, itemID, fileID, name string) {
	if strings.Contains(r.Header.Get("Range"), ",") {
		problem(w, 416, "single_range_required", "هر بار یک بازهٔ فایل را درخواست کنید.")
		return
	}
	info, err := file.Stat()
	if err != nil {
		problem(w, 503, "file_unavailable", "فایل قابل خواندن نیست.")
		return
	}
	var session string
	var expires time.Time
	if r.Method != http.MethodHead {
		cookie, e := r.Cookie("commerce_download")
		if e == nil && editorialUUID.MatchString(cookie.Value) {
			var busy bool
			e = tx.QueryRow(r.Context(), `SELECT id::text,expires_at,COALESCE(busy_until>now(),false) FROM purchase_download_sessions WHERE id=$1 AND order_item_id=$2 AND file_id=$3 AND completed_at IS NULL AND expires_at>now() FOR UPDATE`, cookie.Value, itemID, fileID).Scan(&session, &expires, &busy)
			if e != nil && !errors.Is(e, pgx.ErrNoRows) {
				problem(w, 500, "download_failed", "نشست دریافت قابل بررسی نیست.")
				return
			}
			if e == nil && busy {
				problem(w, 409, "download_busy", "همین دریافت در حال ارسال است؛ پس از قطع یا پایان آن دوباره تلاش کنید.")
				return
			}
		}
		if session == "" {
			var available bool
			err = tx.QueryRow(r.Context(), `SELECT d.download_count+(SELECT count(*) FROM purchase_download_sessions session WHERE session.order_item_id=d.order_item_id AND session.file_id=d.file_id AND session.completed_at IS NULL AND (session.expires_at>now() OR session.busy_until>now())) < COALESCE((f.config->>'download_limit')::int,20) FROM order_item_downloads d JOIN order_item_fulfillments f ON f.order_item_id=d.order_item_id WHERE d.order_item_id=$1 AND d.file_id=$2`, itemID, fileID).Scan(&available)
			if err != nil {
				problem(w, 500, "download_failed", "بررسی سهمیه انجام نشد.")
				return
			}
			if !available {
				problem(w, 429, "download_quota", "سهمیه دریافت مصرف شده یا در نشست دیگری در حال استفاده است.")
				return
			}
			token := make([]byte, 16)
			if _, err = rand.Read(token); err != nil {
				problem(w, 500, "download_failed", "ساخت نشست انجام نشد.")
				return
			}
			token[6] = token[6]&15 | 64
			token[8] = token[8]&63 | 128
			session = fmt.Sprintf("%x-%x-%x-%x-%x", token[:4], token[4:6], token[6:8], token[8:10], token[10:])
			if err = tx.QueryRow(r.Context(), `INSERT INTO purchase_download_sessions(id,order_item_id,file_id,expires_at) VALUES($1,$2,$3,now()+interval '30 minutes') RETURNING expires_at`, session, itemID, fileID).Scan(&expires); err != nil {
				problem(w, 500, "download_failed", "ساخت نشست انجام نشد.")
				return
			}
		}
		if _, err = tx.Exec(r.Context(), `UPDATE purchase_download_sessions SET busy_until=LEAST(now()+interval '32 minutes',expires_at+interval '2 minutes') WHERE id=$1`, session); err != nil {
			problem(w, 500, "download_failed", "آغاز دریافت انجام نشد.")
			return
		}
	}
	if err = tx.Commit(r.Context()); err != nil {
		problem(w, 500, "download_failed", "آغاز دریافت انجام نشد.")
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	if session != "" {
		http.SetCookie(w, &http.Cookie{Name: "commerce_download", Value: session, Path: r.URL.Path, Expires: expires, HttpOnly: true, Secure: !s.development, SameSite: http.SameSiteLaxMode})
	}
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(30 * time.Minute))
	output := &downloadWriter{ResponseWriter: w}
	http.ServeContent(output, r, name, info.ModTime(), file)
	if session == "" {
		return
	}
	complete := !output.failed && output.status == http.StatusOK && output.bytes == info.Size()
	if !output.failed && output.status == http.StatusPartialContent {
		var first, last, total int64
		if _, e := fmt.Sscanf(output.Header().Get("Content-Range"), "bytes %d-%d/%d", &first, &last, &total); e == nil {
			complete = total == info.Size() && last == total-1 && output.bytes == last-first+1
		}
	}
	if output.failed {
		slog.Warn("purchase file transfer interrupted", "item_id", itemID, "file_id", fileID, "bytes", output.bytes)
	}
	// Client cancellation must not prevent releasing a lease or charging a
	// completed session once. A crash leaves a bounded reservation, not lost quota.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 5*time.Second)
	defer cancel()
	finish, err := s.db.Begin(ctx)
	if err != nil {
		slog.Error("download session completion failed", "item_id", itemID, "file_id", fileID)
		return
	}
	defer finish.Rollback(ctx)
	var orderID string
	if err = finish.QueryRow(ctx, `SELECT order_id::text FROM order_items WHERE id=$1`, itemID).Scan(&orderID); err == nil {
		_, err = finish.Exec(ctx, "SELECT id FROM orders WHERE id=$1 FOR UPDATE", orderID)
	}
	if err == nil {
		if output.status >= 400 {
			_, err = finish.Exec(ctx, "DELETE FROM purchase_download_sessions WHERE id=$1 AND completed_at IS NULL", session)
			if err == nil {
				err = finish.Commit(ctx)
			}
			if err != nil {
				slog.Error("download session release failed", "item_id", itemID, "file_id", fileID)
			}
			return
		}
		tag, e := finish.Exec(ctx, `UPDATE purchase_download_sessions SET busy_until=NULL,completed_at=CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1 AND completed_at IS NULL`, session, complete)
		err = e
		if err == nil && complete && tag.RowsAffected() == 1 {
			_, err = finish.Exec(ctx, `UPDATE order_item_downloads SET download_count=download_count+1 WHERE order_item_id=$1 AND file_id=$2`, itemID, fileID)
		}
	}
	if err == nil {
		err = finish.Commit(ctx)
	}
	if err != nil {
		slog.Error("download session completion failed", "item_id", itemID, "file_id", fileID, "completed", complete)
	}
}

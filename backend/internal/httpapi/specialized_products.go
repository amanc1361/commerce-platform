package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"commerce-platform/backend/internal/storage"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type fulfillmentConfig struct {
	Instructions    string `json:"instructions"`
	Mode            string `json:"mode"`
	DurationMinutes int    `json:"duration_minutes"`
	DownloadLimit   int    `json:"download_limit"`
	AccessDays      int    `json:"access_days"`
}
type downloadFile struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Size      int64     `json:"size"`
	CreatedAt time.Time `json:"created_at"`
}

func (s *Server) adminSpecializedProduct(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !editorialUUID.MatchString(id) {
		problem(w, 400, "invalid_product", "شناسه محصول معتبر نیست.")
		return
	}
	if r.Method == http.MethodPut {
		var body struct {
			Revision string            `json:"revision"`
			Kind     string            `json:"kind"`
			Config   fulfillmentConfig `json:"config"`
		}
		if decodeJSON(w, r, &body) != nil {
			return
		}
		body.Config.Instructions = strings.TrimSpace(body.Config.Instructions)
		if body.Revision == "" || !contains([]string{"physical", "digital", "service"}, body.Kind) || len(body.Config.Instructions) > 12000 || body.Config.DownloadLimit < 1 || body.Config.DownloadLimit > 1000 || body.Config.AccessDays < 0 || body.Config.AccessDays > 3650 || body.Config.DurationMinutes < 0 || body.Config.DurationMinutes > 99999 || !contains([]string{"remote", "onsite"}, body.Config.Mode) {
			problem(w, 422, "invalid_specialization", "نوع محصول، زمان خدمت و محدودیت دانلود را بررسی کنید.")
			return
		}
		if body.Kind == "service" && (body.Config.DurationMinutes < 1 || body.Config.Instructions == "") {
			problem(w, 422, "service_incomplete", "مدت و توضیح نحوه انجام خدمت را وارد کنید.")
			return
		}
		data, _ := json.Marshal(body.Config)
		tag, err := s.db.Exec(r.Context(), `UPDATE products SET kind=$2,fulfillment_config=$3,updated_at=now() WHERE id=$1 AND updated_at=$4::timestamptz`, id, body.Kind, data, body.Revision)
		if err != nil {
			problem(w, 409, "specialization_conflict", "نوع محصول منتشرشده یا دارای سفارش قابل تغییر نیست. برای کالای وزنی یا سریالی، محصول جداگانه بسازید؛ پیش از انتشار فایل دانلودی را اضافه کنید.")
			return
		}
		if tag.RowsAffected() == 0 {
			problem(w, 409, "specialization_conflict", "اطلاعات محصول تغییر کرده است. آخرین اطلاعات را دریافت و دوباره بررسی کنید.")
			return
		}
	}
	var kind string
	var config json.RawMessage
	var revision time.Time
	err := s.db.QueryRow(r.Context(), `SELECT kind,fulfillment_config,updated_at FROM products WHERE id=$1`, id).Scan(&kind, &config, &revision)
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 404, "not_found", "محصول پیدا نشد.")
		return
	}
	if err != nil {
		problem(w, 500, "load_failed", "دریافت نوع محصول انجام نشد.")
		return
	}
	rows, err := s.db.Query(r.Context(), `SELECT id::text,filename,size_bytes,created_at FROM product_download_files WHERE product_id=$1 AND is_active ORDER BY created_at,id`, id)
	if err != nil {
		problem(w, 500, "load_failed", "دریافت فایل‌ها انجام نشد.")
		return
	}
	files, err := pgx.CollectRows(rows, pgx.RowToStructByPos[downloadFile])
	if err != nil {
		problem(w, 500, "load_failed", "دریافت فایل‌ها انجام نشد.")
		return
	}
	write(w, 200, map[string]any{"data": map[string]any{"kind": kind, "config": config, "files": files, "revision": revision.Format(time.RFC3339Nano)}})
}
func (s *Server) adminUploadDownload(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !editorialUUID.MatchString(id) {
		problem(w, 400, "invalid_product", "شناسه محصول معتبر نیست.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, storage.MaxPrivateBytes+(1<<20))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		problem(w, 413, "file_too_large", "حداکثر حجم فایل دانلودی ۶۴ مگابایت است.")
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}
	source, header, err := r.FormFile("file")
	if err != nil {
		problem(w, 400, "missing_file", "فایل را انتخاب کنید.")
		return
	}
	defer source.Close()
	filename := strings.TrimSpace(filepath.Base(strings.ReplaceAll(header.Filename, "\\", "/")))
	if filename == "" || filename == "." || filename == ".." || len(filename) > 240 || strings.ContainsAny(filename, "\r\n\x00") {
		problem(w, 422, "invalid_filename", "نام فایل معتبر نیست.")
		return
	}
	object, err := s.media.SavePrivate(r.Context(), source)
	if errors.Is(err, storage.ErrFileTooLarge) {
		problem(w, 413, "file_too_large", "حداکثر حجم فایل ۶۴ مگابایت است.")
		return
	}
	if err != nil {
		problem(w, 422, "upload_failed", "فایل خالی است یا ذخیره آن انجام نشد.")
		return
	}
	retained := false
	defer func() {
		if !retained {
			_ = s.media.RemovePrivate(object.Key)
		}
	}()
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		problem(w, 500, "upload_failed", "ثبت فایل انجام نشد.")
		return
	}
	defer tx.Rollback(r.Context())
	var kind string
	if err = tx.QueryRow(r.Context(), `SELECT kind FROM products WHERE id=$1 FOR UPDATE`, id).Scan(&kind); err != nil || kind != "digital" {
		problem(w, 409, "not_digital", "ابتدا نوع محصول را دانلودی ذخیره کنید.")
		return
	}
	var existing downloadFile
	existingErr := tx.QueryRow(r.Context(), `SELECT id::text,filename,size_bytes,created_at FROM product_download_files WHERE product_id=$1 AND sha256=$2 AND is_active ORDER BY created_at LIMIT 1`, id, object.SHA256).Scan(&existing.ID, &existing.Name, &existing.Size, &existing.CreatedAt)
	if existingErr == nil {
		write(w, 200, map[string]any{"data": existing})
		return
	}
	if !errors.Is(existingErr, pgx.ErrNoRows) {
		problem(w, 500, "upload_failed", "بررسی فایل‌های قبلی انجام نشد.")
		return
	}
	var count int
	if err = tx.QueryRow(r.Context(), `SELECT count(*) FROM product_download_files WHERE product_id=$1 AND is_active`, id).Scan(&count); err != nil {
		problem(w, 500, "upload_failed", "ثبت فایل انجام نشد.")
		return
	}
	if count >= 10 {
		problem(w, 422, "file_limit", "هر محصول حداکثر ۱۰ فایل فعال دارد.")
		return
	}
	var fileID string
	if err = tx.QueryRow(r.Context(), `INSERT INTO product_download_files(product_id,storage_key,filename,size_bytes,sha256) VALUES($1,$2,$3,$4,$5) RETURNING id::text`, id, object.Key, filename, object.Size, object.SHA256).Scan(&fileID); err != nil {
		problem(w, 500, "upload_failed", "ثبت فایل انجام نشد.")
		return
	}
	retained = true
	if err = tx.Commit(r.Context()); err != nil {
		problem(w, 500, "upload_failed", "نتیجه ثبت فایل مشخص نیست. پیش از ارسال دوباره، آخرین اطلاعات محصول را دریافت کنید.")
		return
	}
	retained = true
	write(w, 201, map[string]any{"data": map[string]any{"id": fileID, "name": filename, "size": object.Size}})
}
func (s *Server) adminDisableDownload(w http.ResponseWriter, r *http.Request) {
	id, fileID := chi.URLParam(r, "id"), chi.URLParam(r, "fileID")
	if !editorialUUID.MatchString(id) || !editorialUUID.MatchString(fileID) {
		problem(w, 400, "invalid_file", "شناسه معتبر نیست.")
		return
	}
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		problem(w, 500, "remove_failed", "کنارگذاشتن فایل انجام نشد.")
		return
	}
	defer tx.Rollback(r.Context())
	var state string
	if err = tx.QueryRow(r.Context(), `SELECT state::text FROM products WHERE id=$1 FOR UPDATE`, id).Scan(&state); err != nil {
		problem(w, 404, "not_found", "محصول پیدا نشد.")
		return
	}
	var count int
	if err = tx.QueryRow(r.Context(), `SELECT count(*) FROM product_download_files WHERE product_id=$1 AND is_active`, id).Scan(&count); err != nil {
		problem(w, 500, "remove_failed", "دریافت فایل‌ها انجام نشد.")
		return
	}
	if state == "active" && count <= 1 {
		problem(w, 409, "last_file", "پیش از کنارگذاشتن آخرین فایل، جایگزین آن را اضافه کنید یا محصول را پیش‌نویس کنید.")
		return
	}
	tag, err := tx.Exec(r.Context(), `UPDATE product_download_files SET is_active=false WHERE product_id=$1 AND id=$2 AND is_active`, id, fileID)
	if err != nil || tag.RowsAffected() == 0 {
		problem(w, 404, "not_found", "فایل فعال پیدا نشد.")
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		problem(w, 500, "remove_failed", "ثبت تغییر انجام نشد.")
		return
	}
	write(w, 200, map[string]bool{"ok": true})
}

func (s *Server) customerDownload(w http.ResponseWriter, r *http.Request) {
	claims, _ := s.currentUser(r)
	itemID, fileID := chi.URLParam(r, "itemID"), chi.URLParam(r, "fileID")
	if !editorialUUID.MatchString(itemID) || !editorialUUID.MatchString(fileID) {
		http.NotFound(w, r)
		return
	}
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		problem(w, 500, "download_failed", "دریافت فایل انجام نشد.")
		return
	}
	defer tx.Rollback(r.Context())
	// Acquire the order before evaluating entitlement in a fresh statement, so a
	// concurrent refund cannot authorize a download using a pre-lock snapshot.
	var orderID string
	err = tx.QueryRow(r.Context(), `SELECT o.id::text FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE oi.id=$1 AND o.user_id=$2 FOR UPDATE OF o`, itemID, claims.UserID).Scan(&orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 403, "download_unavailable", "دسترسی فایل فعال نیست.")
		return
	}
	if err != nil {
		problem(w, 500, "download_failed", "بررسی خرید انجام نشد.")
		return
	}
	var key, name string
	var allowed bool
	err = tx.QueryRow(r.Context(), `SELECT f.storage_key,f.filename,
 d.download_count<coalesce((ful.config->>'download_limit')::int,20) AND
 (coalesce((ful.config->>'access_days')::int,30)=0 OR now() < coalesce((SELECT min(created_at) FROM order_status_history WHERE order_id=o.id AND to_status='paid'),o.created_at)+make_interval(days=>coalesce((ful.config->>'access_days')::int,30)))
 FROM order_item_downloads d JOIN order_item_fulfillments ful ON ful.order_item_id=d.order_item_id
 JOIN product_download_files f ON f.id=d.file_id JOIN order_items oi ON oi.id=d.order_item_id JOIN orders o ON o.id=oi.order_id
 WHERE d.order_item_id=$1 AND d.file_id=$2 AND o.user_id=$3 AND purchased_item_access(oi.id) FOR UPDATE OF d,o`, itemID, fileID, claims.UserID).Scan(&key, &name, &allowed)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && !allowed {
		problem(w, 403, "download_unavailable", "دسترسی فایل فعال نیست؛ وضعیت پرداخت، مهلت و تعداد دریافت را بررسی کنید.")
		return
	}
	if err != nil {
		problem(w, 500, "download_failed", "دریافت فایل انجام نشد.")
		return
	}
	file, err := s.media.OpenPrivate(key)
	if err != nil {
		problem(w, 503, "file_unavailable", "فایل فعلاً در دسترس نیست؛ با فروشگاه تماس بگیرید.")
		return
	}
	defer file.Close()
	if _, err = tx.Exec(r.Context(), `UPDATE order_item_downloads SET download_count=download_count+1 WHERE order_item_id=$1 AND file_id=$2`, itemID, fileID); err != nil {
		problem(w, 500, "download_failed", "دریافت فایل انجام نشد.")
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		problem(w, 500, "download_failed", "دریافت فایل انجام نشد.")
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	_, _ = io.Copy(w, file)
}

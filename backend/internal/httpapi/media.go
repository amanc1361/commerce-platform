package httpapi

import (
	"errors"
	"net/http"
	"os"
	"strings"

	"commerce-platform/backend/internal/storage"
	"github.com/go-chi/chi/v5"
)

func (s *Server) uploadMedia(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, s.media.MaxBytes()+(1<<20))
	if err := r.ParseMultipartForm(s.media.MaxBytes()); err != nil {
		problem(w, 413, "media_too_large", "حجم فایل بیشتر از حد مجاز است.")
		return
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		problem(w, 400, "missing_file", "فایل رسانه ارسال نشده است.")
		return
	}
	defer file.Close()

	object, err := s.media.Save(r.Context(), file)
	if errors.Is(err, storage.ErrFileTooLarge) {
		problem(w, 413, "media_too_large", "حجم فایل بیشتر از حد مجاز است.")
		return
	}
	if errors.Is(err, storage.ErrUnsupportedType) || errors.Is(err, storage.ErrEmptyFile) {
		problem(w, 422, "unsupported_media", "نوع فایل رسانه پشتیبانی نمی‌شود.")
		return
	}
	if err != nil {
		problem(w, 500, "storage_error", "ذخیره فایل انجام نشد.")
		return
	}
	if strings.HasPrefix(object.MIMEType, "image/") {
		if _, err := s.db.Exec(r.Context(), `INSERT INTO editorial_media_library(url) VALUES($1) ON CONFLICT DO NOTHING`, object.URL); err != nil {
			problem(w,500,"media_library_failed","ثبت تصویر در کتابخانه انجام نشد.")
			return
		}
	}
	write(w, http.StatusCreated, map[string]any{"data": object})
}

func (s *Server) serveMedia(w http.ResponseWriter, r *http.Request) {
	path, err := s.media.Resolve(chi.URLParam(r, "*"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeFile(w, r, path)
}

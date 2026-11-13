package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dysonkala/platform/backend/internal/auth"
	"github.com/dysonkala/platform/backend/internal/importer"
)

func (s *Server) adminImports(w http.ResponseWriter, r *http.Request) {
	jobs, err := s.imports.ListJobs(r.Context(), intParam(r, "limit", 30, 1, 100))
	if err != nil {
		problem(w, http.StatusInternalServerError, "imports_unavailable", "دریافت سابقه ایمپورت انجام نشد.")
		return
	}
	write(w, http.StatusOK, map[string]any{"data": jobs})
}

func (s *Server) adminCreateImport(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, s.imports.MaxBytes()+(1<<20))
	if err := r.ParseMultipartForm(s.imports.MaxBytes()); err != nil {
		problem(w, http.StatusRequestEntityTooLarge, "import_too_large", "حجم فایل ایمپورت بیشتر از حد مجاز است.")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		problem(w, http.StatusBadRequest, "missing_file", "فایل JSON یا CSV ارسال نشده است.")
		return
	}
	defer file.Close()

	dryRun := true
	if raw := strings.TrimSpace(r.FormValue("dry_run")); raw != "" {
		parsed, parseErr := strconv.ParseBool(raw)
		if parseErr != nil {
			problem(w, http.StatusUnprocessableEntity, "invalid_dry_run", "مقدار dry_run معتبر نیست.")
			return
		}
		dryRun = parsed
	}
	staged, err := s.imports.Stage(r.Context(), header.Filename, file)
	if errors.Is(err, importer.ErrFileTooLarge) {
		problem(w, http.StatusRequestEntityTooLarge, "import_too_large", "حجم فایل ایمپورت بیشتر از حد مجاز است.")
		return
	}
	if errors.Is(err, importer.ErrEmptyFile) || errors.Is(err, importer.ErrUnsupported) {
		problem(w, http.StatusUnprocessableEntity, "invalid_import_file", "فقط فایل JSON یا CSV غیرخالی پذیرفته می‌شود.")
		return
	}
	if err != nil {
		problem(w, http.StatusInternalServerError, "import_storage_error", "ذخیره فایل ایمپورت انجام نشد.")
		return
	}
	claims := r.Context().Value(authContextKey{}).(auth.Claims)
	actorID := claims.UserID
	job, err := s.imports.CreateJob(r.Context(), importer.CreateJobInput{
		ActorID: &actorID, Source: r.FormValue("source"), Domain: r.FormValue("domain"),
		OriginalName: header.Filename, DryRun: dryRun, Staged: staged,
	})
	if err != nil {
		_ = s.imports.Discard(staged.Key)
	}
	if errors.Is(err, importer.ErrAlreadyImported) {
		problem(w, http.StatusConflict, "already_imported", "این فایل قبلاً برای همین منبع ایمپورت شده است.")
		return
	}
	if err != nil {
		problem(w, http.StatusUnprocessableEntity, "invalid_import", err.Error())
		return
	}
	go func(created importer.Job) {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
		defer cancel()
		_, _ = s.imports.Run(ctx, created)
	}(job)
	write(w, http.StatusAccepted, map[string]any{"data": job})
}

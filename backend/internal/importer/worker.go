package importer

import (
	"context"
	"errors"
	"log/slog"
	"time"
)

// RunWorker also recovers legacy running jobs. Row locks prevent two processes
// from executing the same job. Files remain on the existing persistent staging volume.
func (s *Service) RunWorker(ctx context.Context) {
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		if err := s.processPending(ctx); err != nil && ctx.Err() == nil {
			slog.Error("import worker failed", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *Service) processPending(ctx context.Context) error {
	rows, err := s.db.Query(ctx, `SELECT id::text FROM import_jobs WHERE status IN ('pending','running') ORDER BY created_at,id LIMIT 20`)
	if err != nil {
		return err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, id := range ids {
		jobCtx, cancel := context.WithTimeout(ctx, 15*time.Minute)
		_, err = s.Run(jobCtx, Job{ID: id})
		cancel()
		if err != nil && !errors.Is(err, ErrJobUnavailable) {
			return err
		}
	}
	return nil
}

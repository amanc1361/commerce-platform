BEGIN;

CREATE INDEX import_jobs_pending_idx ON import_jobs(created_at,id)
  WHERE status IN ('pending','running');

COMMIT;

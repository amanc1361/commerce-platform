ALTER TABLE outbox_events
  ADD COLUMN available_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN locked_at timestamptz,
  ADD COLUMN last_error text;

DROP INDEX IF EXISTS outbox_pending_idx;
CREATE INDEX outbox_pending_idx
  ON outbox_events(available_at, id)
  WHERE processed_at IS NULL;

CREATE INDEX audit_logs_entity_idx
  ON audit_logs(entity_type, entity_id, created_at DESC);

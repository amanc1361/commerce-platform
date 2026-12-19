-- Keep total attempts for audit; a manual retry starts a new bounded cycle.
ALTER TABLE outbox_events ADD COLUMN retry_attempts integer NOT NULL DEFAULT 0 CHECK (retry_attempts >= 0);
ALTER TABLE outbox_events ADD COLUMN suspended_at timestamptz;
CREATE INDEX outbox_events_suspended_idx ON outbox_events(created_at) WHERE processed_at IS NULL AND suspended_at IS NOT NULL;

INSERT INTO outbox_events(topic,aggregate_id,payload)
SELECT 'payment.verify',p.id,'{}'::jsonb FROM payments p
WHERE p.status='pending' AND NOT EXISTS (
  SELECT 1 FROM outbox_events e WHERE e.topic='payment.verify' AND e.aggregate_id=p.id AND e.processed_at IS NULL
);

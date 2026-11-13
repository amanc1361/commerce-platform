BEGIN;

CREATE TABLE import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  source text NOT NULL CHECK(source ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  format text NOT NULL CHECK(format IN ('json','csv')),
  domain text,
  original_name text NOT NULL,
  storage_key text NOT NULL,
  checksum_sha256 char(64) NOT NULL CHECK(checksum_sha256 ~ '^[a-f0-9]{64}$'),
  size_bytes bigint NOT NULL CHECK(size_bytes > 0),
  dry_run boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','completed','failed')),
  report jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);

CREATE INDEX import_jobs_recent_idx ON import_jobs(created_at DESC, id);
CREATE INDEX import_jobs_source_idx ON import_jobs(source, created_at DESC);
CREATE UNIQUE INDEX import_jobs_committed_checksum_uq
  ON import_jobs(source, checksum_sha256)
  WHERE NOT dry_run AND status='completed';

CREATE TABLE import_external_refs (
  source text NOT NULL,
  entity_type text NOT NULL CHECK(entity_type IN ('brand','category','attribute','attribute_option','product')),
  external_id text NOT NULL,
  entity_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(source, entity_type, external_id),
  UNIQUE(source, entity_type, entity_id)
);

INSERT INTO permissions(code) VALUES ('imports.read'),('imports.write')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='administrator' AND p.code IN ('imports.read','imports.write')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code IN ('imports.read','imports.write')
WHERE r.code='catalog_manager'
ON CONFLICT DO NOTHING;

COMMIT;

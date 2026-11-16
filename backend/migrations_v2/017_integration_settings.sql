BEGIN;

CREATE TABLE integration_settings (
  kind text PRIMARY KEY CHECK (kind IN ('sms','payment')),
  provider text NOT NULL,
  is_enabled boolean NOT NULL DEFAULT false,
  public_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  secret_config bytea,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO permissions(code) VALUES ('settings.read') ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='administrator' AND p.code IN ('settings.read','settings.write')
ON CONFLICT DO NOTHING;

COMMIT;

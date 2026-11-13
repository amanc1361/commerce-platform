BEGIN;

CREATE UNIQUE INDEX promotions_code_normalized_uq
  ON promotions(upper(code))
  WHERE code IS NOT NULL;

ALTER TABLE promotions
  ADD CONSTRAINT promotions_code_format
  CHECK(code IS NULL OR code ~ '^[A-Z0-9_-]{3,32}$');

INSERT INTO permissions(code) VALUES ('promotions.read'),('promotions.write')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='administrator' AND p.code IN ('promotions.read','promotions.write')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code IN ('promotions.read','promotions.write')
WHERE r.code='order_manager'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code='promotions.read'
WHERE r.code='catalog_manager'
ON CONFLICT DO NOTHING;

COMMIT;

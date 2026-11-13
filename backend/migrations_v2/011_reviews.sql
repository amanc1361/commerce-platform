BEGIN;

CREATE INDEX reviews_status_recent_idx ON reviews(status,created_at DESC,id);
CREATE INDEX reviews_user_recent_idx ON reviews(user_id,created_at DESC,id);

INSERT INTO permissions(code) VALUES ('reviews.read'),('reviews.write')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='administrator' AND p.code IN ('reviews.read','reviews.write')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='catalog_manager' AND p.code IN ('reviews.read','reviews.write')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='order_manager' AND p.code='reviews.read'
ON CONFLICT DO NOTHING;

COMMIT;

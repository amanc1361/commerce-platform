BEGIN;

CREATE INDEX content_pages_status_updated_idx ON content_pages(status,updated_at DESC,id);
CREATE INDEX collections_active_position_idx ON collections(position,id) WHERE is_active;
CREATE INDEX collection_products_position_idx ON collection_products(collection_id,position,product_id);

INSERT INTO permissions(code) VALUES ('content.read'),('content.write')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code IN ('administrator','catalog_manager') AND p.code IN ('content.read','content.write')
ON CONFLICT DO NOTHING;

COMMIT;

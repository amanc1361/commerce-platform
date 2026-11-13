BEGIN;

CREATE INDEX returns_user_recent_idx ON returns(user_id,created_at DESC,id);
CREATE INDEX return_items_order_item_idx ON return_items(order_item_id);
CREATE INDEX refunds_return_idx ON refunds(return_id,created_at DESC) WHERE return_id IS NOT NULL;

INSERT INTO permissions(code) VALUES ('returns.read'),('returns.write'),('refunds.write')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='administrator' AND p.code IN ('returns.read','returns.write','refunds.write')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='order_manager' AND p.code IN ('returns.read','returns.write','refunds.write')
ON CONFLICT DO NOTHING;

COMMIT;

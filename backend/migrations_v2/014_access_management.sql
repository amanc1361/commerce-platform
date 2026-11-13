BEGIN;

INSERT INTO permissions(code) VALUES
  ('users.read'),('users.write'),('roles.read'),('roles.write')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='administrator' AND p.code IN ('users.read','users.write','roles.read','roles.write')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='order_manager' AND p.code='users.read'
ON CONFLICT DO NOTHING;

CREATE INDEX user_roles_role_user_idx ON user_roles(role_id,user_id);
CREATE INDEX users_active_created_idx ON users(is_active,created_at DESC,id);

COMMIT;

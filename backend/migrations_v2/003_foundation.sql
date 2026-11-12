BEGIN;

INSERT INTO roles(code,title) VALUES
  ('customer','مشتری'),
  ('administrator','مدیر سامانه'),
  ('catalog_manager','مدیر کاتالوگ'),
  ('order_manager','مدیر سفارش‌ها')
ON CONFLICT(code) DO UPDATE SET title=excluded.title;

INSERT INTO permissions(code) VALUES
  ('catalog.read'),('catalog.write'),('orders.read'),('orders.write'),
  ('customers.read'),('settings.write')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.code='administrator'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code IN ('catalog.read','catalog.write')
WHERE r.code='catalog_manager'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.code IN ('orders.read','orders.write','customers.read')
WHERE r.code='order_manager'
ON CONFLICT DO NOTHING;

INSERT INTO shipping_methods(code,name,base_price_rial,is_active) VALUES
  ('standard','ارسال استاندارد',0,true)
ON CONFLICT(code) DO UPDATE SET name=excluded.name;

INSERT INTO payment_providers(code,name,is_active) VALUES
  ('mock','پرداخت آزمایشی',true),
  ('zibal','زیبال',true),
  ('disabled','غیرفعال',false)
ON CONFLICT(code) DO UPDATE SET name=excluded.name;

COMMIT;

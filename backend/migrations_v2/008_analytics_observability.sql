BEGIN;

INSERT INTO permissions(code) VALUES ('analytics.read')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id
FROM roles r
JOIN permissions p ON p.code='analytics.read'
WHERE r.code IN ('administrator','catalog_manager','order_manager')
ON CONFLICT DO NOTHING;

CREATE INDEX audit_logs_created_at_idx ON audit_logs(created_at DESC);

CREATE OR REPLACE FUNCTION record_order_product_sales()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('paid','processing','shipped','delivered')
     AND OLD.status NOT IN ('paid','processing','shipped','delivered') THEN
    INSERT INTO product_daily_stats(product_id,day,units_sold,revenue_rial)
    SELECT v.product_id,
           (NEW.created_at AT TIME ZONE 'Asia/Tehran')::date,
           SUM(oi.quantity),
           SUM(oi.line_total_rial)
    FROM order_items oi
    JOIN product_variants v ON v.id=oi.variant_id
    WHERE oi.order_id=NEW.id
    GROUP BY v.product_id
    ON CONFLICT(product_id,day) DO UPDATE SET
      units_sold=product_daily_stats.units_sold+excluded.units_sold,
      revenue_rial=product_daily_stats.revenue_rial+excluded.revenue_rial;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_product_daily_stats ON orders;
CREATE TRIGGER orders_product_daily_stats
AFTER UPDATE OF status ON orders
FOR EACH ROW EXECUTE FUNCTION record_order_product_sales();

COMMIT;

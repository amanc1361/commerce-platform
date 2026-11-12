CREATE OR REPLACE FUNCTION enqueue_catalog_product_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO outbox_events(topic, aggregate_id, payload)
  VALUES ('catalog.product.changed', COALESCE(NEW.id, OLD.id), jsonb_build_object('operation', lower(TG_OP)));
  RETURN COALESCE(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS products_catalog_outbox ON products;

CREATE TRIGGER products_catalog_outbox
AFTER INSERT OR UPDATE OR DELETE ON products
FOR EACH ROW EXECUTE FUNCTION enqueue_catalog_product_event();

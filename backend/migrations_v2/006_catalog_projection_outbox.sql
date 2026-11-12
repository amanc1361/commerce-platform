-- Replace synchronous catalog projection refreshes with durable outbox work.
DROP TRIGGER IF EXISTS products_catalog_projection ON products;
DROP TRIGGER IF EXISTS variants_catalog_projection ON product_variants;
DROP TRIGGER IF EXISTS prices_catalog_projection ON variant_prices;
DROP TRIGGER IF EXISTS inventory_catalog_projection ON inventory;

CREATE OR REPLACE FUNCTION enqueue_catalog_variant_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO outbox_events(topic, aggregate_id, payload)
  VALUES (
    'catalog.product.changed',
    COALESCE(NEW.product_id, OLD.product_id),
    jsonb_build_object('operation', lower(TG_OP), 'source', TG_TABLE_NAME)
  );
  RETURN COALESCE(NEW, OLD);
END $$;

CREATE OR REPLACE FUNCTION enqueue_catalog_variant_child_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_product_id uuid;
BEGIN
  SELECT product_id INTO target_product_id
  FROM product_variants
  WHERE id=COALESCE(NEW.variant_id, OLD.variant_id);

  IF target_product_id IS NOT NULL THEN
    INSERT INTO outbox_events(topic, aggregate_id, payload)
    VALUES (
      'catalog.product.changed',
      target_product_id,
      jsonb_build_object('operation', lower(TG_OP), 'source', TG_TABLE_NAME)
    );
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS variants_catalog_outbox ON product_variants;
CREATE TRIGGER variants_catalog_outbox
AFTER INSERT OR UPDATE OR DELETE ON product_variants
FOR EACH ROW EXECUTE FUNCTION enqueue_catalog_variant_event();

DROP TRIGGER IF EXISTS prices_catalog_outbox ON variant_prices;
CREATE TRIGGER prices_catalog_outbox
AFTER INSERT OR UPDATE OR DELETE ON variant_prices
FOR EACH ROW EXECUTE FUNCTION enqueue_catalog_variant_child_event();

DROP TRIGGER IF EXISTS inventory_catalog_outbox ON inventory;
CREATE TRIGGER inventory_catalog_outbox
AFTER INSERT OR UPDATE OR DELETE ON inventory
FOR EACH ROW EXECUTE FUNCTION enqueue_catalog_variant_child_event();

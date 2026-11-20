BEGIN;

ALTER TABLE integration_settings DROP CONSTRAINT IF EXISTS integration_settings_kind_check;
ALTER TABLE integration_settings
  ADD CONSTRAINT integration_settings_kind_check
  CHECK (kind IN ('sms','payment','torob'));

ALTER TABLE orders
  ADD COLUMN torob_clid text,
  ADD COLUMN torob_attributed_at timestamptz,
  ADD CONSTRAINT orders_torob_clid_length CHECK (torob_clid IS NULL OR length(torob_clid) BETWEEN 1 AND 200),
  ADD CONSTRAINT orders_torob_attribution_pair CHECK ((torob_clid IS NULL) = (torob_attributed_at IS NULL));

CREATE INDEX orders_torob_purchase_idx
  ON orders(created_at, id)
  WHERE torob_clid IS NOT NULL;

CREATE TABLE torob_product_updates (
  product_id uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  queued_at timestamptz NOT NULL DEFAULT now(),
  available_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  locked_at timestamptz,
  last_error text
);

CREATE INDEX torob_product_updates_pending_idx
  ON torob_product_updates(available_at, queued_at);

-- Product media, specifications, and variant metadata are part of the Torob
-- representation too. Touch the parent product so date_updated and the
-- existing catalog outbox both observe those changes.
CREATE OR REPLACE FUNCTION touch_catalog_product_from_child() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_product_id uuid;
  target_variant_id uuid;
BEGIN
  target_product_id := COALESCE(to_jsonb(NEW)->>'product_id', to_jsonb(OLD)->>'product_id')::uuid;
  IF target_product_id IS NULL THEN
    target_variant_id := COALESCE(to_jsonb(NEW)->>'variant_id', to_jsonb(OLD)->>'variant_id')::uuid;
    SELECT product_id INTO target_product_id FROM product_variants WHERE id=target_variant_id;
  END IF;
  IF target_product_id IS NOT NULL THEN
    UPDATE products SET updated_at=now() WHERE id=target_product_id;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

CREATE TRIGGER product_variants_touch_product
AFTER INSERT OR UPDATE OR DELETE ON product_variants
FOR EACH ROW EXECUTE FUNCTION touch_catalog_product_from_child();

CREATE TRIGGER product_media_touch_product
AFTER INSERT OR UPDATE OR DELETE ON product_media
FOR EACH ROW EXECUTE FUNCTION touch_catalog_product_from_child();

CREATE TRIGGER product_attributes_touch_product
AFTER INSERT OR UPDATE OR DELETE ON product_attribute_values
FOR EACH ROW EXECUTE FUNCTION touch_catalog_product_from_child();

CREATE TRIGGER variant_attributes_touch_product
AFTER INSERT OR UPDATE OR DELETE ON variant_attribute_values
FOR EACH ROW EXECUTE FUNCTION touch_catalog_product_from_child();

COMMIT;

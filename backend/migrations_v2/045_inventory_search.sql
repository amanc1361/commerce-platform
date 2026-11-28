BEGIN;

-- Keep one searchable document per variant. The final query still checks the
-- original fields, so substrings crossing document separators cannot add results.
CREATE TABLE inventory_search (
  variant_id uuid PRIMARY KEY REFERENCES product_variants(id) ON DELETE CASCADE,
  document text NOT NULL
);
CREATE INDEX inventory_search_document_idx ON inventory_search USING gin(document gin_trgm_ops);

CREATE FUNCTION refresh_inventory_search(target_product uuid, target_variant uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  -- Serialize document refreshes with concurrent product and variant edits.
  PERFORM id FROM products WHERE id=target_product FOR NO KEY UPDATE;
  INSERT INTO inventory_search(variant_id,document)
  SELECT v.id,lower(translate(concat_ws(chr(1),
    concat_ws(' ',p.name,b.name,v.title),v.sku,v.barcode,p.model,
    regexp_replace(v.sku,'[[:space:]‌-]','','g'),
    regexp_replace(v.barcode,'[[:space:]‌-]','','g'),
    regexp_replace(p.model,'[[:space:]‌-]','','g')),
    'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','یک01234567890123456789'))
  FROM products p JOIN product_variants v ON v.product_id=p.id
  LEFT JOIN brands b ON b.id=p.brand_id
  WHERE p.id=target_product AND (target_variant IS NULL OR v.id=target_variant)
  ON CONFLICT(variant_id) DO UPDATE SET document=excluded.document;
END;
$$;

CREATE FUNCTION inventory_search_variant_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refresh_inventory_search(NEW.product_id,NEW.id);
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_search_variant_write AFTER INSERT OR UPDATE OF product_id,sku,barcode,title
  ON product_variants FOR EACH ROW EXECUTE FUNCTION inventory_search_variant_changed();

CREATE FUNCTION inventory_search_product_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refresh_inventory_search(NEW.id);
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_search_product_write AFTER UPDATE OF name,model,brand_id
  ON products FOR EACH ROW EXECUTE FUNCTION inventory_search_product_changed();

CREATE FUNCTION inventory_search_brand_changed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE product_id uuid;
BEGIN
  FOR product_id IN SELECT id FROM products WHERE brand_id=NEW.id LOOP
    PERFORM refresh_inventory_search(product_id);
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_search_brand_write AFTER UPDATE OF name
  ON brands FOR EACH ROW EXECUTE FUNCTION inventory_search_brand_changed();

-- Backfill all existing variants in one statement.
INSERT INTO inventory_search(variant_id,document)
SELECT v.id,lower(translate(concat_ws(chr(1),
  concat_ws(' ',p.name,b.name,v.title),v.sku,v.barcode,p.model,
  regexp_replace(v.sku,'[[:space:]‌-]','','g'),
  regexp_replace(v.barcode,'[[:space:]‌-]','','g'),
  regexp_replace(p.model,'[[:space:]‌-]','','g')),
  'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','یک01234567890123456789'))
FROM products p JOIN product_variants v ON v.product_id=p.id
LEFT JOIN brands b ON b.id=p.brand_id;

COMMIT;

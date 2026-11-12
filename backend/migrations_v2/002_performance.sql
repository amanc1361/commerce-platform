-- PostgreSQL 15+; apply after 001_schema.sql; development database.
BEGIN;
-- Read model for catalog listing. Kept current by database triggers below.
CREATE TABLE IF NOT EXISTS catalog_listing (
 product_id uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
 primary_category_id uuid REFERENCES categories(id),
 brand_id uuid REFERENCES brands(id),
 product_name text NOT NULL,
 product_slug text NOT NULL,
 published_at timestamptz,
 min_price_rial bigint,
 max_price_rial bigint,
 available_units bigint NOT NULL DEFAULT 0,
 has_discount boolean NOT NULL DEFAULT false,
 is_available boolean NOT NULL DEFAULT false,
 search_normalized text NOT NULL DEFAULT '',
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(min_price_rial IS NULL OR min_price_rial>=0),
 CHECK(max_price_rial IS NULL OR max_price_rial>=min_price_rial),
 CHECK(available_units>=0)
);
CREATE INDEX IF NOT EXISTS catalog_category_recent_idx ON catalog_listing(primary_category_id,published_at DESC,product_id DESC) WHERE is_available;
CREATE INDEX IF NOT EXISTS catalog_category_price_idx ON catalog_listing(primary_category_id,min_price_rial,product_id) WHERE is_available AND min_price_rial IS NOT NULL;
CREATE INDEX IF NOT EXISTS catalog_brand_price_idx ON catalog_listing(brand_id,min_price_rial,product_id) WHERE is_available AND min_price_rial IS NOT NULL;
CREATE INDEX IF NOT EXISTS catalog_discount_recent_idx ON catalog_listing(published_at DESC,product_id) WHERE is_available AND has_discount;
CREATE INDEX IF NOT EXISTS catalog_search_trgm_idx ON catalog_listing USING gin(search_normalized gin_trgm_ops);
-- Partial filter indexes for high-frequency read paths
CREATE INDEX IF NOT EXISTS variant_price_sort_idx ON variant_prices(price_rial,variant_id);
CREATE INDEX IF NOT EXISTS inventory_available_idx ON inventory(variant_id) WHERE on_hand>reserved;
CREATE INDEX IF NOT EXISTS review_rating_approved_idx ON reviews(product_id,rating) WHERE status='approved';
CREATE INDEX IF NOT EXISTS product_stats_sales_idx ON product_daily_stats(day,units_sold DESC,product_id);
CREATE INDEX IF NOT EXISTS order_items_order_variant_idx ON order_items(order_id,variant_id);
-- Avoid adding indexes already covered by an existing PK unless EXPLAIN proves need.
CREATE TABLE IF NOT EXISTS product_rating_summary (
 product_id uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
 approved_count bigint NOT NULL DEFAULT 0 CHECK(approved_count>=0),
 rating_sum bigint NOT NULL DEFAULT 0 CHECK(rating_sum>=0),
 updated_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
-- Initial snapshot: repeat after initial data import. Subsequent updates should be driven
-- by outbox events or application code; a scheduled full refresh is a fallback only.
INSERT INTO catalog_listing(product_id,primary_category_id,brand_id,product_name,product_slug,published_at,min_price_rial,max_price_rial,available_units,has_discount,is_available,search_normalized)
SELECT p.id,p.primary_category_id,p.brand_id,p.name,p.slug,p.published_at,
       min(vp.price_rial) FILTER (WHERE v.is_active),
       max(vp.price_rial) FILTER (WHERE v.is_active),
       coalesce(sum(greatest(i.on_hand-i.reserved,0)) FILTER (WHERE v.is_active),0),
       coalesce(bool_or(v.is_active AND vp.compare_at_rial>vp.price_rial),false),
       coalesce(bool_or(v.is_active AND i.on_hand>i.reserved AND vp.variant_id IS NOT NULL),false),
       lower(replace(coalesce(p.name,'')||' '||coalesce(p.model,''),U&'\200C',' '))
FROM products p
LEFT JOIN product_variants v ON v.product_id=p.id
LEFT JOIN variant_prices vp ON vp.variant_id=v.id
LEFT JOIN inventory i ON i.variant_id=v.id
WHERE p.state='active'
GROUP BY p.id
ON CONFLICT(product_id) DO UPDATE SET
 primary_category_id=excluded.primary_category_id,brand_id=excluded.brand_id,
 product_name=excluded.product_name,product_slug=excluded.product_slug,
 published_at=excluded.published_at,min_price_rial=excluded.min_price_rial,
 max_price_rial=excluded.max_price_rial,available_units=excluded.available_units,
 has_discount=excluded.has_discount,is_available=excluded.is_available,
 search_normalized=excluded.search_normalized,updated_at=now();
-- Important: delete archived rows from projection in the event handler.
INSERT INTO product_rating_summary(product_id,approved_count,rating_sum)
SELECT p.id,count(r.id),coalesce(sum(r.rating),0)
FROM products p LEFT JOIN reviews r ON r.product_id=p.id AND r.status='approved'
GROUP BY p.id
ON CONFLICT(product_id) DO UPDATE SET approved_count=excluded.approved_count,rating_sum=excluded.rating_sum,updated_at=now();
ANALYZE catalog_listing;
ANALYZE product_rating_summary;

CREATE OR REPLACE FUNCTION refresh_catalog_listing(target_product_id uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM catalog_listing WHERE product_id=target_product_id;
  INSERT INTO catalog_listing(product_id,primary_category_id,brand_id,product_name,product_slug,published_at,min_price_rial,max_price_rial,available_units,has_discount,is_available,search_normalized)
  SELECT p.id,p.primary_category_id,p.brand_id,p.name,p.slug,p.published_at,
         min(vp.price_rial) FILTER (WHERE v.is_active),
         max(vp.price_rial) FILTER (WHERE v.is_active),
         coalesce(sum(greatest(i.on_hand-i.reserved,0)) FILTER (WHERE v.is_active),0),
         coalesce(bool_or(v.is_active AND vp.compare_at_rial>vp.price_rial),false),
         coalesce(bool_or(v.is_active AND i.on_hand>i.reserved AND vp.variant_id IS NOT NULL),false),
         lower(replace(coalesce(p.name,'')||' '||coalesce(p.model,''),U&'\200C',' '))
  FROM products p
  LEFT JOIN product_variants v ON v.product_id=p.id
  LEFT JOIN variant_prices vp ON vp.variant_id=v.id
  LEFT JOIN inventory i ON i.variant_id=v.id
  WHERE p.id=target_product_id AND p.state='active'
  GROUP BY p.id;
END $$;

CREATE OR REPLACE FUNCTION catalog_projection_from_product() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refresh_catalog_listing(COALESCE(NEW.id,OLD.id));
  RETURN COALESCE(NEW,OLD);
END $$;

CREATE OR REPLACE FUNCTION catalog_projection_from_variant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refresh_catalog_listing(COALESCE(NEW.product_id,OLD.product_id));
  RETURN COALESCE(NEW,OLD);
END $$;

CREATE OR REPLACE FUNCTION catalog_projection_from_variant_child() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE product_id_value uuid;
BEGIN
  SELECT product_id INTO product_id_value FROM product_variants WHERE id=COALESCE(NEW.variant_id,OLD.variant_id);
  IF product_id_value IS NOT NULL THEN PERFORM refresh_catalog_listing(product_id_value); END IF;
  RETURN COALESCE(NEW,OLD);
END $$;

CREATE TRIGGER products_catalog_projection AFTER INSERT OR UPDATE OR DELETE ON products FOR EACH ROW EXECUTE FUNCTION catalog_projection_from_product();
CREATE TRIGGER variants_catalog_projection AFTER INSERT OR UPDATE OR DELETE ON product_variants FOR EACH ROW EXECUTE FUNCTION catalog_projection_from_variant();
CREATE TRIGGER prices_catalog_projection AFTER INSERT OR UPDATE OR DELETE ON variant_prices FOR EACH ROW EXECUTE FUNCTION catalog_projection_from_variant_child();
CREATE TRIGGER inventory_catalog_projection AFTER INSERT OR UPDATE OR DELETE ON inventory FOR EACH ROW EXECUTE FUNCTION catalog_projection_from_variant_child();

CREATE OR REPLACE FUNCTION refresh_product_rating_summary() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_product_id uuid := COALESCE(NEW.product_id,OLD.product_id);
BEGIN
  INSERT INTO product_rating_summary(product_id,approved_count,rating_sum)
  SELECT p.id,count(r.id),coalesce(sum(r.rating),0)
  FROM products p LEFT JOIN reviews r ON r.product_id=p.id AND r.status='approved'
  WHERE p.id=target_product_id GROUP BY p.id
  ON CONFLICT(product_id) DO UPDATE SET approved_count=excluded.approved_count,rating_sum=excluded.rating_sum,updated_at=now();
  RETURN COALESCE(NEW,OLD);
END $$;
CREATE TRIGGER reviews_rating_projection AFTER INSERT OR UPDATE OR DELETE ON reviews FOR EACH ROW EXECUTE FUNCTION refresh_product_rating_summary();



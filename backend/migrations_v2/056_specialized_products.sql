ALTER TABLE products ADD COLUMN kind text NOT NULL DEFAULT 'physical' CHECK(kind IN ('physical','digital','service'));
ALTER TABLE products ADD COLUMN fulfillment_config jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(fulfillment_config)='object');

CREATE TABLE product_download_files (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product_id uuid NOT NULL REFERENCES products(id),
 storage_key text NOT NULL UNIQUE, filename text NOT NULL, size_bytes bigint NOT NULL CHECK(size_bytes>0),
 sha256 text NOT NULL, is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_download_files_product_idx ON product_download_files(product_id) WHERE is_active;

CREATE TABLE order_item_fulfillments (
 order_item_id uuid PRIMARY KEY REFERENCES order_items(id), kind text NOT NULL CHECK(kind IN ('digital','service')),
 config jsonb NOT NULL, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','scheduled','completed')),
 scheduled_at timestamptz, note text NOT NULL DEFAULT '', revision bigint NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE order_item_downloads (
 order_item_id uuid NOT NULL REFERENCES order_item_fulfillments(order_item_id),
 file_id uuid NOT NULL REFERENCES product_download_files(id), download_count int NOT NULL DEFAULT 0 CHECK(download_count>=0),
 PRIMARY KEY(order_item_id,file_id)
);

CREATE FUNCTION snapshot_specialized_product() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE product products; attached int;
BEGIN
 SELECT p.* INTO product FROM products p JOIN product_variants v ON v.product_id=p.id WHERE v.id=NEW.variant_id FOR SHARE OF p;
 IF product.kind IN ('digital','service') THEN
  INSERT INTO order_item_fulfillments(order_item_id,kind,config) VALUES(NEW.id,product.kind,product.fulfillment_config);
  IF product.kind='digital' THEN
   INSERT INTO order_item_downloads(order_item_id,file_id) SELECT NEW.id,id FROM product_download_files WHERE product_id=product.id AND is_active;
   GET DIAGNOSTICS attached=ROW_COUNT;
   IF attached=0 THEN RAISE EXCEPTION 'digital product has no downloadable file' USING ERRCODE='23514'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER snapshot_specialized_product AFTER INSERT ON order_items FOR EACH ROW EXECUTE FUNCTION snapshot_specialized_product();

CREATE FUNCTION validate_specialized_product() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.kind<>OLD.kind THEN
  IF OLD.state<>'draft' OR OLD.published_at IS NOT NULL OR EXISTS(SELECT 1 FROM order_items oi JOIN product_variants v ON v.id=oi.variant_id WHERE v.product_id=NEW.id) THEN
   RAISE EXCEPTION 'product kind is locked after publication or purchase' USING ERRCODE='23514';
  END IF;
  IF NEW.kind<>'physical' AND EXISTS(SELECT 1 FROM product_variants WHERE product_id=NEW.id AND (sale_step_grams IS NOT NULL OR tracking_mode<>'none')) THEN
   RAISE EXCEPTION 'tracked or weighted product cannot be nonphysical' USING ERRCODE='23514';
  END IF;
 END IF;
 IF NEW.kind='digital' AND NEW.state='active' AND NOT EXISTS(SELECT 1 FROM product_download_files WHERE product_id=NEW.id AND is_active) THEN
  RAISE EXCEPTION 'upload a private file before publishing' USING ERRCODE='23514';
 END IF;
 IF NEW.kind='service' AND NEW.state='active' AND (
  coalesce(NEW.fulfillment_config->>'instructions','')='' OR
  coalesce(NEW.fulfillment_config->>'mode','') NOT IN ('remote','onsite') OR
  coalesce(NEW.fulfillment_config->>'duration_minutes','') !~ '^[1-9][0-9]{0,4}$'
 ) THEN RAISE EXCEPTION 'service details are incomplete' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_specialized_product BEFORE INSERT OR UPDATE ON products FOR EACH ROW EXECUTE FUNCTION validate_specialized_product();

CREATE FUNCTION validate_specialized_variant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM products WHERE id=NEW.product_id FOR SHARE;
 IF (NEW.sale_step_grams IS NOT NULL OR NEW.tracking_mode<>'none') AND EXISTS(SELECT 1 FROM products WHERE id=NEW.product_id AND kind<>'physical') THEN
  RAISE EXCEPTION 'serial and weighted stock require a physical product' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_specialized_variant BEFORE INSERT OR UPDATE ON product_variants FOR EACH ROW EXECUTE FUNCTION validate_specialized_variant();

CREATE FUNCTION complete_fulfilled_order(target uuid, actor uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE previous order_state;
BEGIN
 SELECT status INTO previous FROM orders WHERE id=target FOR UPDATE;
 IF previous NOT IN ('paid','processing','shipped') THEN RETURN; END IF;
 UPDATE order_item_fulfillments SET status='completed',revision=revision+1,updated_at=now()
 WHERE kind='digital' AND status<>'completed' AND order_item_id IN (SELECT id FROM order_items WHERE order_id=target);
 IF EXISTS(SELECT 1 FROM order_items WHERE order_id=target) AND NOT EXISTS(
  SELECT 1 FROM order_items oi LEFT JOIN order_item_fulfillments f ON f.order_item_id=oi.id
  WHERE oi.order_id=target AND ((f.order_item_id IS NOT NULL AND f.status<>'completed') OR (f.order_item_id IS NULL AND NOT EXISTS(SELECT 1 FROM shipments WHERE order_id=target AND status='delivered')))
 ) THEN
  UPDATE orders SET status='delivered',updated_at=now() WHERE id=target;
  INSERT INTO order_status_history(order_id,from_status,to_status,actor_id,reason) VALUES(target,previous,'delivered',actor,'nonphysical_fulfilled');
 END IF;
END $$;

CREATE FUNCTION purchased_item_access(target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
  SELECT 1 FROM order_items oi JOIN orders o ON o.id=oi.order_id
  WHERE oi.id=target AND o.status IN ('paid','processing','shipped','delivered','partially_refunded')
   AND NOT EXISTS(SELECT 1 FROM return_items ri JOIN refunds r ON r.return_id=ri.return_id
                  WHERE ri.order_item_id=oi.id AND r.status IN ('pending','succeeded'))
 );
$$;

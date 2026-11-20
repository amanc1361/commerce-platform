ALTER TABLE shipping_methods ADD COLUMN delivery_note text NOT NULL DEFAULT '';
CREATE TABLE stock_watches (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), ready_at timestamptz,
 sms_sent_at timestamptz, next_attempt timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,variant_id)
);
CREATE INDEX stock_watch_pending ON stock_watches(variant_id) WHERE ready_at IS NULL;
CREATE TABLE catalog_search_daily (
 day date NOT NULL,term text NOT NULL, requests bigint NOT NULL DEFAULT 0, empty_results bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(day,term)
);
ALTER TABLE product_daily_stats ADD COLUMN cart_additions bigint NOT NULL DEFAULT 0;
CREATE FUNCTION record_cart_addition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_setting('store.merging_cart',true)='yes' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.quantity<=OLD.quantity THEN RETURN NEW; END IF;
 INSERT INTO product_daily_stats(product_id,day,cart_additions)
 SELECT product_id,(now() AT TIME ZONE 'Asia/Tehran')::date,1 FROM product_variants WHERE id=NEW.variant_id
 ON CONFLICT(product_id,day) DO UPDATE SET cart_additions=product_daily_stats.cart_additions+1;
 RETURN NEW;
END $$;
CREATE TRIGGER cart_item_activity AFTER INSERT OR UPDATE OF quantity ON cart_items
 FOR EACH ROW WHEN (pg_trigger_depth()=0) EXECUTE FUNCTION record_cart_addition();
CREATE VIEW storefront_stock AS
 SELECT v.id AS variant_id,v.sku,p.id AS product_id,p.slug,p.name,v.title,
 coalesce(i.on_hand>i.reserved AND vp.price_rial>0,false) AS purchasable
 FROM product_variants v JOIN products p ON p.id=v.product_id
 LEFT JOIN inventory i ON i.variant_id=v.id LEFT JOIN variant_prices vp ON vp.variant_id=v.id
 WHERE v.is_active AND p.state='active';
CREATE TABLE catalog_search_aliases (
 alias text PRIMARY KEY, phrase text NOT NULL, target text NOT NULL,
 CHECK (length(phrase) BETWEEN 1 AND 120 AND length(target) BETWEEN 1 AND 120)
);

-- One physical bin per product. Existing variants remain independent by default.
CREATE TABLE bulk_stock (
 product_id uuid PRIMARY KEY REFERENCES products(id), grams bigint NOT NULL CHECK(grams BETWEEN 0 AND 2147483647),
 reserved_grams bigint NOT NULL DEFAULT 0 CHECK(reserved_grams BETWEEN 0 AND grams)
);
ALTER TABLE product_variants ADD COLUMN sale_step_grams integer CHECK(sale_step_grams>0);
CREATE FUNCTION sync_bulk_stock(product uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE previous text := coalesce(current_setting('store.sync_bulk',true),'');
BEGIN
 PERFORM set_config('store.sync_bulk','yes',true);
 UPDATE inventory i SET on_hand=i.reserved+((b.grams-b.reserved_grams)/v.sale_step_grams)::int,updated_at=now()
 FROM product_variants v JOIN bulk_stock b ON b.product_id=v.product_id
 WHERE b.product_id=product AND v.sale_step_grams IS NOT NULL AND i.variant_id=v.id
 AND i.on_hand<>i.reserved+((b.grams-b.reserved_grams)/v.sale_step_grams)::int;
 PERFORM set_config('store.sync_bulk',previous,true);
END $$;
CREATE FUNCTION apply_bulk_delta() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE product uuid; step integer;
BEGIN
 IF current_setting('store.sync_bulk',true)='yes' THEN RETURN NEW; END IF;
 SELECT product_id,sale_step_grams INTO product,step FROM product_variants WHERE id=NEW.variant_id;
 IF step IS NULL THEN RETURN NEW; END IF;
 UPDATE bulk_stock SET grams=grams+(NEW.on_hand::bigint-OLD.on_hand)*step,
 reserved_grams=reserved_grams+(NEW.reserved::bigint-OLD.reserved)*step WHERE product_id=product;
 PERFORM sync_bulk_stock(product);
 RETURN NEW;
END $$;
CREATE TRIGGER bulk_inventory_delta AFTER UPDATE OF on_hand,reserved ON inventory FOR EACH ROW
 WHEN(NEW.on_hand<>OLD.on_hand OR NEW.reserved<>OLD.reserved) EXECUTE FUNCTION apply_bulk_delta();

-- Capacity for this SKU after accounting for other sizes already in the cart.
CREATE FUNCTION cart_bulk_capacity(cart uuid,variant uuid,ordinary integer) RETURNS integer
LANGUAGE sql STABLE AS $$
 SELECT coalesce((SELECT greatest(0,b.grams-b.reserved_grams-coalesce((
   SELECT sum(ci.quantity::bigint*sibling.sale_step_grams) FROM cart_items ci
   JOIN product_variants sibling ON sibling.id=ci.variant_id
   WHERE ci.cart_id=cart AND sibling.product_id=v.product_id AND sibling.id<>v.id
 ),0)) / v.sale_step_grams FROM product_variants v JOIN bulk_stock b ON b.product_id=v.product_id
 WHERE v.id=variant AND v.sale_step_grams IS NOT NULL),ordinary)::integer
$$;

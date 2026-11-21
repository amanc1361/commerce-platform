-- Free stock is reserved by serial or by earliest usable lot in the checkout transaction.
ALTER TABLE product_variants ADD COLUMN tracking_mode text NOT NULL DEFAULT 'none'
 CHECK (tracking_mode IN ('none','serial','lot')),
 ADD CHECK (tracking_mode='none' OR sale_step_grams IS NULL);
CREATE TABLE stock_codes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),variant_id uuid NOT NULL REFERENCES product_variants(id),
 code text NOT NULL CHECK (length(trim(code)) BETWEEN 1 AND 160), expires_on date,
 free integer NOT NULL CHECK(free>=0 AND (expires_on IS NOT NULL OR free<=1)),
 UNIQUE(variant_id,code)
);
CREATE UNIQUE INDEX stock_serial_unique ON stock_codes(code) WHERE expires_on IS NULL;
CREATE INDEX stock_lot_picking ON stock_codes(variant_id,expires_on,id) WHERE free>0;
CREATE INDEX stock_code_lookup ON stock_codes(code);
CREATE TABLE stock_receipts (
 request_id uuid PRIMARY KEY, variant_id uuid NOT NULL REFERENCES product_variants(id),
 payload jsonb NOT NULL, actor uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE stock_allocations (
 item_id uuid NOT NULL REFERENCES order_items(id), stock_id uuid NOT NULL REFERENCES stock_codes(id),
 quantity integer NOT NULL CHECK(quantity>0), PRIMARY KEY(item_id,stock_id)
);
CREATE INDEX stock_allocations_trace ON stock_allocations(stock_id);
CREATE TABLE stock_returns (
 return_id uuid NOT NULL, item_id uuid NOT NULL, stock_id uuid NOT NULL,
 quantity integer NOT NULL CHECK(quantity>0), restocked boolean NOT NULL,
 PRIMARY KEY(return_id,item_id,stock_id),
 FOREIGN KEY(return_id,item_id) REFERENCES return_items(return_id,order_item_id),
 FOREIGN KEY(item_id,stock_id) REFERENCES stock_allocations(item_id,stock_id)
);
CREATE FUNCTION trace_today() RETURNS date LANGUAGE sql STABLE AS $$
 SELECT (now() AT TIME ZONE 'Asia/Tehran')::date
$$;
CREATE FUNCTION pick_stock_codes(item uuid,variant uuid,needed integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE src record; take integer;
BEGIN
 FOR src IN SELECT id,free FROM stock_codes WHERE variant_id=variant AND free>0
 AND (expires_on IS NULL OR expires_on>=trace_today()) ORDER BY expires_on NULLS LAST,code,id FOR UPDATE LOOP
  take:=least(needed,src.free);
  INSERT INTO stock_allocations VALUES(item,src.id,take)
   ON CONFLICT(item_id,stock_id) DO UPDATE SET quantity=stock_allocations.quantity+excluded.quantity;
  UPDATE stock_codes SET free=free-take WHERE id=src.id;
  needed:=needed-take;
  IF needed=0 THEN RETURN; END IF;
 END LOOP;
 RAISE EXCEPTION 'insufficient unexpired tracked stock' USING ERRCODE='P3501';
END $$;
CREATE FUNCTION trace_reservation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF EXISTS(SELECT FROM product_variants WHERE id=NEW.variant_id AND tracking_mode<>'none') THEN
   PERFORM pick_stock_codes(NEW.order_item_id,NEW.variant_id,NEW.quantity);
  END IF;
 ELSIF OLD.status='active' AND NEW.status IN ('expired','released') THEN
  WITH released AS (DELETE FROM stock_allocations WHERE item_id=NEW.order_item_id RETURNING *)
  UPDATE stock_codes c SET free=c.free+a.quantity FROM released a WHERE c.id=a.stock_id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER trace_reservation AFTER INSERT OR UPDATE OF status ON inventory_reservations
 FOR EACH ROW EXECUTE FUNCTION trace_reservation();

-- Existing adjustment, import and integration paths must not silently create anonymous tracked stock.
CREATE FUNCTION check_tracked_inventory() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE variant uuid:=coalesce(NEW.variant_id,OLD.variant_id);
BEGIN
 IF EXISTS(SELECT FROM product_variants WHERE id=variant AND tracking_mode<>'none')
 AND coalesce((SELECT on_hand-reserved FROM inventory WHERE variant_id=variant),0)
 <> (SELECT coalesce(sum(free),0) FROM stock_codes WHERE variant_id=variant) THEN
  RAISE EXCEPTION 'tracked inventory requires stock codes' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trace_inventory_check AFTER INSERT OR UPDATE OR DELETE ON inventory
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_tracked_inventory();
CREATE CONSTRAINT TRIGGER trace_codes_check AFTER INSERT OR UPDATE OR DELETE ON stock_codes
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_tracked_inventory();

CREATE FUNCTION retire_expired_stock() RETURNS void LANGUAGE plpgsql AS $$
DECLARE batch record;
BEGIN
 FOR batch IN SELECT id,variant_id,free FROM stock_codes WHERE expires_on<trace_today() AND free>0 ORDER BY variant_id,id FOR UPDATE LOOP
  UPDATE inventory SET on_hand=on_hand-batch.free,updated_at=now() WHERE variant_id=batch.variant_id;
  INSERT INTO inventory_movements(variant_id,delta,reason) VALUES(batch.variant_id,-batch.free,'expired:'||batch.id);
  UPDATE stock_codes SET free=0 WHERE id=batch.id;
 END LOOP;
END $$;

-- The old paid unit was already removed from on_hand. Write off the fresh replacement.
CREATE FUNCTION replace_expired_allocations(target uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE old record;
BEGIN
 FOR old IN SELECT a.*,i.variant_id FROM stock_allocations a JOIN order_items i ON i.id=a.item_id
 JOIN stock_codes c ON c.id=a.stock_id WHERE i.order_id=target AND c.expires_on<trace_today()
 ORDER BY i.variant_id,a.item_id,a.stock_id FOR UPDATE OF a LOOP
  DELETE FROM stock_allocations WHERE item_id=old.item_id AND stock_id=old.stock_id;
  PERFORM pick_stock_codes(old.item_id,old.variant_id,old.quantity);
  UPDATE inventory SET on_hand=on_hand-old.quantity,updated_at=now() WHERE variant_id=old.variant_id;
  INSERT INTO inventory_movements(variant_id,order_item_id,delta,reason)
   VALUES(old.variant_id,old.item_id,-old.quantity,'expired_replacement:'||old.stock_id);
 END LOOP;
END $$;

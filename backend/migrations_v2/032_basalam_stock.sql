-- Avoid booking historical sales against the current opening stock.
CREATE TABLE basalam_stock_start (
    singleton boolean PRIMARY KEY CHECK (singleton),
    starts_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO basalam_stock_start(singleton) VALUES (true);

CREATE TABLE basalam_stock_lines (
    parcel_id bigint NOT NULL REFERENCES basalam_parcels(basalam_parcel_id),
    item_id bigint NOT NULL,
    variant_id uuid REFERENCES product_variants(id),
    applied integer NOT NULL DEFAULT 0 CHECK (applied >= 0),
    issue text,
    PRIMARY KEY(parcel_id,item_id)
);

CREATE FUNCTION reconcile_basalam_stock() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    item jsonb;
    line basalam_stock_lines%ROWTYPE;
    matched uuid[];
    target_quantity integer;
    delta integer;
    problem text;
BEGIN
    IF NEW.remote_created_at IS NULL OR NEW.remote_created_at < (SELECT starts_at FROM basalam_stock_start)
       OR NEW.status_id IS NULL OR jsonb_typeof(NEW.payload->'items') IS DISTINCT FROM 'array' THEN
        RETURN NEW;
    END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(NEW.payload->'items') ORDER BY value->>'id' LOOP
        IF item->>'id' IS NULL THEN CONTINUE; END IF;
        INSERT INTO basalam_stock_lines(parcel_id,item_id)
            VALUES(NEW.basalam_parcel_id,(item->>'id')::bigint) ON CONFLICT DO NOTHING;
        SELECT * INTO STRICT line FROM basalam_stock_lines
            WHERE parcel_id=NEW.basalam_parcel_id AND item_id=(item->>'id')::bigint FOR UPDATE;
        problem := NULL;
        target_quantity := CASE
            WHEN NEW.status_id=3067 THEN 0
            WHEN NEW.status_id IN (3739,3237,3238,3195) THEN (item->>'quantity')::integer
            ELSE line.applied END;
        delta := line.applied-target_quantity;
        IF target_quantity IS NULL OR target_quantity<0 THEN
            problem := 'invalid_quantity';
        ELSIF delta<>0 THEN
            IF line.variant_id IS NULL THEN
                SELECT array_agg(variant_id) INTO matched FROM basalam_catalog_links
                  WHERE basalam_product_id=(item#>>'{product,id}')::bigint
                    AND basalam_variation_id IS NOT DISTINCT FROM (item#>>'{variation,id}')::bigint;
                IF cardinality(matched)=1 THEN line.variant_id := matched[1]; END IF;
            END IF;
            IF line.variant_id IS NULL THEN
                problem := 'missing_variant_mapping';
            ELSE
                UPDATE inventory SET on_hand=on_hand+delta,updated_at=now()
                    WHERE variant_id=line.variant_id AND on_hand+delta>=reserved;
                IF FOUND THEN
                    INSERT INTO inventory_movements(variant_id,delta,reason)
                        VALUES(line.variant_id,delta,'basalam:'||line.parcel_id||':'||line.item_id);
                    line.applied := target_quantity;
                ELSE
                    problem := 'insufficient_stock';
                END IF;
            END IF;
        END IF;
        UPDATE basalam_stock_lines SET variant_id=line.variant_id,applied=line.applied,issue=problem
            WHERE parcel_id=line.parcel_id AND item_id=line.item_id;
    END LOOP;
    RETURN NEW;
END $$;
CREATE TRIGGER basalam_parcel_stock AFTER INSERT OR UPDATE ON basalam_parcels
    FOR EACH ROW EXECUTE FUNCTION reconcile_basalam_stock();

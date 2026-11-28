CREATE FUNCTION record_admin_entity_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    previous jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
    current_row jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) ELSE '{}'::jsonb END;
    entity text := TG_ARGV[0];
    parent_id text := COALESCE(current_row->>TG_ARGV[1], previous->>TG_ARGV[1]);
    variant text;
    field text;
    changes jsonb := '{}'::jsonb;
    actor uuid := NULLIF(current_setting('commerce.admin_actor', true), '')::uuid;
BEGIN
    IF TG_ARGV[1] = 'variant_id' THEN
        variant := parent_id;
        SELECT product_id::text INTO parent_id FROM product_variants WHERE id = variant::uuid;
    ELSIF TG_TABLE_NAME = 'product_variants' THEN
        variant := COALESCE(current_row->>'id', previous->>'id');
    END IF;
    IF parent_id IS NULL THEN RETURN NULL; END IF;
    FOREACH field IN ARRAY TG_ARGV[2:] LOOP
        IF NULLIF(previous->field, 'null'::jsonb) IS DISTINCT FROM NULLIF(current_row->field, 'null'::jsonb) THEN
            changes := changes || jsonb_build_object(field, jsonb_build_object('before',previous->field,'after',current_row->field));
        END IF;
    END LOOP;
    IF changes <> '{}'::jsonb THEN
        INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,metadata)
        VALUES(actor,'history.'||TG_TABLE_NAME,entity,parent_id,jsonb_build_object('changes',changes,'variant_id',variant));
    END IF;
    RETURN NULL;
END $$;

CREATE TRIGGER admin_history_products AFTER UPDATE ON products FOR EACH ROW
EXECUTE FUNCTION record_admin_entity_change('product','id','name','slug','model','state','short_description','description');
CREATE TRIGGER admin_history_variants AFTER INSERT OR UPDATE ON product_variants FOR EACH ROW
EXECUTE FUNCTION record_admin_entity_change('product','product_id','sku','title','is_active');
CREATE TRIGGER admin_history_prices AFTER INSERT OR UPDATE ON variant_prices FOR EACH ROW
EXECUTE FUNCTION record_admin_entity_change('product','variant_id','price_rial','compare_at_rial');
CREATE TRIGGER admin_history_inventory AFTER INSERT OR UPDATE ON inventory FOR EACH ROW
EXECUTE FUNCTION record_admin_entity_change('product','variant_id','on_hand');
CREATE TRIGGER admin_history_media AFTER INSERT OR UPDATE OR DELETE ON product_media FOR EACH ROW
EXECUTE FUNCTION record_admin_entity_change('product','product_id','url','alt','is_primary','position');
CREATE TRIGGER admin_history_shipments AFTER INSERT OR UPDATE ON shipments FOR EACH ROW
EXECUTE FUNCTION record_admin_entity_change('order','order_id','status','carrier');

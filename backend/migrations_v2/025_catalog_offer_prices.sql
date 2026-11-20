CREATE OR REPLACE FUNCTION refresh_catalog_listing(target_product_id uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM catalog_listing WHERE product_id=target_product_id;
  INSERT INTO catalog_listing(product_id,primary_category_id,brand_id,product_name,product_slug,published_at,min_price_rial,max_price_rial,available_units,has_discount,is_available,search_normalized)
  SELECT p.id,p.primary_category_id,p.brand_id,p.name,p.slug,p.published_at,
         coalesce(min(vp.price_rial) FILTER (WHERE v.is_active AND vp.price_rial>0 AND i.on_hand>i.reserved),
                  min(vp.price_rial) FILTER (WHERE v.is_active AND vp.price_rial>0)),
         max(vp.price_rial) FILTER (WHERE v.is_active AND vp.price_rial>0),
         coalesce(sum(greatest(i.on_hand-i.reserved,0)) FILTER (WHERE v.is_active),0),
         coalesce(bool_or(v.is_active AND vp.compare_at_rial>vp.price_rial),false),
         coalesce(bool_or(v.is_active AND i.on_hand>i.reserved AND vp.price_rial>0),false),
         lower(replace(coalesce(p.name,'')||' '||coalesce(p.model,''),U&'\200C',' '))
  FROM products p
  LEFT JOIN product_variants v ON v.product_id=p.id
  LEFT JOIN variant_prices vp ON vp.variant_id=v.id
  LEFT JOIN inventory i ON i.variant_id=v.id
  WHERE p.id=target_product_id AND p.state='active'
  GROUP BY p.id;
END $$;

-- Recalculate offer fields for existing listings with the same rules.
WITH calculated AS (
 SELECT p.id,
   coalesce(min(vp.price_rial) FILTER (WHERE i.on_hand>i.reserved),min(vp.price_rial)) AS low,
   max(vp.price_rial) AS high,coalesce(bool_or(i.on_hand>i.reserved AND vp.price_rial>0),false) AS available
 FROM products p LEFT JOIN product_variants v ON v.product_id=p.id AND v.is_active
 LEFT JOIN variant_prices vp ON vp.variant_id=v.id AND vp.price_rial>0
 LEFT JOIN inventory i ON i.variant_id=v.id WHERE p.state='active' GROUP BY p.id
)
UPDATE catalog_listing l SET min_price_rial=c.low,max_price_rial=c.high,is_available=c.available
FROM calculated c WHERE l.product_id=c.id AND
 (l.min_price_rial,l.max_price_rial,l.is_available) IS DISTINCT FROM (c.low,c.high,c.available);

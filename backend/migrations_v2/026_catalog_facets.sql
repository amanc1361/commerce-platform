CREATE VIEW storefront_attribute_values AS
SELECT v.product_id,NULL::uuid AS variant_id,a.code,a.name,a.unit,
       coalesce(o.label,v.text_value,trim_scale(v.numeric_value)::text,
                CASE v.bool_value WHEN true THEN 'بله' WHEN false THEN 'خیر' END) AS value
FROM product_attribute_values v JOIN attributes a ON a.id=v.attribute_id
LEFT JOIN attribute_options o ON o.id=v.option_id
WHERE a.is_filterable
UNION ALL
SELECT pv.product_id,pv.id,a.code,a.name,a.unit,o.label
FROM variant_attribute_values v JOIN product_variants pv ON pv.id=v.variant_id AND pv.is_active
JOIN attributes a ON a.id=v.attribute_id AND a.is_filterable
JOIN attribute_options o ON o.id=v.option_id;

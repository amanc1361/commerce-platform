CREATE FUNCTION catalog_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT regexp_replace(lower(translate(value,
    'يك٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', 'یک01234567890123456789')),
    '[[:space:]‌ـًٌٍَُِّْ]+', '', 'g')
$$;
CREATE INDEX catalog_product_terms_idx ON products USING gin
  (catalog_key(name || ' ' || coalesce(model,'')) gin_trgm_ops) WHERE state='active';
CREATE INDEX catalog_variant_terms_idx ON product_variants USING gin
  (catalog_key(sku) gin_trgm_ops) WHERE is_active;
CREATE INDEX catalog_brand_terms_idx ON brands USING gin (catalog_key(name) gin_trgm_ops);

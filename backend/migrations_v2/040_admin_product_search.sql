BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS products_admin_name_search_idx
  ON products USING gin (lower(translate(name, 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS products_admin_model_search_idx
  ON products USING gin (lower(translate(model, 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS product_variants_admin_sku_search_idx
  ON product_variants USING gin (lower(translate(sku, 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS product_variants_admin_barcode_search_idx
  ON product_variants USING gin (lower(translate(barcode, 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS product_variants_admin_title_search_idx
  ON product_variants USING gin (lower(translate(title, 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS brands_admin_name_search_idx
  ON brands USING gin (lower(translate(name, 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')) gin_trgm_ops);

-- Enabling Zibal from the admin panel must not be blocked by an old disabled seed row.
UPDATE payment_providers SET is_active=true WHERE code='zibal';

COMMIT;

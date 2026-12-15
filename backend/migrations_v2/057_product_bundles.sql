ALTER TABLE promotions ADD COLUMN is_bundle boolean NOT NULL DEFAULT false;
ALTER TABLE promotions ADD CONSTRAINT bundle_discount_kind CHECK (NOT is_bundle OR kind IN ('percent','fixed'));
CREATE INDEX promotions_active_bundles_idx ON promotions(id) WHERE is_bundle AND is_active;
ALTER TABLE promotions ADD COLUMN bundle_product_count integer NOT NULL DEFAULT 0;
ALTER TABLE promotions ADD CONSTRAINT bundle_product_count_range CHECK (NOT is_bundle OR bundle_product_count BETWEEN 2 AND 20);
ALTER TABLE order_discounts ADD COLUMN name_snapshot text, ADD COLUMN kind_snapshot text, ADD COLUMN is_bundle_snapshot boolean NOT NULL DEFAULT false;

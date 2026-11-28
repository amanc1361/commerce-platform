ALTER TABLE product_media
  ADD COLUMN option_id uuid REFERENCES attribute_options(id) ON DELETE SET NULL;

ALTER TABLE product_media
  ADD CONSTRAINT product_media_single_binding CHECK (variant_id IS NULL OR option_id IS NULL);

CREATE INDEX product_media_option_idx ON product_media(option_id) WHERE option_id IS NOT NULL;

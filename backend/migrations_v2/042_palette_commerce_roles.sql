ALTER TABLE storefront_palette
    DROP CONSTRAINT storefront_palette_colors_check,
    ADD CONSTRAINT storefront_palette_colors_check CHECK (cardinality(colors) IN (7, 12, 17));

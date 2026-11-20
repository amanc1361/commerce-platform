CREATE TABLE external_catalog_keys (
    provider text NOT NULL CHECK (provider IN ('torob','basalam','almaz','accounting')),
    variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
    external_id text NOT NULL CHECK (length(external_id) BETWEEN 1 AND 200),
    PRIMARY KEY (provider,variant_id),
    UNIQUE (provider,external_id)
);

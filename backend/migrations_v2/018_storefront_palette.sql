CREATE TABLE storefront_palette (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    colors text[] NOT NULL CHECK (cardinality(colors) = 7)
);

CREATE TABLE hero_slide_categories (
  hero_slide_id uuid NOT NULL REFERENCES hero_slides(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  position int NOT NULL DEFAULT 0 CHECK(position >= 0),
  PRIMARY KEY(hero_slide_id,category_id)
);

CREATE INDEX hero_slide_categories_order_idx ON hero_slide_categories(hero_slide_id,position);

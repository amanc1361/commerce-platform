CREATE TABLE hero_slides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  eyebrow text,
  description text,
  desktop_image_url text NOT NULL,
  mobile_image_url text,
  image_alt text NOT NULL,
  cta_label text,
  cta_href text,
  is_active boolean NOT NULL DEFAULT false,
  position int NOT NULL DEFAULT 0 CHECK(position >= 0),
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(starts_at IS NULL OR ends_at IS NULL OR starts_at < ends_at),
  CHECK(cta_href IS NULL OR cta_href ~ '^/'),
  CHECK((cta_label IS NULL) = (cta_href IS NULL))
);

CREATE INDEX hero_slides_public_idx ON hero_slides(position,id) WHERE is_active;

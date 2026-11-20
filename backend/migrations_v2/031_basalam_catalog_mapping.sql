BEGIN;

CREATE TABLE basalam_attribute_mappings (
  attribute_id uuid NOT NULL REFERENCES attributes(id) ON DELETE CASCADE,
  option_id uuid NOT NULL,
  basalam_property text NOT NULL CHECK (length(basalam_property) BETWEEN 1 AND 100),
  basalam_value text NOT NULL CHECK (length(basalam_value) BETWEEN 1 AND 100),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (attribute_id,option_id),
  FOREIGN KEY (attribute_id,option_id) REFERENCES attribute_options(attribute_id,id) ON DELETE CASCADE
);

CREATE TABLE basalam_media_links (
  media_id uuid PRIMARY KEY REFERENCES product_media(id) ON DELETE CASCADE,
  basalam_file_id bigint NOT NULL CHECK (basalam_file_id > 0),
  source_url text NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;

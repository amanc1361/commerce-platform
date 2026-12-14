BEGIN;
CREATE TABLE product_creation_requests (
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_key text NOT NULL CHECK (length(request_key) BETWEEN 1 AND 128),
  request_hash bytea NOT NULL,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES product_variants(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id,request_key)
);
CREATE INDEX product_creation_requests_product ON product_creation_requests(product_id);
CREATE INDEX product_creation_requests_variant ON product_creation_requests(variant_id);
COMMIT;

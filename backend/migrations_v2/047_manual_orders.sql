BEGIN;
CREATE TABLE manual_orders (
  order_id uuid PRIMARY KEY REFERENCES orders(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  request_hash text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '30 minutes'
);
COMMIT;

BEGIN;
CREATE TABLE admin_saved_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  section text NOT NULL CHECK(section IN ('products','inventory','orders')),
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  filters jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,section,name)
);
COMMIT;

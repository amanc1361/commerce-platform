BEGIN;
CREATE TABLE IF NOT EXISTS storefront_theme_imports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), package jsonb NOT NULL, manifest jsonb NOT NULL,
 actor uuid NOT NULL REFERENCES users(id), state text NOT NULL DEFAULT 'uploaded',
 operation text NOT NULL DEFAULT '', scope text[] NOT NULL DEFAULT '{}',
 preview_url text NOT NULL DEFAULT '', message text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS theme_package_version ON storefront_theme_imports ((package->>'id'),(package->>'version'));
CREATE INDEX IF NOT EXISTS theme_import_queue ON storefront_theme_imports(updated_at,id) WHERE operation <> '';
CREATE TABLE IF NOT EXISTS storefront_theme_worker (singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), version text NOT NULL, heartbeat_at timestamptz NOT NULL);
COMMIT;

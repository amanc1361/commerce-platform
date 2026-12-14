BEGIN;
-- NULL means the candidate has not reported its installed themes yet.
ALTER TABLE storefront_theme_imports ADD COLUMN IF NOT EXISTS preview_versions jsonb;
COMMIT;

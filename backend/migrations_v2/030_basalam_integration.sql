BEGIN;

ALTER TABLE integration_settings DROP CONSTRAINT IF EXISTS integration_settings_kind_check;
ALTER TABLE integration_settings
  ADD CONSTRAINT integration_settings_kind_check
  CHECK (kind IN ('sms','payment','torob','basalam'));

CREATE TABLE basalam_oauth_states (
  state_hash text PRIMARY KEY CHECK (length(state_hash)=64),
  initiated_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX basalam_oauth_states_expiry_idx ON basalam_oauth_states(expires_at);

CREATE TABLE basalam_category_mappings (
  category_id uuid PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,
  basalam_category_id bigint NOT NULL CHECK (basalam_category_id > 0),
  preparation_days integer NOT NULL DEFAULT 2 CHECK (preparation_days BETWEEN 0 AND 90),
  package_weight_grams integer NOT NULL DEFAULT 500 CHECK (package_weight_grams > 0),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE basalam_catalog_links (
  variant_id uuid PRIMARY KEY REFERENCES product_variants(id) ON DELETE CASCADE,
  basalam_product_id bigint NOT NULL CHECK (basalam_product_id > 0),
  basalam_variation_id bigint CHECK (basalam_variation_id IS NULL OR basalam_variation_id > 0),
  sync_hash text,
  sync_status text NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending','synced','failed','disabled')),
  last_error text,
  last_synced_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (basalam_product_id,basalam_variation_id)
);

CREATE TABLE basalam_sync_jobs (
  product_id uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  queued_at timestamptz NOT NULL DEFAULT now(),
  available_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  locked_at timestamptz,
  last_error text
);
CREATE INDEX basalam_sync_jobs_pending_idx ON basalam_sync_jobs(available_at,queued_at);

INSERT INTO basalam_catalog_links(variant_id,basalam_product_id,basalam_variation_id,sync_status)
SELECT variant_id,
       split_part(external_id,':',1)::bigint,
       CASE WHEN position(':' IN external_id)>0 THEN split_part(external_id,':',2)::bigint END,
       'pending'
FROM external_catalog_keys
WHERE provider='basalam' AND external_id ~ '^[1-9][0-9]*(:[1-9][0-9]*)?$'
ON CONFLICT(variant_id) DO NOTHING;

CREATE TABLE basalam_parcels (
  basalam_parcel_id bigint PRIMARY KEY CHECK (basalam_parcel_id > 0),
  status_id bigint,
  status_title text,
  order_id bigint,
  total_items_price bigint,
  payload jsonb NOT NULL,
  remote_created_at timestamptz,
  remote_updated_at timestamptz,
  imported_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX basalam_parcels_status_idx ON basalam_parcels(status_id,remote_updated_at DESC);

CREATE TABLE basalam_webhook_inbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_key text NOT NULL UNIQUE,
  headers jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  available_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text
);
CREATE INDEX basalam_webhook_pending_idx ON basalam_webhook_inbox(available_at,id) WHERE processed_at IS NULL;

COMMIT;

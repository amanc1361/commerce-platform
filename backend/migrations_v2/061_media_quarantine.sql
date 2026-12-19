CREATE TABLE media_quarantine (
  key text PRIMARY KEY,
  url text NOT NULL DEFAULT '',
  quarantined_at timestamptz NOT NULL DEFAULT now(),
  restored_at timestamptz,
  purged_at timestamptz
);

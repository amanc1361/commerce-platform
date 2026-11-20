ALTER TABLE shipping_methods
    ADD COLUMN provinces text[] NOT NULL DEFAULT '{}';

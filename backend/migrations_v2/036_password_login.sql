ALTER TABLE users
    ADD COLUMN username text UNIQUE CHECK (username ~ '^[a-z0-9_.-]{3,64}$'),
    ALTER COLUMN phone DROP NOT NULL,
    ADD CONSTRAINT users_login_identity CHECK (phone IS NOT NULL OR (username IS NOT NULL AND password_hash IS NOT NULL));

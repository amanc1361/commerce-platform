BEGIN;

CREATE INDEX wishlists_user_created_idx ON wishlists(user_id,created_at DESC,product_id);

COMMIT;

CREATE TABLE purchase_download_sessions (
 id uuid PRIMARY KEY,
 order_item_id uuid NOT NULL,
 file_id uuid NOT NULL,
 expires_at timestamptz NOT NULL,
 busy_until timestamptz,
 completed_at timestamptz,
 FOREIGN KEY(order_item_id,file_id) REFERENCES order_item_downloads(order_item_id,file_id)
);
CREATE INDEX purchase_download_sessions_active_idx ON purchase_download_sessions(order_item_id,file_id,expires_at) WHERE completed_at IS NULL;

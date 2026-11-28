-- Version 33 previously identified both the wallet and palette migrations.
-- The original wallet migration ran atomically on installations that received it.
DO $wallet_migration$
BEGIN
IF to_regclass('public.wallet_settings') IS NOT NULL THEN
 RETURN;
END IF;
CREATE TABLE wallet_settings (singleton boolean PRIMARY KEY CHECK(singleton), enabled boolean NOT NULL DEFAULT false);
INSERT INTO wallet_settings(singleton) VALUES(true);
CREATE TABLE wallets (user_id uuid PRIMARY KEY REFERENCES users(id), balance bigint NOT NULL DEFAULT 0 CHECK(balance>=0));
CREATE TABLE wallet_entries (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid NOT NULL REFERENCES wallets(user_id),
 amount bigint NOT NULL CHECK(amount<>0), reason text NOT NULL, request_key text UNIQUE NOT NULL,
 order_id uuid REFERENCES orders(id), actor_id uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_history ON wallet_entries(user_id,id DESC);
ALTER TABLE orders ADD COLUMN wallet_rial bigint NOT NULL DEFAULT 0 CHECK(wallet_rial BETWEEN 0 AND total_rial);
ALTER TABLE refunds ADD COLUMN to_wallet boolean NOT NULL DEFAULT false;
INSERT INTO payment_providers(code,name) VALUES('wallet','کیف پول');
INSERT INTO permissions(code) VALUES('wallet.write');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r,permissions p WHERE r.code='administrator' AND p.code='wallet.write';
CREATE FUNCTION post_wallet_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE wallets SET balance=balance+NEW.amount WHERE user_id=NEW.user_id;
 RETURN NEW;
END $$;
CREATE TRIGGER wallet_post AFTER INSERT ON wallet_entries FOR EACH ROW EXECUTE FUNCTION post_wallet_entry();
CREATE FUNCTION release_wallet_on_cancel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO wallet_entries(user_id,amount,reason,order_id,request_key)
 VALUES(NEW.user_id,NEW.wallet_rial,'لغو سفارش',NEW.id,'cancel:'||NEW.id) ON CONFLICT(request_key) DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER wallet_cancel AFTER UPDATE OF status ON orders FOR EACH ROW
 WHEN (NEW.status='cancelled' AND OLD.status='pending_payment' AND NEW.wallet_rial>0) EXECUTE FUNCTION release_wallet_on_cancel();
CREATE TABLE reorder_requests(user_id uuid REFERENCES users(id), request_key text, order_id uuid REFERENCES orders(id), PRIMARY KEY(user_id,request_key));
END
$wallet_migration$;

ALTER TABLE payments ADD COLUMN credential_snapshot bytea;

-- Preserve the encrypted credentials already used by unresolved attempts.
UPDATE payments p SET credential_snapshot=s.secret_config
FROM payment_providers pp,integration_settings s
WHERE p.provider_id=pp.id AND pp.code='zibal' AND s.kind='payment'
 AND p.status IN ('initiated','pending') AND octet_length(s.secret_config)>0;

CREATE TABLE payment_reconciliations (
 payment_id uuid PRIMARY KEY REFERENCES payments(id),
 actor_id uuid NOT NULL REFERENCES users(id),
 outcome text NOT NULL CHECK(outcome IN ('not_charged','refunded_external')),
 bank_reference text NOT NULL CHECK(length(bank_reference) BETWEEN 8 AND 160),
 note text NOT NULL CHECK(length(note) BETWEEN 10 AND 2000),
 created_at timestamptz NOT NULL DEFAULT now()
);

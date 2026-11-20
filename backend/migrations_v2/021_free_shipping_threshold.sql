ALTER TABLE shipping_methods
    ADD COLUMN free_from_subtotal_rial bigint CHECK (free_from_subtotal_rial > 0);

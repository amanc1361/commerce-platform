ALTER TABLE shipping_methods ADD COLUMN pay_on_delivery boolean NOT NULL DEFAULT false;
ALTER TABLE shipping_methods ADD CONSTRAINT shipping_pay_on_delivery_cost CHECK (
  NOT pay_on_delivery OR (base_price_rial=0 AND free_from_subtotal_rial IS NULL)
);
-- Historical orders are not reinterpreted from their method's current settings.
ALTER TABLE orders ADD COLUMN shipping_pay_on_delivery boolean NOT NULL DEFAULT false;

-- Reconcile installations upgraded from the earlier theme-import overlay (051).
-- Old expiry workers left coupon usage attached to unpaid, expired orders.
DELETE FROM promotion_redemptions r
USING orders o
WHERE r.order_id=o.id AND o.status='cancelled'
  AND EXISTS (SELECT 1 FROM order_status_history h WHERE h.order_id=o.id
              AND h.to_status='cancelled' AND h.reason='reservation_expired');

# Phase 10: returns and refunds

Phase 10 activates the v2 `returns`, `return_items` and `refunds` tables. No
catalog or order data is seeded or imported.

## Customer workflow

- Only delivered or partially refunded orders can open a return request.
- The customer chooses individual order items and quantities and supplies a
  reason.
- Quantities from all non-rejected and non-cancelled requests are accumulated,
  so concurrent or repeated requests cannot exceed the purchased quantity.
- A customer can cancel a request only while it is still awaiting review.
- Account history exposes the request state, items and successful or failed
  refund results.

## Operational workflow

The permission-protected admin queue follows explicit transitions:

`requested -> approved|rejected|cancelled -> received -> completed`

When an approved return is physically received, the operator can choose to
restock it. Restocking updates inventory and writes a positive
`inventory_movements` row in the same serializable transaction.

Refund results are operational records; Phase 10 does not pretend to call a
gateway that has no refund API. A successful result requires a provider
reference and is capped by both the returned item value and the remaining paid
order amount. Payment and order states become partially or fully refunded only
after that successful record commits. Idempotency keys prevent duplicate
refund records.

## Verification

The PostgreSQL integration test exercises request creation, over-quantity
rejection, approval, physical receipt, inventory restoration, partial refund,
completion and a second request for the remaining quantity. Migration 010 is
also verified from a disposable empty database.

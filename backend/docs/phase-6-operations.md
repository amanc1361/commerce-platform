# Phase 6: administrative operations

The administration workspace now operates directly on the v2 order, payment, shipment, and inventory structures. Payment records remain provider-owned and read-only in the admin UI; operators cannot mark an unpaid order as paid.

## Order operations

- Filtered and paginated order search by number, customer, order status, and payment status.
- A complete order file with immutable items and address snapshot, payment attempts and events, shipment records, refunds, and status history.
- Guarded state transitions: an operator may cancel a pending unpaid order or start processing a paid order. Shipping and delivery states are advanced only by shipment operations.
- Cancelling a pending order releases active inventory reservations and cancels active payment attempts atomically.

## Shipment operations

- Create or update the latest shipment with carrier, tracking code, and status.
- Shipment items are snapshotted from the order when the shipment is created.
- Ready, shipped, and delivered states advance the order and append actor-aware history entries.
- Shipping an unpaid order or delivering an unshipped order is rejected.

## Inventory operations

- Search and paginate all variants or only low-stock variants.
- Adjust stock with a positive or negative delta and a required reason.
- An adjustment cannot make on-hand stock negative or lower than reserved stock.
- Every adjustment is written to `inventory_movements`; recent movements are visible to operators.

## Access and audit

Read routes use `orders.read` or `catalog.read`; mutations use `orders.write` or `catalog.write`. Existing admin mutation middleware records the HTTP mutation, while domain history tables retain order and inventory details.

## Verification

A disposable PostgreSQL integration test applies every `migrations_v2` migration and verifies order detail, shipment progression, invalid transitions, inventory adjustments, and movement constraints.

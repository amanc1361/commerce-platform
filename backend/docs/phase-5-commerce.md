# Phase 5: checkout, payment, and orders

The commerce flow uses only the v2 schema. Checkout is authenticated, monetary values are IRR, and inventory is reserved before the customer is sent to the payment provider.

## Customer flow

- Active carts are stored in `carts` and `cart_items`.
- Checkout snapshots the selected address, price, SKU, and product title into the order.
- An idempotency key makes repeated checkout and payment-start requests safe.
- Creating an order reserves inventory for 30 minutes and records the first status-history entry.
- Mock and Zibal providers return to the frontend payment-result route; JSON responses remain available for API clients.
- Pending orders can start a new payment attempt while their reservation is valid.
- Successful verification atomically commits reservations, deducts stock, records inventory movement, and marks the order paid.
- A background worker expires abandoned reservations and cancels their pending payments and orders.

## Customer API

The OpenAPI document covers profile addresses, shipping methods, cart lines, order creation and detail, payment retry, and callbacks. Order detail includes immutable line items and the delivery-address snapshot.

## Verification gate

- Go unit suite passes.
- A disposable PostgreSQL integration test applies every `migrations_v2` migration and verifies cart, reservation, payment, order detail, and inventory commit.
- Frontend typecheck, unit tests, and production build pass.
- Playwright verifies the public and payment-result pages on desktop and Pixel 7 without horizontal overflow.

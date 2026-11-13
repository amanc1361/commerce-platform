# Phase 8: analytics and operational observability

Phase 8 uses only the v2 schema and locally generated storefront activity. It
does not seed or import catalog, customer, order, or analytics data.

## Data flow

- Every successful public product-detail read increments the product's daily
  view counter using Tehran's calendar date.
- The first transition of an order into `paid`, `processing`, `shipped`, or
  `delivered` records product units and gross line revenue once.
- Sales remain attached to the order creation day. The dashboard's revenue
  summary uses current recognized order states, while product rankings use
  `product_daily_stats`.
- Migration `008_analytics_observability.sql` adds the trigger, a global audit
  timestamp index, and the `analytics.read` permission. Previous migrations
  remain unchanged.

## Admin contract

`GET /api/v1/admin/analytics?days=30` accepts a bounded range of 7–90 days and
requires `analytics.read`. Administrator, catalog manager, and order manager
roles receive this permission.

The response contains:

- period summary: recognized orders, sold units, revenue, average order value;
- a zero-filled daily time series;
- current order-state totals;
- top products by revenue, units, then views;
- operational health: pending/failed outbox events, oldest pending age,
  initiated payments older than 15 minutes, and audit activity in 24 hours.

All monetary values are integer IRR. Empty stores return stable empty arrays
and zero values, so no sample records are required for the admin UI.

## Verification

Apply migrations to a fresh disposable PostgreSQL database, then run:

```powershell
$env:TEST_DATABASE_URL = "postgres://postgres:test@localhost:5432/test?sslmode=disable"
go test ./internal/analytics ./internal/commerce ./internal/operations
```

The analytics integration test creates synthetic, isolated records and proves
the product-view write, paid-order trigger, daily totals, and snapshot query.

# Phase 9: promotions and discount campaigns

Phase 9 activates the promotion tables already present in the v2 schema. It
does not seed catalog or campaign data and does not import anything from an
external website.

## Customer checkout

- `POST /api/v1/promotions/quote` previews a code against the authenticated
  customer's current cart and selected shipping method.
- Percent, fixed-value and free-shipping promotions are supported.
- A campaign can target the whole cart, selected products, selected
  categories, or both target types.
- Start/end time, minimum subtotal, optional maximum discount, global usage
  limit and per-user usage limit are enforced.
- The quote is informational. Order creation re-evaluates the campaign inside
  the same serializable transaction that reserves inventory and creates the
  order. The promotion row is locked before usage counts are checked.
- A redemption is reserved with the pending order. Cancelling that pending
  order removes the reservation so a failed checkout does not consume usage.

## Administration

`promotions.read` and `promotions.write` protect the list and mutation
endpoints. Administrators can create and edit campaigns, choose product and
category targets, configure limits and deactivate campaigns. Existing
campaigns are not deleted, preserving order and redemption history.

The admin frontend exposes these controls in the existing responsive panel.
The checkout keeps the approved visual language and only adds an optional
discount step plus an explicit discount row in the order summary.

## Verification

The phase is covered by service validation tests and a PostgreSQL integration
test that creates a targeted campaign, quotes it, places an order, and verifies
both `order_discounts` and `promotion_redemptions`. All migrations are also run
twice against a disposable empty PostgreSQL database to verify a clean and
repeatable install.

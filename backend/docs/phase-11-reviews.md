# Phase 11 — verified product reviews

This phase connects the existing `reviews` and `product_rating_summary`
tables to the backend, storefront, customer account and admin panel. It does
not seed or import any review or product data.

## Rules

- A signed-in customer can review a product only when an order containing one
  of its variants has reached `delivered`, `partially_refunded` or `refunded`.
- The server selects the eligible order item; clients cannot claim a purchase.
- One review is stored per customer and product. Editing resets it to
  `pending` and clears the previous admin reply.
- Public endpoints return only `approved` reviews and never expose a phone,
  family name or user identifier.
- Rating summaries are updated by the projection trigger introduced in
  migration 002.

## Endpoints

- `GET /api/v1/products/{slug}/reviews`
- `GET /api/v1/reviews`
- `PUT /api/v1/products/{id}/review`
- `GET /api/v1/admin/reviews`
- `PATCH /api/v1/admin/reviews/{id}`

Migration 011 adds moderation indexes and the `reviews.read` and
`reviews.write` permissions. Administrators and catalog managers can
moderate; order managers receive read-only access.

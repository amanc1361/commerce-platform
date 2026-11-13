# Phase 4: storefront contract

The public storefront is backed only by the v2 catalogue API and local managed media. It does not contain fallback products or data copied from another store.

## Public routes

- `GET /api/v1/products` returns active products with stable pagination metadata.
- `GET /api/v1/products/{slug}` returns the complete product detail DTO.
- `GET /api/v1/categories` returns the active category hierarchy and product counts.
- `GET /api/v1/categories/{slug}/brands` returns brands available inside a category tree.

All monetary values use IRR. Canonical product sorting values are `newest`, `price_asc`, `price_desc`, and `name`. The previous hyphenated price aliases remain accepted for old links.

## Storefront states

The home, shop, category directory, category detail, and product detail pages consume these DTOs directly. A fresh database is a supported state: the UI renders an intentional empty catalogue, keeps navigation usable, and never substitutes sample products. Missing product or category images use neutral UI placeholders; they do not hide valid records.

## Verification gate

- backend unit suite passes in the Go 1.27 container;
- frontend unit tests, typecheck, and production build pass;
- Playwright validates the public shell on desktop and mobile, including RTL, API envelope stability, zero horizontal overflow, and IRR-only footer copy.

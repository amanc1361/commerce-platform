# Phase 12 — managed storefront content

Phase 12 makes the content tables in `001_schema.sql` operational without
seeding or importing any legacy website data.

## Delivered

- published content pages with safe plain-text/heading rendering
- per-page title, description, canonical, robots, Open Graph image and JSON-LD
- ordered homepage collections backed by active catalog products
- local-path 301/308 redirects with open-redirect validation
- permission-protected admin APIs using `content.read` and `content.write`
- responsive admin forms for pages, collections and redirects

The established hard-coded service pages remain as storefront fallbacks until
an administrator publishes a page with the same slug. Empty collections do not
replace the existing featured-products presentation.

No content, product, media, or metadata from the former website is imported by
this phase.

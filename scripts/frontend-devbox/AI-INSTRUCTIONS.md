# Frontend integration contract

Use README.fa.md, api/openapi.json and api/coverage.json. The backend/admin are supplied as images; backend source is unnecessary.

- This package starts empty. No sample products, customers, orders, images, content, captured responses or fallback demo datasets are supplied. Do not invent business data when an API returns an empty list. Render usable empty states and create the project's own records through admin/API.
- API: http://localhost:18880/api/v1. Explorer: http://localhost:18880/. Admin: http://localhost:18881/admin-login. Read local credentials.txt; never publish admin credentials in storefront code.
- Read relevant operations from the contract files. x-contract-origin distinguishes curated documentation from type inference. Conditional rules and dynamic JSON require checking runtime responses; do not assume inferred types specify all business validation.
- Build the frontend separately. Preserve the requested design and implement accessible responsive loading/empty/error/success states. No endpoint or field guessing.
- Proxy /api/v1 and /media to the API gateway and preserve Cookie and Set-Cookie. Customer requests use credentials: include and X-Commerce-Client: storefront. Docker service names are not browser URLs.
- Local console OTP returns development_code for a developer-supplied phone number; no fixed phone, OTP or demo customer exists. Production cannot depend on development_code.
- Payment is disabled by default. A real/configured test provider must be arranged by the owner for payment testing; do not fabricate a successful payment state.
- Use real product/variant/address IDs and shipping codes from this environment. Monetary values are rial. Backend totals and eligibility are authoritative.
- Preserve guest cart cookies and verify merge on login. Refresh via /auth/refresh; a rejected refresh returns to sign-in. Handle 401/403/422/409/429 and avoid endless retries.
- New orders/payment attempts require Idempotency-Key; retry the same action with the same key. Verify order state after returning from an actual configured provider.
- API errors use {"error":{"code":"...","message":"..."}}.
- Product gallery edits are staged. Selecting/removing/editing/reordering an image must make no mutation request until the top Save action. Discard must revert drafts. Gallery updates use PUT /admin/products/{id}/media with the base snapshot and intended items, preventing stale overwrites.
- Verify only against the developer's disposable environment and report precisely which flows were checked. Do not insert test records into a deliverable or production database.

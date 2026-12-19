# Frontend integration contract

For an existing HTML/CSS/JavaScript design, continue the existing Commerce kit using CONTINUE-PROJECT-PROMPT.fa.md, HTML-TO-COMMERCE.fa.md and a completed PROJECT-BRIEF.fa.md in the frontend. This devbox is the existing backend/admin, not a second frontend. Work sequentially; do not spawn parallel agents or regenerate a working frontend. Honor the brief's local test and deployment permissions. Updating these documents does not update the images or SDK.


Use README.fa.md, api/openapi.json and api/coverage.json. The backend/admin are supplied as images; backend source is unnecessary.

- This package starts empty. No sample products, customers, orders, images, content, captured responses or fallback demo datasets are supplied. Do not invent business data when an API returns an empty list. Render usable empty states and create the project's own records through admin/API.
- API: http://localhost:18880/api/v1. Explorer: http://localhost:18880/. Admin: http://localhost:18881/admin-login. The owner may read local credentials.txt privately. Use it only for explicitly authorized local administration; never print passwords/tokens or copy them into the frontend, prompts, reports or delivery.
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

- API connectivity is different from admin content integration. Register the real theme/pages through documented local administrative operations, preserve existing content and revision, and use COMMERCE_DESIGN_MODE=0 for published-content acceptance. A local pages.json preview is not evidence that admin edits render.
- Preserve HTML appearance and JavaScript behavior while adapting to the existing Next.js/SDK. Static HTML conversion is not automatic migration of jQuery, cart, checkout or arbitrary plugins. Keep real customer session/cart/payment integrations.
- ADMIN_ORIGIN is the admin origin (default http://localhost:18881), not the API origin at 18880. On the host use localhost for the server-side API; in deployed containers use the Docker service name. Browser requests remain same-origin.
- Do not silently upgrade dependencies or treat older devbox images as current core source. Check actual API/SDK capabilities before using newly documented features.
- Production is a later stage using the accepted frontend repository and reviewed core/frontend refs. Local database/media and secrets do not move with Git; do not copy disposable test records into production.

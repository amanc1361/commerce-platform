# Independent Commerce theme

Read START-HERE.fa.md before changing this project. Design lives in this repository; the admin panel edits declared content only.

- Node.js 24+, Next.js App Router. Read the installed Next.js guides in node_modules/next/dist/docs for APIs you change.
- Use the vendored @commerce SDK. Public SSR data: commerce from lib/data.ts. Browser interactions use the existing SDK and same-origin /api/v1 proxy.
- Keep customer auth separate from admin auth. Never require admin credentials for design or bundle INTERNAL_API_URL/secrets into browser code.
- Retain server rendering, metadata, sitemap, robots and product structured data. Prices are IRR; checkout is authoritative on the backend.
- Keep theme/index.tsx registry, manifest, pages, content-pages, mappings and capabilities synchronized. Never discard merchant content in a theme update.
- Do not replace stock, variants, cart, auth, orders or payments with mock business logic.
- Commands: commerce:setup (install/environment), commerce:init (identity/version), commerce:check (local contract), commerce:connect (public read-only runtime check), commerce:deliver (checks/build/source ZIP).
- The optional commerce:deliver -- --image registry.example.com/org/shop:VERSION builds and pushes an image. Publishing and production activation require explicit user authorization.
- Source ZIP is not an installable theme package. Deployment uses the managed importer and worker >=0.3.0.
- Report checks separately from real backend/browser/payment verification. Build success does not prove checkout.

For click-to-edit in preview, mark each editable element inside its section with data-commerce-field matching the exact manifest field key. Render that field from section.settings. Mark the image itself, including inside links. Keep product and store bindings dynamic. Test both a draft save and a second preview. An annotation alone cannot edit a hardcoded value.

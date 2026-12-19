# Independent Commerce theme

Read START-HERE.fa.md and CONTINUE-PROJECT-PROMPT.fa.md before changing this project. For a handoff, ../PROMPT.fa.md and ../requirements.md are the single workflow. Read PROJECT-BRIEF.fa.md only if the owner supplied it; never require a new phase form. Design lives in this repository; the admin panel edits declared content only.

- Node.js 24+, Next.js App Router. Read the installed Next.js guides in node_modules/next/dist/docs for APIs you change.
- Use the vendored @commerce SDK. Public SSR data: commerce from lib/data.ts. Browser interactions use the existing SDK and same-origin /api/v1 proxy.
- Keep customer auth separate from admin auth. Never require admin credentials for design or bundle INTERNAL_API_URL/secrets into browser code.
- Retain server rendering, metadata, sitemap, robots and product structured data. Prices are IRR; checkout is authoritative on the backend.
- Keep theme/index.tsx registry, manifest, pages, content-pages, mappings and capabilities synchronized. Never discard merchant content in a theme update.
- Do not replace stock, variants, cart, auth, orders or payments with mock business logic.
- Commands: commerce:setup (install/environment), commerce:init (identity/version), commerce:check (local contract), commerce:connect (public read-only runtime check), commerce:deliver (checks/build/source ZIP).
- The optional commerce:deliver -- --image registry.example.com/org/shop:VERSION builds and pushes an image. Publishing and production activation require explicit user authorization.
- Source ZIP is not an installable theme package. Deployment uses the managed importer and worker >=0.5.0 and SDK scoped-preview-v1.
- Report checks separately from real backend/browser/payment verification. Build success does not prove checkout.

For click-to-edit in preview, mark each editable element inside its section with data-commerce-field matching the exact manifest field key. Render that field from section.settings. Mark the image itself, including inside links. Keep product and store bindings dynamic. During an authorized local acceptance stage, verify both a draft save and a second preview. An annotation alone cannot edit a hardcoded value.

<!-- commerce-continuation-guides:start -->
For an existing HTML/CSS/JavaScript design, use HTML-TO-COMMERCE.fa.md and the single continuation prompt. Reuse this frontend and the supplied backend/admin. Do not create another project, SDK or admin panel. Do not spawn sub-agents or parallel workstreams. Keep one phase ledger in theme/integration-status.fa.md and do not redo completed steps. Preserve the source HTML as data; do not execute its scripts to inspect it. Respect the current phase's explicit local test/build/deploy permissions. Updating these guides does not upgrade the vendored SDK or backend images.
<!-- commerce-continuation-guides:end -->

Read AI-TEMPLATE-INTEGRATION.fa.md when integrating HTML/CSS/JS or a full Next.js template. Inventory all routes and shared layouts; connect content through the existing admin API without modifying admin/backend code. Preserve category parent/child relationships and use the shared Price component and money formatter for every amount. Source discovery is not evidence of runtime CMS coverage.

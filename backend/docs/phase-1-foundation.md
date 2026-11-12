# Phase 1 — backend foundation

Phase 1 establishes the platform boundaries required before catalog management
and JSON/CSV imports are expanded.

## Delivered

- Admin authorization is resolved from `permissions` and `role_permissions` in
  PostgreSQL. JWT role labels are no longer an authorization decision.
- Disabled and deleted users are rejected on every authenticated request.
- OTP challenges, attempts and SMS delivery state are persisted in
  `otp_challenges` and `sms_messages`; Redis is used only for cooldowns.
- Successful admin mutations produce operational records in `audit_logs`.
- Local media ingestion validates detected MIME and size, generates the final
  name server-side, records SHA-256 and prevents path traversal.
- The durable outbox worker uses row locking, stale-lock recovery and bounded
  retry backoff. Product changes enqueue catalog projection jobs.
- OpenAPI 3.1 documents the public foundation and permission requirements.

## Database changes

- `004_platform_foundation.sql`: outbox scheduling/locking/error columns and an
  entity lookup index for audit logs.
- `005_catalog_outbox.sql`: product-change event trigger.
- `006_catalog_projection_outbox.sql`: replaces synchronous projection triggers
  with durable events for products, variants, prices and inventory.

Existing migrations `001`–`003` remain immutable.

## Verification gate

```powershell
go test ./...
go vet ./...
docker compose build backend migrate
docker compose run --rm migrate
```

The migration chain must also be applied to a new empty PostgreSQL database.
No catalog, product or third-party website data is included in this phase.

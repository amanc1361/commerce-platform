# Phase 7: release gate

The v2 backend is the only supported backend. `migrations_v2` is the only
database schema source, and catalog imports accept locally supplied JSON/CSV
files only.

## Runtime safety

- `APP_ENV=production` enables fail-fast production validation.
- Production requires distinct, non-placeholder JWT secrets, HTTPS public
  URLs, Kavenegar SMS, and Zibal payment configuration.
- `/healthz` is the process liveness endpoint.
- `/readyz` checks both PostgreSQL and Redis and is used by the container
  health check.
- The server has read, write, header, idle, and graceful-shutdown timeouts.
- CORS is restricted to `APP_ORIGIN`, including all methods used by the admin
  API (`PUT` included).

Use `.env.production.example` only as a template. Replace every example value
through the deployment secret manager; never commit the resulting file.

## Verified release gate

Run these checks before a release:

```powershell
docker run --rm -v "${PWD}:/src" -w /src golang:1.27.4-alpine `
  sh -c "go vet ./... && go test ./... && go run golang.org/x/vuln/cmd/govulncheck@latest ./..."
docker build .
```

The database gate must also apply every migration to an empty disposable
database, rerun the migrator to prove idempotency, and run the commerce and
operations integration tests with `TEST_DATABASE_URL` pointing only at that
disposable database.

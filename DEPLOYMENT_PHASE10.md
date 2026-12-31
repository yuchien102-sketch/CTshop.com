# DELTA SUPPLY — Phase 10 Deployment & Operations

## Release status

Phase 10 is a deployment-preparation release, not authorization to accept real payments. The repository now includes an initial Prisma baseline migration, the Phase 9.2 incremental migration, and a structural schema-to-migration check. Neither migration has been executed against a live PostgreSQL server in this environment. There is no verified live payment provider, supplier production adapter, or end-to-end production certification. Do not run this as a live-money store until those gates are closed.

## Local validation

```bash
npm install
npm run check:env
npm run check:release
npm run check:syntax
npm run check:transactions
npm run check:migration
npm run typecheck
npx prisma validate
npm run build
```

`check:release` is a structural preflight. It does not replace TypeScript typechecking, Prisma validation, integration tests, security review, or an actual deployment rehearsal.

## Production environment

Create `.env.production` outside version control. Never commit it. Required values:

- `NODE_ENV=production`
- `APP_MODE=simulation` until a payment provider is independently integrated and verified
- `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`
- `DATABASE_URL=postgresql://USER:PASSWORD@postgres:5432/DB?schema=public`
- `JWT_SECRET`: unique random secret, at least 32 characters; use `openssl rand -base64 48`
- `CORS_ORIGIN=https://your-store.example`
- `NEXT_PUBLIC_API_URL=https://api.your-store.example/api`
- `TRUST_PROXY=true` only if a trusted reverse proxy overwrites `X-Forwarded-For`; otherwise leave false

The frontend API URL is public browser configuration. It must be the externally reachable HTTPS API origin, not the internal Docker service hostname.

## Deployment preparation

1. Provision a server, domain, TLS reverse proxy, firewall, and persistent storage.
2. Configure `.env.production` with strong unique credentials.
3. Back up any existing database before schema changes.
4. For a brand-new empty PostgreSQL database, run `npx prisma migrate deploy`; this applies `20261214130000_init` followed by the idempotent `20261214140000_phase9_transaction_indexes`. The baseline has passed a source-level coverage check, but both migrations still must be exercised on a real PostgreSQL server before live launch. For a database previously created with `prisma db push` or older code, DO NOT run the baseline blindly: take a backup, compare the existing schema, then use `npx prisma migrate resolve --applied 20261214130000_init` only after confirming every baseline object already exists and matches. Resolve any drift before continuing. After marking the baseline applied, `migrate deploy` applies the Phase 9.2 incremental migration; it uses `IF NOT EXISTS` so existing Phase 9.2 indexes and `lockedAt` are not duplicated.
5. Build and start the stack:

```bash
docker compose --env-file .env.production -f compose.production.yml build
docker compose --env-file .env.production -f compose.production.yml up -d
```

6. Apply migrations from the API container after selecting the correct fresh-database or existing-database procedure above:

```bash
docker compose --env-file .env.production -f compose.production.yml exec api npx prisma migrate deploy
docker compose --env-file .env.production -f compose.production.yml exec api npx prisma generate
```

7. Verify `https://api.your-store.example/api/health/live` and `/api/health/ready`, then test registration, login, product browse, order creation, payment review simulation, refund simulation, Discord delivery, and backup restore using non-production accounts.

## Backup and restore

Back up:

```bash
set -a; . ./.env.production; set +a
./scripts/db-backup.sh
```

Restore is destructive and requires an explicit confirmation:

```bash
set -a; . ./.env.production; set +a
CONFIRM_RESTORE=YES ./scripts/db-restore.sh ./backups/your-backup.dump
```

Restore only into a maintenance window or isolated recovery database first. Validate row counts and financial ledgers before directing traffic to a restored database.

## Operational notes

- API health endpoints: `/api/health` (service metadata), `/api/health/live` (process liveness), `/api/health/ready` (database readiness).
- API rate limiting remains process-local memory. It is not safe as the only limiter in a multi-replica deployment. Put a shared Redis-backed rate limiter at the trusted edge before scaling API replicas.
- Redis is provisioned in the compose file but the current application does not yet use it as a universal job queue or distributed rate-limit store.
- Use a TLS reverse proxy; do not expose PostgreSQL or Redis to the public internet.
- Rotate JWT and Discord secrets after any suspected exposure. JWT rotation invalidates existing sessions.
- The seed script inserts demo products. Do not run it against a live catalogue without reviewing its upsert behavior.
- Payments, top-ups, refunds, supplier purchasing, and delivery are still simulation/manual workflows unless separately integrated and verified. Keep `APP_MODE=simulation`.
- Do not place game account passwords, customer credentials, supplier API keys, or payment secrets in product descriptions, delivery payloads, audit logs, or Discord messages.

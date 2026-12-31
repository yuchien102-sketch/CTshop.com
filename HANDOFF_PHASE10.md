# DELTA SUPPLY — Phase 10 handoff

Release: 10.0.0
Base: Phase 9.2 ZIP, continued in-place.

## Phase 10 work

- Added `/api/health/live` for process liveness and `/api/health/ready` for PostgreSQL readiness.
- Enabled Nest shutdown hooks for graceful container termination.
- Added `TRUST_PROXY`-gated client-IP extraction for rate-limit keys; the proxy must overwrite forwarded headers.
- Bounded the in-memory rate-limit map to reduce unbounded key growth.
- Added a bcrypt UTF-8 byte-length guard (72-byte maximum) during registration; existing login verification remains backward-compatible to prevent silent bcrypt truncation ambiguity.
- Added environment validation and release structural preflight scripts.
- Added PostgreSQL custom-format backup and guarded restore scripts.
- Added production-oriented API and Web Dockerfiles, production Compose file, and Docker ignore rules.
- Changed Next config to CommonJS JS for runtime compatibility without requiring TypeScript in the production image.
- Added deployment and operations guide.

## Validation performed in this delivery

- `node --check` for JavaScript scripts and Next config.
- TypeScript syntax transpilation using the globally installed TypeScript compiler (where available).
- Transaction safety structural checks.
- Release structural preflight.
- ZIP integrity and SHA-256.

## Not verified / still blocked

- Full `npm install` / workspace dependency resolution in this environment.
- Full TypeScript typecheck, Prisma validate/generate, API/Web production build.
- Docker image build and live container health checks (Docker CLI unavailable in this environment).
- PostgreSQL integration, concurrency/load testing, backup/restore drill.
- Complete Prisma baseline migration from an empty database. Existing migration history is incremental only.
- Production payment provider, supplier API, automatic fulfillment, Discord bot live connection.
- Penetration test, external security review, privacy/legal review.

## Important safety boundary

Do not advertise this as a live-money production-ready store. Keep payment mode in simulation until payment reconciliation, refunds, supplier fulfilment, customer support escalation, and operational controls are independently implemented and tested.


## V10.1 release hardening update

- Added `prisma/migrations/20261214130000_init/migration.sql` as a from-empty PostgreSQL baseline for all 36 Prisma models.
- Retained `20261214140000_phase9_transaction_indexes` as an idempotent incremental migration for older Phase 9.2 databases; it uses `IF NOT EXISTS`.
- Added `scripts/check-migration.cjs` to compare Prisma model tables, scalar columns, relation foreign keys, unique constraints, and indexes against the baseline SQL.
- Added `npm run check:migration` and included it in `check:release`.
- The baseline passed the structural coverage script. It has NOT been applied to a real PostgreSQL instance here; `prisma validate`, migration execution, and end-to-end DB tests remain release gates.
- Existing databases created with `db push` must not run the baseline blindly. Back up, compare schema, and mark the baseline applied only if the database already matches it.

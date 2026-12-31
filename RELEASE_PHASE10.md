# Release 10.0.0

Date: 2026-12-14

## Included

Phase 7–9.2 project baseline plus Phase 10 deployment preparation, health probes, shutdown hooks, safer registration password length handling, bounded process-local rate limiter, environment preflight, release structural checks, database backup/restore scripts, Dockerfiles, production Compose topology, and deployment documentation.

## Automated checks completed

- 42 TS/TSX syntax transpilation checks: 0 syntax errors.
- 9 transaction-safety source-structure checks: all passed.
- 8 release structural checks: all passed.
- Node syntax checks for JS scripts and Next config: passed.
- POSIX shell syntax checks for backup/restore scripts: passed.
- Package JSON parse checks: passed.
- Development environment validation with supplied test values: passed.

## Not completed or not verified

- Full dependency installation, full TypeScript typecheck, Prisma schema validation/generation, Next/Nest production builds.
- Docker image builds and live container health checks.
- PostgreSQL integration, concurrent financial transaction tests, backup/restore rehearsal.
- Full initial Prisma baseline migration.
- Real payment processor, supplier API, automatic fulfillment, and live Discord bot integration.

## Release classification

Internal release candidate / deployment preparation only. Not approved for live payments or real customer fulfillment.


## V10.1 hardening

Initial migration baseline added for 36 models. Source-level schema coverage check passes. Real PostgreSQL migration execution is still pending and must be completed before production approval.


## V10.1 package

Version `0.10.1`. Added initial PostgreSQL migration baseline and source-level migration coverage verification. This remains an internal release candidate until the baseline is applied on a real PostgreSQL test instance and the full typecheck/build/integration suite is completed.


## V10.2 packaging fixes

- Promoted Prisma CLI to production dependencies so the documented in-container `prisma migrate deploy` command is available in the API runtime image.
- Added `API_INTERNAL_URL=http://api:4000/api` to the Web container for server-side API requests while retaining the public `NEXT_PUBLIC_API_URL` for browser requests.
- Added `FINAL_ACCEPTANCE_CHECKLIST.md` covering local setup, core business flows, Docker, backup/restore, and third-party integration gates.
- Re-ran structural release checks, TypeScript syntax checks, transaction safety checks, migration coverage checks, and shell syntax checks.
- Docker build, PostgreSQL migration execution, Prisma validation/generation, full typecheck, and application builds remain unverified in this environment because Docker and installed project dependencies are unavailable.

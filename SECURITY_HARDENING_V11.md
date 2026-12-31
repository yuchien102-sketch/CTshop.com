# DELTA SUPPLY V11 — Security hardening and release gates

## Honest security statement

No web application can be guaranteed to be impossible to compromise. This release adds defense-in-depth controls, but it is not a penetration-test certificate and must not be described as unhackable or production-certified.

## Changes in this candidate

- API responses now include a restrictive API-only Content-Security-Policy, anti-framing, MIME sniffing protection, no-referrer, permissions policy, cross-origin isolation/resource headers, and production HSTS.
- API JSON request bodies are limited to 1 MiB and URL-encoded bodies to 32 KiB.
- API CORS no longer enables credentialed cross-origin requests; only configured origins and the required headers/methods are allowed.
- Web responses add anti-framing, MIME sniffing protection, no-referrer, permissions policy, COOP/CORP, and production HSTS; the Next.js powered-by header is disabled.
- Existing production startup checks still require a strong JWT secret and explicit CORS origins.
- Production Compose binds app ports to loopback, keeps PostgreSQL/Redis unexposed, and uses `no-new-privileges`.

## Important remaining security blockers

1. Browser access tokens are stored in `localStorage`. Any successful same-origin XSS could steal a token. Before real customers use the site, migrate to short-lived HttpOnly Secure SameSite cookies with CSRF protection, rotation, logout/revocation, and session inventory. Do not enable cookie auth without end-to-end CSRF tests.
2. Admin accounts do not have mandatory MFA. Require TOTP or passkey MFA for OWNER and STAFF before production.
3. API rate limiting is in-process memory. It resets on restart and is not shared across replicas. Add a Redis-backed limiter or trusted edge/WAF limiter before public exposure.
4. No full CSP nonce strategy is implemented for the Next.js app. Do not add a simplistic strict CSP that breaks Next rendering; implement nonce-based CSP and test all routes.
5. No automated dependency vulnerability audit, secret scanning, SAST, DAST, penetration test, or external security review has been completed.
6. No verified production email verification/password reset, account lockout/recovery workflow, or admin alerting is included.
7. Backups require encrypted off-host storage, restricted access, retention policy, and restore drills. The repository scripts alone do not provide these operational controls.
8. Production still requires HTTPS reverse proxy, firewall, patched OS/container images, private database network, least-privilege DB credentials, secret manager, log redaction, monitoring, and incident response procedure.
9. All financial, stock, coupon, points, referral, and refund flows require real PostgreSQL concurrency and reconciliation tests. Structural source checks are not runtime proof.
10. Real payment, supplier, Discord, and delivery integrations remain unverified. Keep `APP_MODE=simulation` until each integration has signed webhook validation, replay protection, idempotency, and sandbox certification.

## Required pre-launch gates

- [ ] Install dependencies from a lockfile and run `npm audit` plus a dependency scanner; resolve critical/high findings or document accepted risk.
- [ ] Run `npm run typecheck`, `npx prisma validate`, `npx prisma generate`, and `npm run build`.
- [ ] Apply migrations to a disposable PostgreSQL instance from empty and upgrade a representative prior database after backup.
- [ ] Run integration tests for authorization/IDOR, permission boundaries, race conditions, balances, stock, top-ups, payments, refunds, points, coupons, referrals, and delivery.
- [ ] Implement HttpOnly cookie sessions and CSRF protection; enforce MFA for administrators.
- [ ] Move rate limiting to Redis/WAF; configure alerting for login abuse and privilege changes.
- [ ] Build and scan Docker images; run containers as non-root; verify no database/cache ports are public.
- [ ] Complete encrypted backup and restore drill, including ledger reconciliation.
- [ ] Complete independent security review and penetration test; remediate findings.
- [ ] Run external payment/supplier/Discord sandbox tests before any production switch.

## Deployment rule

Keep `APP_MODE=simulation`. Never use real customer credentials, payment secrets, game account passwords, or production funds in development/test environments. Do not expose the service publicly until all mandatory gates are closed.

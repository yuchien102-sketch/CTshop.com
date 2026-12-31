#!/bin/sh
# Optional first-run setup (used on hosts without a shell, e.g. Render free tier).
# Set RUN_MIGRATIONS=true to apply DB migrations and seed (idempotent) before starting.
set -e
if [ "$RUN_MIGRATIONS" = "true" ]; then
  echo "[entrypoint] prisma migrate deploy"
  npx prisma migrate deploy
  echo "[entrypoint] seed"
  node prisma/seed.cjs
fi
exec node apps/api/dist/main.js

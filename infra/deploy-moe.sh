#!/usr/bin/env bash
# Deploys the Moe Taberna Open Mic stack (isolated compose project "moe") on
# the shared VPS. Run from the repo root synced to /root/ClubeMkt/moetaberna.
# Requires infra/.env to exist — see infra/env-moe.example for the shape.
set -euo pipefail
cd "$(dirname "$0")/.."
cd infra

if [ ! -f .env ]; then
  echo "[moe] ERROR: infra/.env not found — copy env-moe.example to .env and fill it in" >&2
  exit 1
fi

# --no-cache: this host's BuildKit has repeatedly reported COPY/RUN layers as
# cache hits after real source changes (same lesson infra/deploy.sh learned
# for karaoke). Rebuilding from scratch costs a few minutes but guarantees the
# images match what's on disk.
docker compose -f docker-compose.moe.yml build --no-cache
# Migrate before the new containers take over, so the new code never serves
# requests against the old tables.
echo "[moe] applying prisma migrations ..."
docker compose -f docker-compose.moe.yml run --rm -T api npx prisma migrate deploy

docker compose -f docker-compose.moe.yml up -d

echo "[moe] waiting for api to answer /health ..."
api_ok=0
for _ in $(seq 1 30); do
  if docker compose -f docker-compose.moe.yml exec -T api \
      node -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"; then
    api_ok=1
    break
  fi
  sleep 2
done
if [ "$api_ok" != 1 ]; then
  echo "[moe] ERROR: api did not become healthy in 60s" >&2
  docker compose -f docker-compose.moe.yml logs api --tail 50 >&2
  exit 1
fi

echo "[moe] seeding venue + admin ..."
docker compose -f docker-compose.moe.yml exec -T api node seed/seed-moe.mjs

echo "[moe] done. Public entrypoints (via host nginx):"
echo "  landing  https://moe.clubemkt.digital/"
echo "  app      https://moe.clubemkt.digital/app/"
echo "  panel    https://moe.clubemkt.digital/panel/"
echo "  board    https://moe.clubemkt.digital/board/"
echo "  api      https://moe.clubemkt.digital/api/health"
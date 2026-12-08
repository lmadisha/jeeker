#!/bin/bash
# Rebuilds the LOCAL database from scratch. Refuses to run against anything else.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -f .env ]]; then set -a; . ./.env; set +a; fi
compose_url='^postgres(ql)?://jeeker_migrator(:[^@/?]+)?@(127\.0\.0\.1|localhost):5432/jeeker_dev(\?sslmode=[a-z-]+)?$'
if [[ ! "${DATABASE_URL:-}" =~ $compose_url ]]; then
  echo "Set DATABASE_URL to the jeeker_migrator connection for the local Compose database." >&2
  exit 1
fi

docker compose down -v
docker compose up -d db
until docker compose exec -T db pg_isready -U postgres -d jeeker_dev >/dev/null 2>&1; do sleep 1; done
dbmate up
pnpm db:seed
echo "Local database rebuilt."

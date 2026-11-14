#!/bin/bash
# Rebuilds the LOCAL database from scratch. Refuses to run against anything else.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -f .env ]]; then set -a; . ./.env; set +a; fi
case "${DATABASE_URL:-}" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: DATABASE_URL is not a local database." >&2; exit 1 ;;
esac

docker compose down -v
docker compose up -d db
until docker compose exec -T db pg_isready -U postgres -d jeeker_dev >/dev/null 2>&1; do sleep 1; done
dbmate up
for f in database/seeds/reference/*.sql database/seeds/dev/*.sql; do
  [[ -f "$f" ]] && docker compose exec -T db psql -U postgres -d jeeker_dev -v ON_ERROR_STOP=1 < "$f"
done
echo "Local database rebuilt."

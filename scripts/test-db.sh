#!/bin/bash
# Runs the pgTAP tests in database/tests against the LOCAL database.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -f .env ]]; then set -a; . ./.env; set +a; fi
case "${DATABASE_URL:-}" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: DATABASE_URL is not a local database." >&2; exit 1 ;;
esac

if ! command -v pg_prove >/dev/null 2>&1; then
  echo "pg_prove is not installed. Install pgTAP's test runner (brew install pgtap, or cpan TAP::Parser::SourceHandler::pgTAP)." >&2
  exit 1
fi

# pgTAP is created in the test run only, never by a migration.
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "create extension if not exists pgtap;" >/dev/null
pg_prove --dbname "$DATABASE_URL" database/tests/*.test.sql

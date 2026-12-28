#!/bin/bash
# Runs pgTAP against a disposable local database through its test-admin login.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -f .env ]]; then set -a; . ./.env; set +a; fi
local_url='^postgres(ql)?://[^@/?]+@(127\.0\.0\.1|localhost):[0-9]+/[^/?]+(\?sslmode=[a-z-]+)?$'
if [[ ! "${TEST_DATABASE_URL:-}" =~ $local_url ]]; then
  echo "Set TEST_DATABASE_URL to the admin connection for a disposable local database." >&2
  exit 1
fi

# pgTAP is created in the test run only, never by a migration.
export TEST_DATABASE_URL
psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "create extension if not exists pgtap;" >/dev/null

# Pass the full libpq URL directly to psql and check the resulting TAP. act_as.sql gives each file pg_temp.act_as().
perl -MTAP::Harness -e '
  my $harness = TAP::Harness->new({
    exec => ["psql", $ENV{TEST_DATABASE_URL}, "-XqAt", "-v", "ON_ERROR_STOP=1", "-f", "database/tests/act_as.sql", "-f"]
  });
  exit($harness->runtests(@ARGV)->has_errors ? 1 : 0);
' database/tests/*.test.sql

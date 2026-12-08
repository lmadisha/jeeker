#!/usr/bin/env bash
# Isolated PostgreSQL smoke test. Requires initdb, pg_ctl, postgres and psql on PATH.
set -euo pipefail
db_dir=$(cd "$(dirname "$0")" && pwd)
scratch=$(mktemp -d /tmp/jeeker-pg.XXXXXX)
trap 'pg_ctl -D "$scratch/pg" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$scratch"' EXIT
initdb -D "$scratch/pg" -A trust --no-locale -U jeeker_test >/dev/null
pg_ctl -D "$scratch/pg" -o "-k $scratch -c listen_addresses=''" -l "$scratch/server.log" -w start >/dev/null
# Explicit database, socket, port and user keep this test away from other databases.
sql=(psql -X -q -h "$scratch" -p 5432 -U jeeker_test -d postgres -v ON_ERROR_STOP=1)
"${sql[@]}" -c 'create schema auth; create table auth.users(id uuid primary key)'
"${sql[@]}" -f "$db_dir/001_jeeker.sql"
"${sql[@]}" -f "$db_dir/verify.sql"
"${sql[@]}" <<'SQL'
create role authenticated nologin;
create function auth.uid() returns uuid language sql stable as
$$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated;
SQL
"${sql[@]}" -f "$db_dir/002_roles_and_support.sql"
"${sql[@]}" -f "$db_dir/verify_roles.sql"
# Two independent sessions compete for one remaining place.
hire() {
  "${sql[@]}" -c "insert into jeeker.bookings(application_id,occurrence_id) select id,occurrence_id from jeeker.applications where statement='$1'"
}
hire worker2 >"$scratch/a" 2>&1 & first=$!
hire worker3 >"$scratch/b" 2>&1 & second=$!
successes=0
if wait "$first"; then successes=$((successes + 1)); fi
if wait "$second"; then successes=$((successes + 1)); fi
if [[ $successes != 1 ]] || ! grep -q 'hiring cap reached' "$scratch/a" "$scratch/b"; then
  cat "$scratch/a" "$scratch/b" >&2
  exit 1
fi
"${sql[@]}" -c "do \$\$ begin if (select occupied from jeeker.occurrences) <> 2 then raise exception 'Incorrect capacity'; end if; end \$\$"
echo 'PASS: role access, support workflow, migrations, fee, multi-category profile, cancellation, refund limits and concurrent final hire'

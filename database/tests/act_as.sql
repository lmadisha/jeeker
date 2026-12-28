-- scripts/test-db.sh loads this before each test file.
-- Signs in a user for the rest of the transaction, the way the API does (setUser in apps/api/src/db.ts).
create function pg_temp.act_as(p_user_id text) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $$
  select set_config('app.user_id', p_user_id, true),
         set_config('app.user_proof', encode(sha256(outer_pad || sha256(inner_pad || convert_to(
           p_user_id || '|' || pg_backend_pid() || '|' || extract(epoch from now()), 'UTF8'))), 'hex'), true)
  from public.api_actor_key
$$;

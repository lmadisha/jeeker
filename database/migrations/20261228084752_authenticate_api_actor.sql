-- migrate:up
-- Any SQL that ran as jeeker_app could write another account into app.user_id and act as that person (#403).
-- From here the API also sets app.user_proof: an HMAC-SHA256 of the account, the connection and the start of the
-- transaction. jeeker_app cannot read the key, so it cannot make a proof, and a proof is worth nothing in the
-- next transaction or on another connection.

-- A request that can make a temporary type can leave it on a shared connection. Its code then runs inside the next
-- request, with the proof of that person. The right is taken away in roles.sql, which only the admin can run.
-- A type in public would do the same. PostgreSQL 15 and newer do not give that right, an upgraded database can.
do $$
begin
  if has_database_privilege('jeeker_app', current_database(), 'temporary') then
    raise exception 'jeeker_app may still make temporary objects here: as the admin of this database, run "revoke temporary on database <name> from public, jeeker_app" first (docs/environments.md)';
  end if;
  if has_schema_privilege('jeeker_app', 'public', 'create') then
    raise exception 'jeeker_app may still make objects in the schema public: as the admin of this database, run "revoke create on schema public from public, jeeker_app" first (docs/environments.md)';
  end if;
end
$$;

-- One row. The pads are the two blocks of HMAC (RFC 2104), worked out once.
create table public.api_actor_key (
  only_row boolean primary key default true check (only_row),
  key bytea not null check (length(key) = 32),
  inner_pad bytea not null check (length(inner_pad) = 64),
  outer_pad bytea not null check (length(outer_pad) = 64)
);
alter table public.api_actor_key enable row level security;
revoke all on public.api_actor_key from public;
grant select (key) on public.api_actor_key to jeeker_system;
create policy api_actor_key_system_select on public.api_actor_key for select to jeeker_system using (true);

-- Runs here, and again whenever the key must change (docs/environments.md). Only the owner of the table may call it.
create function public.renew_api_actor_key() returns void
language sql set search_path = pg_catalog, pg_temp as $$
  delete from public.api_actor_key;
  with fresh as materialized (
    select sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid())) as key
  ), padded as (
    select key, key || decode(repeat('00', 32), 'hex') as block from fresh
  )
  insert into public.api_actor_key (key, inner_pad, outer_pad)
  select key,
    (select string_agg(set_byte('\x00', 0, get_byte(block, i) # 54), '' order by i) from generate_series(0, 63) i),
    (select string_agg(set_byte('\x00', 0, get_byte(block, i) # 92), '' order by i) from generate_series(0, 63) i)
  from padded;
$$;
revoke execute on function public.renew_api_actor_key() from public;
select public.renew_api_actor_key();

-- rows 1: every access rule asks this function, and the planner assumes 1,000 rows by itself.
create or replace function public.current_api_actor()
returns table (
  actor_id uuid, is_client boolean, is_worker boolean,
  admin_level public.admin_level, is_active boolean, is_system boolean
)
language sql stable security definer rows 1 set search_path = pg_catalog, pg_temp as $$
  with context as (
    select current_setting('app.user_id', true) as user_id, current_setting('app.user_proof', true) as proof
  )
  select u.id, u.is_client, u.is_worker, u.admin_level, u.suspended_at is null, false
  from context c
  cross join public.api_actor_key k
  join public.users u on u.id = case
    when c.user_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then c.user_id::uuid
  end
  -- Hashes are compared, not the proofs: how long that takes tells nothing about the right proof.
  where sha256(convert_to(c.proof, 'UTF8')) = sha256(convert_to(encode(
    sha256(k.outer_pad || sha256(k.inner_pad || convert_to(
      c.user_id || '|' || pg_backend_pid() || '|' || extract(epoch from now()), 'UTF8'))), 'hex'), 'UTF8'))
$$;

-- False still means one thing only, an erased account, because the API signs the person out on it.
-- A user without a valid proof is a fault of ours (a changed key), so it is an error.
create or replace function public.account_data_open(p_id uuid) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if p_id is null or p_id is distinct from (select actor_id from public.current_api_actor()) then
    raise exception 'the current user has no valid proof' using errcode = 'JK007';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended(p_id::text, 160));
  return not exists (select 1 from public.users where id = p_id and erased_at is not null);
end
$$;

-- The only policies that read the setting themselves. A suspended person can read their settings, not change them.
alter policy user_settings_owner_select on public.user_settings
  using (user_id = (select actor_id from public.current_api_actor()));
alter policy user_settings_owner_insert on public.user_settings
  with check (user_id = (select actor_id from public.current_api_actor() where is_active));
alter policy user_settings_owner_update on public.user_settings
  using (user_id = (select actor_id from public.current_api_actor() where is_active))
  with check (user_id = (select actor_id from public.current_api_actor() where is_active));

-- PostgreSQL looks in pg_temp first unless the path names it. A request could make a type there with the name of
-- a built-in one, and a function that runs as the owner of the tables then ran the code in that type.
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proowner = current_user::regrole
      and not exists (
        select from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
      )
  loop
    execute format('alter function %s set search_path = pg_catalog, pg_temp', f);
  end loop;
end
$$;

-- migrate:down
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proowner = current_user::regrole
      and not exists (
        select from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
      )
  loop
    execute format('alter function %s set search_path = pg_catalog', f);
  end loop;
end
$$;

alter policy user_settings_owner_select on public.user_settings
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
alter policy user_settings_owner_insert on public.user_settings
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
alter policy user_settings_owner_update on public.user_settings
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (user_id = nullif(current_setting('app.user_id', true), '')::uuid);

create or replace function public.account_data_open(p_id uuid) returns boolean
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if p_id::text is distinct from current_setting('app.user_id', true) then
    return false;
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended(p_id::text, 160));
  return not exists (select 1 from public.users where id = p_id and erased_at is not null);
end
$$;

create or replace function public.current_api_actor()
returns table (
  actor_id uuid, is_client boolean, is_worker boolean,
  admin_level public.admin_level, is_active boolean, is_system boolean
)
language sql stable security definer
set search_path = pg_catalog
as $$
  with context as (select nullif(current_setting('app.user_id', true), '') as user_id)
  select u.id, u.is_client, u.is_worker, u.admin_level, u.suspended_at is null, false
  from context c
  join public.users u on u.id = case
    when c.user_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then c.user_id::uuid
  end
$$;

drop function public.renew_api_actor_key();
drop table public.api_actor_key;

-- migrate:up
alter table public.users
  alter column phone drop not null,
  add column pending_email text,
  add constraint users_sign_in_identity check (phone is not null or email_verified_at is not null) not valid,
  add constraint users_pending_email_shape check (
    pending_email is null or (length(pending_email) <= 254
      and pending_email = lower(btrim(pending_email))
      and pending_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
  ) not valid;

-- An unverified placeholder must stay until the account has another sign-in identity.
update public.users set phone = null
where phone = 'email-only:' || id and email_verified_at is not null;

alter table public.users
  validate constraint users_sign_in_identity,
  validate constraint users_pending_email_shape;

grant update (pending_email) on public.users to jeeker_app;

create table public.sign_in_attempts (
  key text primary key check (key ~ '^[0-9a-f]{64}$'),
  next_send_at timestamptz not null,
  wrong_count integer not null check (wrong_count >= 0),
  expires_at timestamptz not null
);
create index sign_in_attempts_expires_at on public.sign_in_attempts (expires_at);
alter table public.sign_in_attempts enable row level security;
create policy sign_in_attempts_system on public.sign_in_attempts to jeeker_system
  using (true) with check (true);
grant select, insert, update, delete on public.sign_in_attempts to jeeker_system;

CREATE OR REPLACE FUNCTION public.clear_user_email_verification() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
begin
  if new.erased_at is not null then
    new.email := null;
    new.pending_email := null;
    new.email_verified_at := null;
  -- confirm_own_email must be owned by jeeker_migrator for this exemption.
  elsif new.email is distinct from old.email and not (
    current_user = 'jeeker_migrator' and old.pending_email is not null
    and new.email = old.pending_email and new.pending_email is null
    and new.email_verified_at is not null
  ) then
    new.email_verified_at := null;
  end if;
  return new;
end
$$;

CREATE OR REPLACE FUNCTION public.confirm_own_email(p_email text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
begin
  update public.users u
  set email = coalesce(u.pending_email, u.email), pending_email = null,
      email_verified_at = case when u.pending_email is null then coalesce(u.email_verified_at, now()) else now() end
  from public.current_api_actor() a
  where a.actor_id = u.id and a.is_active and u.erased_at is null and coalesce(u.pending_email, u.email) = p_email;

  if found then
    return 'verified';
  end if;
  return 'stale';
exception
  when unique_violation then
    return 'taken';
end
$$;

create function public.current_user_pending_email() returns text
  language sql stable security definer set search_path to 'pg_catalog' as $$
  select u.pending_email from public.current_api_actor() a
  join public.users u on u.id = a.actor_id where u.erased_at is null
$$;

create function public.sign_in_by_email(p_email text) returns uuid
  language plpgsql security definer set search_path to 'pg_catalog' as $$
declare
  account_id uuid;
begin
  if (select is_system from public.current_api_actor()) is not true then return null; end if;
  insert into public.users (email, email_verified_at) values (p_email, now())
    on conflict (email) where email_verified_at is not null
    do update set email = excluded.email returning id into account_id;
  return account_id;
end
$$;

create function public.confirm_account_phone(p_id uuid, p_phone text) returns text
  language plpgsql security definer set search_path to 'pg_catalog' as $$
begin
  update public.users u set phone = p_phone from public.current_api_actor() a
  where a.actor_id = p_id and a.is_active and u.id = p_id and u.erased_at is null
    and (u.phone is null or u.phone = p_phone);
  if found then return 'verified'; end if;
  return 'stale';
exception when unique_violation then
  return 'taken';
end
$$;

CREATE FUNCTION public.user_has_phone(p_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
  select exists (
    select 1
    from public.current_api_actor() a
    join public.users u on u.id = p_user_id
    where u.erased_at is null and u.phone is not null
      and (a.is_system or (a.is_active and exists (
        select 1 from public.users actor where actor.id = a.actor_id and actor.erased_at is null
      ) and (u.id = a.actor_id or exists (
        select 1
        from public.applications application
        join public.jobs job on job.id = application.job_id
        where application.worker_id = u.id and job.client_id = a.actor_id
      ))))
  )
$$;

revoke all on function public.current_user_pending_email(), public.sign_in_by_email(text),
  public.confirm_account_phone(uuid, text), public.user_has_phone(uuid) from public;
grant execute on function public.current_user_pending_email(), public.sign_in_by_email(text),
  public.confirm_account_phone(uuid, text), public.user_has_phone(uuid) to jeeker_app;

-- migrate:down
drop function public.current_user_pending_email(), public.sign_in_by_email(text),
  public.confirm_account_phone(uuid, text), public.user_has_phone(uuid);
drop table public.sign_in_attempts;

CREATE OR REPLACE FUNCTION public.clear_user_email_verification() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
begin
  if new.erased_at is not null then
    new.email := null;
    new.email_verified_at := null;
  elsif new.email is distinct from old.email then
    new.email_verified_at := null;
  end if;
  return new;
end
$$;

CREATE OR REPLACE FUNCTION public.confirm_own_email(p_email text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
begin
  update public.users u
  set email_verified_at = coalesce(u.email_verified_at, now())
  from public.current_api_actor() a
  where a.actor_id = u.id and a.is_active and u.erased_at is null and u.email = p_email;

  if found then
    return 'verified';
  end if;
  return 'stale';
exception
  when unique_violation then
    return 'taken';
end
$$;

-- Preserve email-only account data under the older phone-required schema.
update public.users set phone = 'email-only:' || id where phone is null;
alter table public.users
  alter column phone set not null,
  drop constraint users_sign_in_identity,
  drop column pending_email;

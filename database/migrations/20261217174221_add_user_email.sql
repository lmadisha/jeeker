-- migrate:up
set local lock_timeout = '5s';

alter table public.users
  add column email text constraint users_email_shape check (
    email is null or (length(email) <= 254 and email = lower(btrim(email))
      and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
  ),
  add column email_verified_at timestamptz constraint users_email_verification_has_address
    check (email_verified_at is null or email is not null);
create unique index users_verified_email_unique on public.users (email) where email_verified_at is not null;

-- An existing table-level INSERT grant would also cover the new private columns.
revoke insert on public.users from jeeker_app;
grant insert (id, phone, first_name, surname, photo_path, date_of_birth, country,
  is_client, is_worker, id_verified, payout_recipient, admin_level, suspended_at, created_at, erased_at)
  on public.users to jeeker_app;
grant update (email) on public.users to jeeker_app;
grant select (id, email) on public.users to jeeker_system;
create policy users_system_select on public.users for select to jeeker_system using (true);

create function public.current_user_email()
returns table (email text, email_verified boolean)
language sql stable security definer
set search_path = pg_catalog
as $$
  select u.email, u.email_verified_at is not null
  from public.current_api_actor() a
  join public.users u on u.id = a.actor_id
  where u.erased_at is null
$$;

create function public.confirm_own_email(p_email text)
returns text
language plpgsql security definer
set search_path = pg_catalog
as $$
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

create function public.user_email_verified(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from public.current_api_actor() a
    join public.users u on u.id = p_user_id
    where u.erased_at is null and u.email_verified_at is not null
      and (a.is_system or (a.is_active and exists (
        select 1 from public.users actor where actor.id = a.actor_id and actor.erased_at is null
      ) and (u.id = a.actor_id or (u.is_worker and exists (
        select 1
        from public.applications application
        join public.jobs job on job.id = application.job_id
        where application.worker_id = u.id and job.client_id = a.actor_id
      )))))
  )
$$;

revoke execute on function public.current_user_email(), public.confirm_own_email(text),
  public.user_email_verified(uuid) from public, jeeker_readonly;
grant execute on function public.current_user_email(), public.confirm_own_email(text),
  public.user_email_verified(uuid) to jeeker_app;

create function public.clear_user_email_verification()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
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

revoke execute on function public.clear_user_email_verification() from public;
-- Trigger names sort alphabetically. The existing guard must see the submitted edit first.
create trigger users_reset_email_verification before update on public.users
  for each row execute function public.clear_user_email_verification();

-- migrate:down
set local lock_timeout = '5s';

drop trigger users_reset_email_verification on public.users;
drop function public.clear_user_email_verification();
drop function public.user_email_verified(uuid);
drop function public.confirm_own_email(text);
drop function public.current_user_email();
drop policy users_system_select on public.users;
revoke select (id, email) on public.users from jeeker_system;
revoke update (email) on public.users from jeeker_app;
alter table public.users drop column email_verified_at, drop column email;
revoke insert (id, phone, first_name, surname, photo_path, date_of_birth, country,
  is_client, is_worker, id_verified, payout_recipient, admin_level, suspended_at, created_at, erased_at)
  on public.users from jeeker_app;
grant insert on public.users to jeeker_app;

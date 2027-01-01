-- migrate:up
-- First, because account deletion reads this table before it locks users. A session from before counts as old.
alter table public.account_sessions
  add column created_at timestamptz not null default '-infinity',
  alter column created_at set default now();

create table public.auth_identities (
  provider text not null check (provider in ('google', 'apple')),
  subject text not null check (length(subject) between 1 and 255),
  user_id uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  primary key (provider, subject),
  unique (user_id, provider)
);
alter table public.auth_identities enable row level security;
revoke all on public.auth_identities from public, jeeker_app, jeeker_system, jeeker_readonly;

create function public.sign_in_by_provider(p_provider text, p_subject text) returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select i.user_id from public.auth_identities i
  join public.users u on u.id = i.user_id
  where i.provider = p_provider and i.subject = p_subject and u.erased_at is null and u.admin_level is null
$$;

create function public.add_sign_in_provider(p_session text, p_provider text, p_subject text) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  account uuid;
begin
  -- Only right after a sign-in: a session that somebody left open must not become a lasting way in.
  select user_id into account from public.account_sessions
  where digest = p_session and expires_at > now() and created_at > now() - interval '15 minutes';
  -- The lock that account deletion takes, so that a deleted account gets no identity.
  perform pg_advisory_xact_lock_shared(hashtextextended(account::text, 160));
  perform 1 from public.users
  where id = account and erased_at is null and suspended_at is null and admin_level is null for share;
  if not found then return false; end if;
  insert into public.auth_identities (provider, subject, user_id) values (p_provider, p_subject, account)
  on conflict do nothing;
  return exists (select 1 from public.auth_identities
    where provider = p_provider and subject = p_subject and user_id = account);
end
$$;
revoke all on function public.sign_in_by_provider(text, text) from public, jeeker_app;
revoke all on function public.add_sign_in_provider(text, text, text) from public, jeeker_app;
grant execute on function public.sign_in_by_provider(text, text) to jeeker_system;
grant execute on function public.add_sign_in_provider(text, text, text) to jeeker_system;

-- Staff sign in with codes only. So an account that becomes staff also loses the sessions that it has.
create function public.remove_auth_identities() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  delete from public.auth_identities where user_id = new.id;
  if found then delete from public.account_sessions where user_id = new.id; end if;
  return null;
end
$$;
revoke all on function public.remove_auth_identities() from public;
create trigger remove_auth_identities after update of erased_at, admin_level on public.users
for each row when ((old.erased_at is null and new.erased_at is not null) or (old.admin_level is null and new.admin_level is not null))
execute function public.remove_auth_identities();

-- migrate:down
drop trigger remove_auth_identities on public.users;
drop function public.remove_auth_identities();
drop function public.add_sign_in_provider(text, text, text);
drop function public.sign_in_by_provider(text, text);
alter table public.account_sessions drop column created_at;
drop table public.auth_identities;

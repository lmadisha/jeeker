-- migrate:up
set local lock_timeout = '5s';

-- Who opened the session: null for a code. First, as in account deletion, which takes these tables in the same order.
-- No session from before needs a mark: sign-in with Google has been switched off everywhere until now.
alter table public.account_sessions
  add column provider text check (provider in ('google', 'apple'));

create function public.current_user_sign_in_providers() returns text[]
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce(array_agg(i.provider order by i.provider), '{}')
  from public.current_api_actor() a join public.auth_identities i on i.user_id = a.actor_id
$$;

-- `p_issued_at` is when the provider answered. An answer from before the provider was added opens nothing, so a
-- removal also ends the answers that are still on their way, whatever is added afterwards.
create function public.create_provider_session(
  p_id uuid, p_digest text, p_provider text, p_subject text, p_issued_at timestamptz
) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform pg_advisory_xact_lock_shared(hashtextextended(p_id::text, 160));
  -- Read after the lock, and with the account held: it may have lost this way in since the API looked it up.
  perform 1 from public.users u join public.auth_identities i on i.user_id = u.id
  where u.id = p_id and i.provider = p_provider and i.subject = p_subject
    and i.created_at <= p_issued_at and u.admin_level is null for share of u;
  if not found or not public.create_account_session(p_id, p_digest) then return false; end if;
  update public.account_sessions set provider = p_provider where digest = p_digest;
  return true;
end
$$;

-- `p_session` is the session that asks. It stays, also when this provider opened it: otherwise one tap could lock
-- somebody out who can no longer get codes.
create function public.remove_sign_in_provider(p_id uuid, p_session text, p_provider text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  -- Alone with the account: a sign-in or an addition that is under way ends before this, or starts after it.
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 160));
  -- The account before its identities, as when somebody becomes staff. The other way round both could wait for each other.
  perform 1 from public.users where id = p_id for share;
  delete from public.auth_identities where user_id = p_id and provider = p_provider;
  if not found then return; end if;
  delete from public.account_sessions where user_id = p_id and provider = p_provider and digest is distinct from p_session;
  -- The sessions that stay count as old, so adding it again takes a new code.
  update public.account_sessions set created_at = '-infinity' where user_id = p_id;
end
$$;

-- As before, and also the session of a removal: a provider opened it, and staff sign in with codes only.
create or replace function public.remove_auth_identities() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  delete from public.auth_identities where user_id = new.id;
  delete from public.account_sessions where user_id = new.id and (found or provider is not null);
  return null;
end
$$;

-- As before, with two changes. The session is read after the lock, so that a removal which just ended or aged it counts.
-- And a code opened it after the provider's answer, so an open session alone adds nothing.
drop function public.add_sign_in_provider(text, text, text);
create function public.add_sign_in_provider(
  p_session text, p_provider text, p_subject text, p_issued_at timestamptz
) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  account uuid;
begin
  select user_id into account from public.account_sessions where digest = p_session;
  -- The lock that account deletion takes, so that a deleted account gets no identity.
  perform pg_advisory_xact_lock_shared(hashtextextended(account::text, 160));
  -- Only right after a sign-in: a session that somebody left open must not become a lasting way in.
  perform 1 from public.users u join public.account_sessions s on s.user_id = u.id
  where s.digest = p_session and s.expires_at > now() and s.provider is null
    and s.created_at > now() - interval '15 minutes' and s.created_at >= p_issued_at
    and u.erased_at is null and u.suspended_at is null and u.admin_level is null for share of u;
  if not found then return false; end if;
  insert into public.auth_identities (provider, subject, user_id) values (p_provider, p_subject, account)
  on conflict do nothing;
  return exists (select 1 from public.auth_identities
    where provider = p_provider and subject = p_subject and user_id = account);
end
$$;

create function public.email_for_sign_in_provider() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  identity public.auth_identities := coalesce(new, old);
begin
  perform public.enqueue_event_email(identity.user_id,
    identity.provider || case tg_op when 'INSERT' then '_added' else '_removed' end,
    gen_random_uuid()::text, '{}');
  return null;
exception when others then
  return null;
end
$$;
create trigger email_outbox_sign_in_provider after insert or delete on public.auth_identities
  for each row execute function public.email_for_sign_in_provider();

alter table public.email_outbox drop constraint email_outbox_kind_check, add constraint email_outbox_kind_check check (kind in (
  'hired', 'payment_received', 'booking_cancelled', 'job_marked_done', 'job_completed',
  'payout_released', 'refund_issued', 'dispute_opened', 'dispute_decided', 'report_outcome',
  'account_suspended', 'account_restored', 'account_deleted', 'google_added', 'google_removed'
));

revoke all on function public.current_user_sign_in_providers(),
  public.create_provider_session(uuid, text, text, text, timestamptz), public.remove_sign_in_provider(uuid, text, text),
  public.add_sign_in_provider(text, text, text, timestamptz), public.email_for_sign_in_provider() from public;
grant execute on function public.current_user_sign_in_providers() to jeeker_app;
grant execute on function public.create_provider_session(uuid, text, text, text, timestamptz),
  public.remove_sign_in_provider(uuid, text, text),
  public.add_sign_in_provider(text, text, text, timestamptz) to jeeker_system;

-- migrate:down
set local lock_timeout = '5s';
drop trigger email_outbox_sign_in_provider on public.auth_identities;
drop function public.email_for_sign_in_provider(), public.remove_sign_in_provider(uuid, text, text),
  public.create_provider_session(uuid, text, text, text, timestamptz), public.current_user_sign_in_providers(),
  public.add_sign_in_provider(text, text, text, timestamptz);
delete from public.email_outbox where kind in ('google_added', 'google_removed');
alter table public.email_outbox drop constraint email_outbox_kind_check, add constraint email_outbox_kind_check check (kind in (
  'hired', 'payment_received', 'booking_cancelled', 'job_marked_done', 'job_completed',
  'payout_released', 'refund_issued', 'dispute_opened', 'dispute_decided', 'report_outcome',
  'account_suspended', 'account_restored', 'account_deleted'
));
alter table public.account_sessions drop column provider;
create or replace function public.remove_auth_identities() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  delete from public.auth_identities where user_id = new.id;
  if found then delete from public.account_sessions where user_id = new.id; end if;
  return null;
end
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
revoke all on function public.add_sign_in_provider(text, text, text) from public;
grant execute on function public.add_sign_in_provider(text, text, text) to jeeker_system;

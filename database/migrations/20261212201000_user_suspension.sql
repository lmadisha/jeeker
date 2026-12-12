-- migrate:up
set local lock_timeout = '5s';

-- A moderator or super admin suspends or restores an account. The audit entry is written in the same
-- transaction, and a repeat of the state the account is already in changes and records nothing.
-- Distinct errors: 42501 not an active moderator or super admin, JK001 own account, P0002 no such user,
-- JK003 staff target and the caller is not a super admin, 22023 reason over 500 characters.
create function public.set_user_suspended(p_target uuid, p_suspend boolean, p_reason text) returns void
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  actor record;
  person record;
  current_actor record;
  note text := nullif(btrim(p_reason), '');
begin
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('moderator', 'super_admin'), false) then
    raise exception 'Only a moderator or super admin can suspend accounts' using errcode = '42501';
  end if;
  if actor.actor_id = p_target then
    raise exception 'You cannot suspend or restore your own account' using errcode = 'JK001';
  end if;
  if p_suspend is null or char_length(note) > 500 then
    raise exception 'Invalid suspension request' using errcode = '22023';
  end if;
  -- Lock both rows in id order, then re-read the actor: it may have been demoted or suspended
  -- while this call waited.
  perform 1 from public.users where id in (actor.actor_id, p_target) order by id for update;
  select admin_level, suspended_at into current_actor from public.users where id = actor.actor_id;
  if not coalesce(current_actor.admin_level in ('moderator', 'super_admin'), false)
     or current_actor.suspended_at is not null then
    raise exception 'Only a moderator or super admin can suspend accounts' using errcode = '42501';
  end if;
  select id, admin_level, suspended_at into person from public.users where id = p_target;
  if not found then
    raise exception 'No such user' using errcode = 'P0002';
  end if;
  if person.admin_level is not null and current_actor.admin_level <> 'super_admin' then
    raise exception 'Only a super admin can suspend or restore a staff account' using errcode = 'JK003';
  end if;
  if (person.suspended_at is not null) = p_suspend then
    return;
  end if;
  update public.users
     set suspended_at = case when p_suspend then statement_timestamp() end
   where id = p_target;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (actor.actor_id, case when p_suspend then 'user.suspend' else 'user.restore' end, 'user', p_target,
          case when note is null then '{}'::jsonb else jsonb_build_object('reason', note) end);
end
$$;
revoke execute on function public.set_user_suspended(uuid, boolean, text) from public;
grant execute on function public.set_user_suspended(uuid, boolean, text) to jeeker_app;

-- What staff see on a user's page. jobs, bookings, disputes and reports are not readable by a support
-- or finance admin row by row, so the counts come from here, for any active admin, and for one user at
-- a time. has_payout_account is a boolean only: the payout details are never returned.
create function public.admin_user_history(p_target uuid) returns table (
  jobs_posted bigint, bookings_as_client bigint, bookings_as_worker bigint,
  completed_bookings bigint, open_disputes bigint, reports_against bigint, has_payout_account boolean
)
language sql stable security definer
set search_path = pg_catalog
as $$
  select
    (select count(*) from public.jobs where client_id = p_target),
    (select count(*) from public.bookings where client_id = p_target),
    (select count(*) from public.bookings where worker_id = p_target),
    (select count(*) from public.bookings
      where status = 'completed' and p_target in (client_id, worker_id)),
    (select count(*) from public.disputes d join public.bookings b on b.id = d.booking_id
      where d.status = 'open' and p_target in (b.client_id, b.worker_id)),
    (select count(*) from public.reports where target_user_id = p_target),
    coalesce((select payout_recipient is not null from public.users where id = p_target), false)
  where exists (
    select 1 from public.current_api_actor() a where a.is_active and a.admin_level is not null
  )
$$;
revoke execute on function public.admin_user_history(uuid) from public;
grant execute on function public.admin_user_history(uuid) to jeeker_app;

-- A moderator could still set suspended_at with a direct update and no audit row. The admin
-- exemption is removed: the definer function runs as the owner, so the guard lets it through, and
-- system mode still passes.
create or replace function public.guard_user_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  actor record;
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;

  select * into actor from public.current_api_actor();
  if actor.is_system then
    return new;
  end if;

  if actor.actor_id = old.id then
    if new.id_verified is distinct from old.id_verified
      or new.suspended_at is distinct from old.suspended_at
      or new.admin_level is distinct from old.admin_level
      or new.payout_recipient is distinct from old.payout_recipient
      or new.date_of_birth is distinct from old.date_of_birth
      or new.country is distinct from old.country then
      raise exception 'account edits cannot change protected fields' using errcode = '42501';
    end if;
  else
    -- Moderators can verify. Suspension only goes through public.set_user_suspended(). Super admins can also assign admin levels.
    if (to_jsonb(new) - array['id_verified', 'admin_level'])
         is distinct from (to_jsonb(old) - array['id_verified', 'admin_level'])
      or (actor.admin_level <> 'super_admin' and new.admin_level is distinct from old.admin_level) then
      raise exception 'admin account updates are limited to assigned actions' using errcode = '42501';
    end if;
  end if;

  return new;
end
$$;

-- migrate:down
set local lock_timeout = '5s';

drop function public.admin_user_history(uuid);
drop function public.set_user_suspended(uuid, boolean, text);

-- Previous body: moderators may update suspended_at directly.
create or replace function public.guard_user_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  actor record;
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;

  select * into actor from public.current_api_actor();
  if actor.is_system then
    return new;
  end if;

  if actor.actor_id = old.id then
    if new.id_verified is distinct from old.id_verified
      or new.suspended_at is distinct from old.suspended_at
      or new.admin_level is distinct from old.admin_level
      or new.payout_recipient is distinct from old.payout_recipient
      or new.date_of_birth is distinct from old.date_of_birth
      or new.country is distinct from old.country then
      raise exception 'account edits cannot change protected fields' using errcode = '42501';
    end if;
  else
    -- Moderators can verify and suspend. Super admins can also assign admin levels.
    if (to_jsonb(new) - array['id_verified', 'suspended_at', 'admin_level'])
         is distinct from (to_jsonb(old) - array['id_verified', 'suspended_at', 'admin_level'])
      or (actor.admin_level <> 'super_admin' and new.admin_level is distinct from old.admin_level) then
      raise exception 'admin account updates are limited to assigned actions' using errcode = '42501';
    end if;
  end if;

  return new;
end
$$;

-- migrate:up
set local lock_timeout = '5s';

-- Locking: dbmate runs this in one transaction, so the constraint swap holds ACCESS EXCLUSIVE on
-- audit_log until commit. Accepted before launch because the table is small. On a live table, use a
-- transaction:false migration with NOT VALID, then VALIDATE.

-- A format check replaces the list of audited pairs, so a new audited action no longer needs a
-- migration that collides with another. Who may append is still decided by the insert policies:
-- the insert policies below.
alter table public.audit_log drop constraint audit_log_check;
alter table public.audit_log add constraint audit_log_check
  check (action ~ '^[a-z_]+\.[a-z_]+$' and target_type ~ '^[a-z_]+$') not valid;
alter table public.audit_log validate constraint audit_log_check;

-- A super admin grants, changes or removes an admin level. The audit entry is written in the same
-- transaction, and a repeat of the same level changes and records nothing. Distinct errors:
-- 42501 not a super admin, JK001 own account, P0002 no such user, JK002 not a staff account.
create function public.set_admin_level(target uuid, level public.admin_level) returns void
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  actor record;
  person record;
  current_actor record;
begin
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level = 'super_admin', false) then
    raise exception 'Only a super admin can change admin levels' using errcode = '42501';
  end if;
  if actor.actor_id = target then
    raise exception 'You cannot change your own admin level' using errcode = 'JK001';
  end if;
  -- Lock both rows in id order, so two super admins demoting each other cannot both succeed, then
  -- re-read the actor: it may have been demoted or suspended while this call waited.
  perform 1 from public.users where id in (actor.actor_id, target) order by id for update;
  select admin_level, suspended_at into current_actor from public.users where id = actor.actor_id;
  if current_actor.admin_level is distinct from 'super_admin' or current_actor.suspended_at is not null then
    raise exception 'Only a super admin can change admin levels' using errcode = '42501';
  end if;
  select id, is_client, is_worker, admin_level into person from public.users where id = target;
  if not found then
    raise exception 'No such user' using errcode = 'P0002';
  end if;
  if person.is_client or person.is_worker then
    raise exception 'Not a staff account' using errcode = 'JK002';
  end if;
  if person.admin_level is not distinct from level then
    return;
  end if;
  -- Never leave no active super admin. The own-row rule already prevents it; this stays as a cheap guard.
  if person.admin_level = 'super_admin' and not exists (
    select 1 from public.users where admin_level = 'super_admin' and suspended_at is null and id <> target
  ) then
    raise exception 'The last super admin cannot be changed' using errcode = '42501';
  end if;
  update public.users set admin_level = level where id = target;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (actor.actor_id, 'admin_level.set', 'user', target,
          jsonb_build_object('from', person.admin_level, 'to', level));
end
$$;
revoke execute on function public.set_admin_level(uuid, public.admin_level) from public;
grant execute on function public.set_admin_level(uuid, public.admin_level) to jeeker_app;

-- The staff insert policy no longer covers any well-formed action: moderators and super admins insert
-- directly only the actions the API writes today. admin_level.set goes only through set_admin_level().
-- Each later feature adds its own narrow permissive insert policy for its actions.
drop policy audit_log_staff_insert on public.audit_log;
create policy audit_log_staff_insert on public.audit_log for insert to jeeker_app
  with check (
    (action, target_type) in (
      ('id_document.approve', 'id_document'), ('id_document.reject', 'id_document'),
      ('certificate.approve', 'certificate'), ('certificate.reject', 'certificate'),
      ('job.release', 'job'), ('job.remove', 'job')
    )
    and exists (
      select 1 from public.current_api_actor() a
      where a.is_active and a.admin_level in ('moderator', 'super_admin') and a.actor_id = audit_log.actor_id
    )
  );

-- migrate:down
set local lock_timeout = '5s';

drop function public.set_admin_level(uuid, public.admin_level);
drop policy audit_log_staff_insert on public.audit_log;
create policy audit_log_staff_insert on public.audit_log for insert to jeeker_app
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.admin_level in ('moderator', 'super_admin') and a.actor_id = audit_log.actor_id
  ));
-- Back to the six-pair list. NOT VALID and never validated: the audit log is append-only, so entries
-- such as admin_level.set stay, and only new rows are checked.
alter table public.audit_log drop constraint audit_log_check;
alter table public.audit_log add constraint audit_log_check check ((action, target_type) in (
  ('id_document.approve', 'id_document'), ('id_document.reject', 'id_document'),
  ('certificate.approve', 'certificate'), ('certificate.reject', 'certificate'),
  ('job.release', 'job'), ('job.remove', 'job')
)) not valid;

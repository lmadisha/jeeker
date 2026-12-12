-- migrate:up
set local lock_timeout = '5s';

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.users (id),
  action text not null,
  target_type text not null,
  target_id uuid not null,
  -- Never a storage path, a link or a document. A short reason is allowed.
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object' and pg_column_size(details) < 2048),
  created_at timestamptz not null default statement_timestamp(),
  -- Each new audited action extends this list (and the insert policy below).
  check ((action, target_type) in (('id_document.approve', 'id_document'), ('id_document.reject', 'id_document')))
);
create index audit_log_target on public.audit_log (target_type, target_id, created_at desc);

revoke all on public.audit_log from public, jeeker_app, jeeker_readonly;
grant select, insert on public.audit_log to jeeker_app;
alter table public.audit_log enable row level security;

-- Moderators and super admins append the ID document actions, as themselves only.
create policy audit_log_staff_insert on public.audit_log for insert to jeeker_app
  with check (exists (
    select 1 from public.current_api_actor() a
    where a.is_active and a.admin_level in ('moderator', 'super_admin') and a.actor_id = audit_log.actor_id
  ));

-- admin.audit.view: active super admins only.
create policy audit_log_super_admin_select on public.audit_log for select to jeeker_app
  using ((select is_active and admin_level = 'super_admin' from public.current_api_actor()));

-- Append-only, like the ledger: no update, delete or truncate, even for the table owner.
create function public.guard_audit_log() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'The audit log is append-only' using errcode = '42501';
end
$$;
revoke execute on function public.guard_audit_log() from public;
create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function public.guard_audit_log();
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function public.guard_audit_log();

-- Any active staff member sees how many ID documents wait, without reading the rows.
create function public.admin_pending_id_document_count() returns bigint
language sql stable security definer
set search_path = pg_catalog
as $$
  select case when (select is_active and admin_level is not null from public.current_api_actor())
    then (select count(*) from public.id_documents where status = 'pending') end
$$;
revoke execute on function public.admin_pending_id_document_count() from public;
grant execute on function public.admin_pending_id_document_count() to jeeker_app;

-- The owner is told about a decision. The deciding staff member may write only the notice that
-- matches the latest decided document, with no text of its own.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('application', 'hire', 'payment', 'message', 'cancellation',
                  'id_document_approved', 'id_document_rejected')) not valid;
alter table public.notifications validate constraint notifications_kind_check;
alter table public.notifications drop constraint notifications_path_check;
alter table public.notifications add constraint notifications_path_check
  check (path ~ '^/(jobs/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/applicants|bookings/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|chats/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|verify-id)$') not valid;
alter table public.notifications validate constraint notifications_path_check;
alter table public.notifications drop constraint notifications_check;
alter table public.notifications add constraint notifications_check check (
  (kind = 'application' and path like '/jobs/%')
  or (kind in ('hire', 'payment', 'cancellation') and path like '/bookings/%')
  or (kind = 'message' and path like '/chats/%')
  or (kind in ('id_document_approved', 'id_document_rejected') and path = '/verify-id')
) not valid;
alter table public.notifications validate constraint notifications_check;

create function public.can_notify_id_document(p_user uuid, p_kind text, p_path text, p_params jsonb)
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select p_kind in ('id_document_approved', 'id_document_rejected')
    and p_path = '/verify-id' and p_params = '{}'::jsonb
    and exists (
      select 1
      from public.current_api_actor() actor
      join lateral (
        select d.status, d.decided_by, d.decided_at from public.id_documents d
        where d.user_id = p_user order by d.created_at desc, d.id desc limit 1
      ) latest on true
      where actor.is_active and actor.admin_level in ('moderator', 'super_admin')
        and latest.decided_by = actor.actor_id
        and latest.status::text = case p_kind when 'id_document_approved' then 'approved' else 'rejected' end
        -- One notice per decision: no replay or spam.
        and not exists (
          select 1 from public.notifications n
          where n.user_id = p_user and n.kind = p_kind and n.created_at >= latest.decided_at
        )
    )
$$;
revoke execute on function public.can_notify_id_document(uuid, text, text, jsonb) from public;
grant execute on function public.can_notify_id_document(uuid, text, text, jsonb) to jeeker_app;

drop policy notifications_api_insert on public.notifications;
create policy notifications_api_insert on public.notifications for insert to jeeker_app
  with check (public.can_notify(user_id, kind, path) or public.can_notify_id_document(user_id, kind, path, params));

-- migrate:down
set local lock_timeout = '5s';

drop policy notifications_api_insert on public.notifications;
create policy notifications_api_insert on public.notifications for insert to jeeker_app
  with check (public.can_notify(user_id, kind, path));
drop function public.can_notify_id_document(uuid, text, text, jsonb);
delete from public.notifications where kind in ('id_document_approved', 'id_document_rejected');
alter table public.notifications drop constraint notifications_check;
alter table public.notifications add constraint notifications_check check (
  (kind = 'application' and path like '/jobs/%')
  or (kind in ('hire', 'payment', 'cancellation') and path like '/bookings/%')
  or (kind = 'message' and path like '/chats/%')
) not valid;
alter table public.notifications validate constraint notifications_check;
alter table public.notifications drop constraint notifications_path_check;
alter table public.notifications add constraint notifications_path_check
  check (path ~ '^/(jobs/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/applicants|bookings/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|chats/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$') not valid;
alter table public.notifications validate constraint notifications_path_check;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('application', 'hire', 'payment', 'message', 'cancellation')) not valid;
alter table public.notifications validate constraint notifications_kind_check;
drop function public.admin_pending_id_document_count();
drop table public.audit_log;
drop function public.guard_audit_log();

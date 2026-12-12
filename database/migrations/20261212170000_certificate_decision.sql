-- migrate:up
set local lock_timeout = '5s';

-- The full list of audited actions, so this change and the job moderation change land in either order.
alter table public.audit_log drop constraint audit_log_check;
alter table public.audit_log add constraint audit_log_check check ((action, target_type) in (
  ('id_document.approve', 'id_document'), ('id_document.reject', 'id_document'),
  ('certificate.approve', 'certificate'), ('certificate.reject', 'certificate'),
  ('job.release', 'job'), ('job.remove', 'job')
)) not valid;
alter table public.audit_log validate constraint audit_log_check;

-- Any active staff member sees how many certificates wait, without reading the rows.
create function public.admin_pending_certificate_count() returns bigint
language sql stable security definer
set search_path = pg_catalog
as $$
  select case when (select is_active and admin_level is not null from public.current_api_actor())
    then (select count(*) from public.certificates where status = 'pending') end
$$;
revoke execute on function public.admin_pending_certificate_count() from public;
grant execute on function public.admin_pending_certificate_count() to jeeker_app;

-- The worker is told about a decision. The job review kinds and path belong to the job moderation change; both lists are kept whole.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('application', 'hire', 'payment', 'message', 'cancellation',
                  'id_document_approved', 'id_document_rejected',
                  'certificate_approved', 'certificate_rejected',
                  'job_released', 'job_removed')) not valid;
alter table public.notifications validate constraint notifications_kind_check;
alter table public.notifications drop constraint notifications_path_check;
alter table public.notifications add constraint notifications_path_check
  check (path ~ '^/(jobs/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(/applicants)?|bookings/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|chats/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|verify-id|certificates)$') not valid;
alter table public.notifications validate constraint notifications_path_check;
alter table public.notifications drop constraint notifications_check;
alter table public.notifications add constraint notifications_check check (
  (kind = 'application' and path like '/jobs/%')
  or (kind in ('hire', 'payment', 'cancellation') and path like '/bookings/%')
  or (kind = 'message' and path like '/chats/%')
  or (kind in ('id_document_approved', 'id_document_rejected') and path = '/verify-id')
  or (kind in ('certificate_approved', 'certificate_rejected') and path = '/certificates')
  or (kind in ('job_released', 'job_removed') and path ~ '^/jobs/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
) not valid;
alter table public.notifications validate constraint notifications_check;

-- The deciding staff member may write only the notice that matches the worker's latest decided
-- certificate, with no text of its own, once per decision.
create function public.can_notify_certificate(p_user uuid, p_kind text, p_path text, p_params jsonb)
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select p_kind in ('certificate_approved', 'certificate_rejected')
    and p_path = '/certificates' and p_params = '{}'::jsonb
    and exists (
      select 1
      from public.current_api_actor() actor
      join lateral (
        select c.status, c.decided_by, c.decided_at from public.certificates c
        where c.worker_id = p_user and c.decided_at is not null
        order by c.decided_at desc, c.id desc limit 1
      ) latest on true
      where actor.is_active and actor.admin_level in ('moderator', 'super_admin')
        and latest.decided_by = actor.actor_id
        and latest.status::text = case p_kind when 'certificate_approved' then 'approved' else 'rejected' end
        -- One notice per decision: no replay or spam.
        and not exists (
          select 1 from public.notifications n
          where n.user_id = p_user and n.kind = p_kind and n.created_at >= latest.decided_at
        )
    )
$$;
revoke execute on function public.can_notify_certificate(uuid, text, text, jsonb) from public;
grant execute on function public.can_notify_certificate(uuid, text, text, jsonb) to jeeker_app;

-- A second permissive policy, so the existing insert policy stays as it is.
create policy notifications_api_insert_certificate on public.notifications for insert to jeeker_app
  with check (public.can_notify_certificate(user_id, kind, path, params));

-- migrate:down
set local lock_timeout = '5s';

drop policy notifications_api_insert_certificate on public.notifications;
drop function public.can_notify_certificate(uuid, text, text, jsonb);
delete from public.notifications where kind in ('certificate_approved', 'certificate_rejected');
alter table public.notifications drop constraint notifications_check;
alter table public.notifications add constraint notifications_check check (
  (kind = 'application' and path like '/jobs/%')
  or (kind in ('hire', 'payment', 'cancellation') and path like '/bookings/%')
  or (kind = 'message' and path like '/chats/%')
  or (kind in ('id_document_approved', 'id_document_rejected') and path = '/verify-id')
) not valid;
alter table public.notifications validate constraint notifications_check;
alter table public.notifications drop constraint notifications_path_check;
alter table public.notifications add constraint notifications_path_check
  check (path ~ '^/(jobs/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/applicants|bookings/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|chats/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|verify-id)$') not valid;
alter table public.notifications validate constraint notifications_path_check;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('application', 'hire', 'payment', 'message', 'cancellation',
                  'id_document_approved', 'id_document_rejected')) not valid;
alter table public.notifications validate constraint notifications_kind_check;
drop function public.admin_pending_certificate_count();
-- Audit rows are append-only, so existing certificate rows stay: the restored list is not validated against them.
alter table public.audit_log drop constraint audit_log_check;
alter table public.audit_log add constraint audit_log_check
  check ((action, target_type) in (('id_document.approve', 'id_document'), ('id_document.reject', 'id_document'))) not valid;

-- migrate:up
set local lock_timeout = '5s';

-- Locking: dbmate runs this in one transaction, so each constraint swap below holds ACCESS EXCLUSIVE on
-- audit_log or notifications until commit. Accepted before launch because both tables are small. On
-- live tables, use a transaction:false migration with NOT VALID, then VALIDATE.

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

-- The deciding staff member may write only the notice that matches one certificate's decision, to
-- its worker, carrying only that certificate's id. The audit entry written first in the same
-- transaction proves the actor made the decision. decided_at is moderator-supplied, so it is not used.
create function public.can_notify_certificate(p_user uuid, p_kind text, p_path text, p_params jsonb)
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select p_kind in ('certificate_approved', 'certificate_rejected')
    and p_path = '/certificates'
    and jsonb_typeof(p_params) = 'object' and p_params ? 'certificateId' and p_params - 'certificateId' = '{}'::jsonb
    and exists (
      select 1
      from public.current_api_actor() actor
      join public.certificates c on c.id::text = p_params->>'certificateId'
      where actor.is_active and actor.admin_level in ('moderator', 'super_admin')
        and c.worker_id = p_user and c.worker_id <> actor.actor_id
        and c.decided_by = actor.actor_id
        and c.status::text = case p_kind when 'certificate_approved' then 'approved' else 'rejected' end
        -- The actor's own audit row for this outcome, written in this decision (within 5 minutes).
        and exists (
          select 1 from public.audit_log l
          where l.actor_id = actor.actor_id and l.target_type = 'certificate' and l.target_id = c.id
            and l.action = case p_kind when 'certificate_approved' then 'certificate.approve' else 'certificate.reject' end
            and l.created_at > statement_timestamp() - interval '5 minutes'
        )
        -- Once per decision is enforced by notifications_one_certificate_decision.
    )
$$;
revoke execute on function public.can_notify_certificate(uuid, text, text, jsonb) from public;
grant execute on function public.can_notify_certificate(uuid, text, text, jsonb) to jeeker_app;

-- One notice per certificate decision, race-proof. The API's insert is "on conflict do nothing", so a
-- duplicate is treated as already notified. A later certificate for the same worker has its own id.
create unique index notifications_one_certificate_decision
  on public.notifications (user_id, kind, (params->>'certificateId'))
  where kind in ('certificate_approved', 'certificate_rejected');

-- A second permissive policy, so the existing insert policy stays as it is.
create policy notifications_api_insert_certificate on public.notifications for insert to jeeker_app
  with check (public.can_notify_certificate(user_id, kind, path, params));

-- migrate:down
set local lock_timeout = '5s';

drop policy notifications_api_insert_certificate on public.notifications;
drop index public.notifications_one_certificate_decision;
drop function public.can_notify_certificate(uuid, text, text, jsonb);
delete from public.notifications where kind in ('certificate_approved', 'certificate_rejected');
-- Restore #66's lists, keeping the job review kinds and path so job notices never block a rollback.
alter table public.notifications drop constraint notifications_check;
alter table public.notifications add constraint notifications_check check (
  (kind = 'application' and path like '/jobs/%')
  or (kind in ('hire', 'payment', 'cancellation') and path like '/bookings/%')
  or (kind = 'message' and path like '/chats/%')
  or (kind in ('id_document_approved', 'id_document_rejected') and path = '/verify-id')
  or (kind in ('job_released', 'job_removed') and path ~ '^/jobs/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
) not valid;
alter table public.notifications validate constraint notifications_check;
alter table public.notifications drop constraint notifications_path_check;
alter table public.notifications add constraint notifications_path_check
  check (path ~ '^/(jobs/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(/applicants)?|bookings/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|chats/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|verify-id)$') not valid;
alter table public.notifications validate constraint notifications_path_check;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('application', 'hire', 'payment', 'message', 'cancellation',
                  'id_document_approved', 'id_document_rejected',
                  'job_released', 'job_removed')) not valid;
alter table public.notifications validate constraint notifications_kind_check;
drop function public.admin_pending_certificate_count();
-- Audit rows are append-only, so existing certificate rows stay: the restored list is not validated against them.
alter table public.audit_log drop constraint audit_log_check;
alter table public.audit_log add constraint audit_log_check
  check ((action, target_type) in (('id_document.approve', 'id_document'), ('id_document.reject', 'id_document'))) not valid;

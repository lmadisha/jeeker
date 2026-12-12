-- migrate:up
set local lock_timeout = '5s';

-- The full list of audited actions, so this change and the certificate decision change land in either order.
-- The insert policy already needs an active moderator or super admin acting as themselves for any action.
alter table public.audit_log drop constraint audit_log_check;
alter table public.audit_log add constraint audit_log_check check ((action, target_type) in (
  ('id_document.approve', 'id_document'), ('id_document.reject', 'id_document'),
  ('certificate.approve', 'certificate'), ('certificate.reject', 'certificate'),
  ('job.release', 'job'), ('job.remove', 'job')
)) not valid;
alter table public.audit_log validate constraint audit_log_check;

-- Did the signed-in moderator or super admin already make this job decision? A moderator cannot read
-- the audit log, so this answers only for the caller's own entries. It lets a retry on another
-- instance succeed. Release is job.release and removal is job.remove.
create function public.job_decided_by_actor(p_job uuid, p_action text) returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select p_action in ('job.release', 'job.remove') and exists (
    select 1
    from public.current_api_actor() actor
    join public.audit_log l on l.actor_id = actor.actor_id
    where actor.is_active and actor.admin_level in ('moderator', 'super_admin')
      and l.target_type = 'job' and l.target_id = p_job and l.action = p_action
  )
$$;
revoke execute on function public.job_decided_by_actor(uuid, text) from public;
grant execute on function public.job_decided_by_actor(uuid, text) to jeeker_app;

-- The client is told about a decision on their job (the full lists, including the certificate kinds).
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

-- The deciding staff member may write only the notice that matches the job's decision, to the job's
-- client, with at most the job title as text, once per decision. The audit entry written first in the
-- same transaction proves the actor made the decision.
create function public.can_notify_job_review(p_user uuid, p_kind text, p_path text, p_params jsonb)
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select p_kind in ('job_released', 'job_removed')
    and exists (
      select 1
      from public.current_api_actor() actor
      join public.jobs j
        on j.id = (regexp_match(p_path, '^/jobs/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$'))[1]::uuid
      where actor.is_active and actor.admin_level in ('moderator', 'super_admin')
        and j.client_id = p_user and j.client_id <> actor.actor_id
        and j.status::text = case p_kind when 'job_released' then 'open' else 'cancelled' end
        and (p_params = '{}'::jsonb or p_params = jsonb_build_object('job_title', j.title))
        and exists (
          select 1 from public.audit_log l
          where l.actor_id = actor.actor_id and l.target_type = 'job' and l.target_id = j.id
            and l.action = case p_kind when 'job_released' then 'job.release' else 'job.remove' end
        )
        -- One notice per decision: no replay or spam.
        and not exists (
          select 1 from public.notifications n
          where n.user_id = p_user and n.kind = p_kind and n.path = p_path
        )
    )
$$;
revoke execute on function public.can_notify_job_review(uuid, text, text, jsonb) from public;
grant execute on function public.can_notify_job_review(uuid, text, text, jsonb) to jeeker_app;

-- A further permissive policy, so the existing insert policies stay as they are.
create policy notifications_api_insert_job_review on public.notifications for insert to jeeker_app
  with check (public.can_notify_job_review(user_id, kind, path, params));

-- migrate:down
set local lock_timeout = '5s';

drop policy notifications_api_insert_job_review on public.notifications;
drop function public.can_notify_job_review(uuid, text, text, jsonb);
delete from public.notifications where kind in ('job_released', 'job_removed');
alter table public.notifications drop constraint notifications_check;
alter table public.notifications add constraint notifications_check check (
  (kind = 'application' and path like '/jobs/%')
  or (kind in ('hire', 'payment', 'cancellation') and path like '/bookings/%')
  or (kind = 'message' and path like '/chats/%')
  or (kind in ('id_document_approved', 'id_document_rejected') and path = '/verify-id')
  or (kind in ('certificate_approved', 'certificate_rejected') and path = '/certificates')
) not valid;
alter table public.notifications validate constraint notifications_check;
alter table public.notifications drop constraint notifications_path_check;
alter table public.notifications add constraint notifications_path_check
  check (path ~ '^/(jobs/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/applicants|bookings/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|chats/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|verify-id|certificates)$') not valid;
alter table public.notifications validate constraint notifications_path_check;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('application', 'hire', 'payment', 'message', 'cancellation',
                  'id_document_approved', 'id_document_rejected',
                  'certificate_approved', 'certificate_rejected')) not valid;
alter table public.notifications validate constraint notifications_kind_check;
drop function public.job_decided_by_actor(uuid, text);
-- Back to the ID document list. NOT VALID and never validated: the audit log is append-only, so any
-- job.release or job.remove entries already written stay, and only new rows are checked.
alter table public.audit_log drop constraint audit_log_check;
alter table public.audit_log add constraint audit_log_check
  check ((action, target_type) in (('id_document.approve', 'id_document'), ('id_document.reject', 'id_document'))) not valid;

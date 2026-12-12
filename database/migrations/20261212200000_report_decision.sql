-- migrate:up
set local lock_timeout = '5s';

-- The new enum values are not used in this migration (only inside plpgsql bodies, which are
-- resolved when they run), so no separate non-transactional migration is needed.
alter type public.report_status add value if not exists 'actioned';
alter type public.report_status add value if not exists 'dismissed';

alter table public.reports
  add column decided_by uuid references public.users (id),
  add column decided_at timestamptz,
  add column decision_note text check (char_length(decision_note) <= 500),
  add check ((decided_by is null) = (decided_at is null));

-- A moderator or super admin actions or dismisses an open report. Own records are refused: a report
-- they filed, a report about them, or a report about a job they posted. The audit row is written here,
-- in the same transaction, as the caller. A repeat of the caller's own earlier decision with the same
-- outcome changes and records nothing. Errors: 42501 not allowed, JK001 own record, P0002 no such
-- report, JK003 already decided, 22023 bad decision or note.
create function public.decide_report(p_report uuid, p_decision text, p_note text) returns text
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  actor record;
  current_actor record;
  r record;
  outcome text;
  note text := nullif(btrim(p_note), '');
begin
  select * into actor from public.current_api_actor();
  if not coalesce(actor.is_active and actor.admin_level in ('moderator', 'super_admin'), false) then
    raise exception 'Only a moderator or super admin can decide a report' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('action', 'dismiss') or char_length(note) > 500 then
    raise exception 'Bad decision or note' using errcode = '22023';
  end if;
  outcome := case p_decision when 'action' then 'actioned' else 'dismissed' end;
  select id, reporter_id, target_user_id, target_job_id, status::text as status, decided_by
    into r from public.reports where id = p_report for update;
  if not found then
    raise exception 'No such report' using errcode = 'P0002';
  end if;
  -- The actor may have been demoted or suspended while this call waited.
  select admin_level, suspended_at into current_actor from public.users where id = actor.actor_id for share;
  if coalesce(current_actor.admin_level::text, '') not in ('moderator', 'super_admin')
     or current_actor.suspended_at is not null then
    raise exception 'Only a moderator or super admin can decide a report' using errcode = '42501';
  end if;
  if r.reporter_id = actor.actor_id or r.target_user_id is not distinct from actor.actor_id or exists (
    select 1 from public.jobs j where j.id = r.target_job_id and j.client_id = actor.actor_id
  ) then
    raise exception 'You cannot decide a report that involves you' using errcode = 'JK001';
  end if;
  if r.status <> 'open' then
    if r.status = outcome and r.decided_by = actor.actor_id then
      return outcome;
    end if;
    raise exception 'This report was already decided' using errcode = 'JK003';
  end if;
  update public.reports
     set status = outcome::public.report_status, decided_by = actor.actor_id,
         decided_at = statement_timestamp(), decision_note = note
   where id = p_report;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (actor.actor_id, 'report.' || p_decision, 'report', p_report,
          case when note is null then '{}'::jsonb else jsonb_build_object('reason', note) end);
  return outcome;
end
$$;
revoke execute on function public.decide_report(uuid, text, text) from public;
grant execute on function public.decide_report(uuid, text, text) to jeeker_app;

-- The moderation queue (A-06): the 100 oldest open reports, without the caller's own records, with the
-- reporter's and target's first names and how many open reports the same target has. Nothing else
-- about the people leaves the database. Null for anyone but an active moderator or super admin.
create function public.admin_open_reports() returns table (
  id uuid, reason public.report_reason, details text, created_at timestamptz,
  reporter_first_name text, target_user_id uuid, target_user_first_name text,
  target_job_id uuid, target_job_title text, open_for_target bigint
)
language sql stable security definer
set search_path = pg_catalog
as $$
  select q.id, q.reason, q.details, q.created_at, ru.first_name, q.target_user_id, tu.first_name,
         q.target_job_id, j.title, q.open_for_target
  from (
    select r.*, count(*) over (partition by r.target_user_id, r.target_job_id) as open_for_target
    from public.reports r where r.status = 'open'
  ) q
  cross join public.current_api_actor() a
  join public.users ru on ru.id = q.reporter_id
  left join public.users tu on tu.id = q.target_user_id
  left join public.jobs j on j.id = q.target_job_id
  where a.is_active and a.admin_level in ('moderator', 'super_admin')
    and q.reporter_id <> a.actor_id
    and q.target_user_id is distinct from a.actor_id
    and j.client_id is distinct from a.actor_id
  order by q.created_at, q.id
  limit 100
$$;
create index reports_open_idx on public.reports (created_at, id) where status = 'open';

revoke execute on function public.admin_open_reports() from public;
grant execute on function public.admin_open_reports() to jeeker_app;

-- migrate:down
set local lock_timeout = '5s';

drop index public.reports_open_idx;
drop function public.admin_open_reports();
drop function public.decide_report(uuid, text, text);
-- Enum values cannot be dropped, so actioned and dismissed stay. Decided reports go back to closed;
-- the outcome (action or dismiss), the decider and the note are kept in the audit rows.
update public.reports set status = 'closed' where status::text in ('actioned', 'dismissed');
alter table public.reports
  drop column decision_note, drop column decided_at, drop column decided_by;

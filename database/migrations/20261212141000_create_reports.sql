-- migrate:up
create type public.report_reason as enum (
  'harassment', 'scam_or_fraud', 'unsafe', 'inappropriate_content', 'no_show', 'other'
);
create type public.report_status as enum ('open', 'closed');

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.users (id),
  target_user_id uuid references public.users (id),
  target_job_id uuid references public.jobs (id),
  reason public.report_reason not null,
  details text check (char_length(details) <= 500),
  status public.report_status not null default 'open',
  created_at timestamptz not null default now(),
  check (num_nonnulls(target_user_id, target_job_id) = 1),
  check (target_user_id <> reporter_id)
);

create unique index reports_one_open_per_target
  on public.reports (reporter_id, target_user_id, target_job_id) nulls not distinct
  where status = 'open';
create index reports_reporter_idx on public.reports (reporter_id);
create index reports_target_user_idx on public.reports (target_user_id) where target_user_id is not null;
create index reports_target_job_idx on public.reports (target_job_id) where target_job_id is not null;

-- A job can still be reported after it leaves Browse. Return only whether it
-- belongs to the current actor, or null if it does not exist.
create function public.report_job_is_own(p_job_id uuid) returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select j.client_id = a.actor_id
  from public.jobs j cross join public.current_api_actor() a
  where j.id = p_job_id and a.is_active
$$;
revoke execute on function public.report_job_is_own(uuid) from public;
grant execute on function public.report_job_is_own(uuid) to jeeker_app;

alter table public.reports enable row level security;
grant select on public.reports to jeeker_app;
grant insert (reporter_id, target_user_id, target_job_id, reason, details) on public.reports to jeeker_app;

create policy reports_actor_select on public.reports for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where a.actor_id = reports.reporter_id or (a.is_active and a.admin_level is not null)
  ));

create policy reports_actor_insert on public.reports for insert to jeeker_app
  with check (
    exists (
      select 1 from public.current_api_actor() a
      where a.is_active and a.actor_id = reports.reporter_id
    )
    and (target_job_id is null or public.report_job_is_own(target_job_id) is false)
  );

-- migrate:down
drop table public.reports;
drop function public.report_job_is_own(uuid);
drop type public.report_status;
drop type public.report_reason;

-- migrate:up

create table messages (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references applications (id) on delete cascade,
  sender_id       uuid not null references users (id),
  body            text not null check (length(body) between 1 and 2000),
  created_at      timestamptz not null default now()
);

create index messages_thread on messages (application_id, created_at, id);
create index applications_worker on public.applications (worker_id);
create index jobs_client on public.jobs (client_id);
revoke all on messages from public, jeeker_app, jeeker_readonly;
grant select, insert on messages to jeeker_app;
alter table messages enable row level security;

-- Project only chat metadata so a worker keeps their thread and job label when
-- job RLS hides a job that is no longer open or never had a funded booking.
create function public.chat_thread(p_application_id uuid)
returns table (
  application_id uuid, applied_at timestamptz, job_id uuid, title text,
  other_id uuid, is_client boolean, writable boolean
)
language sql stable security definer
set search_path = pg_catalog
as $$
  select a.id, a.created_at, j.id, j.title,
         case when actor.actor_id = j.client_id then a.worker_id else j.client_id end,
         actor.actor_id = j.client_id, a.status in ('pending', 'hired')
  from public.applications a
  join public.jobs j on j.id = a.job_id
  cross join public.current_api_actor() actor
  where a.id = p_application_id
    and actor.is_active and actor.actor_id in (a.worker_id, j.client_id)
$$;
revoke execute on function public.chat_thread(uuid) from public, jeeker_readonly;
grant execute on function public.chat_thread(uuid) to jeeker_app;

create function public.chat_threads()
returns table (
  application_id uuid, applied_at timestamptz, job_id uuid, title text,
  other_id uuid, is_client boolean, writable boolean
)
language sql stable security definer
set search_path = pg_catalog
as $$
  select a.id, a.created_at, j.id, j.title,
         case when actor.actor_id = j.client_id then a.worker_id else j.client_id end,
         actor.actor_id = j.client_id, a.status in ('pending', 'hired')
  from public.current_api_actor() actor
  join public.applications a on a.worker_id = actor.actor_id
  join public.jobs j on j.id = a.job_id
  where actor.is_active
  union all
  select a.id, a.created_at, j.id, j.title, a.worker_id, true, a.status in ('pending', 'hired')
  from public.current_api_actor() actor
  join public.jobs j on j.client_id = actor.actor_id
  join public.applications a on a.job_id = j.id
  where actor.is_active
$$;
revoke execute on function public.chat_threads() from public, jeeker_readonly;
grant execute on function public.chat_threads() to jeeker_app;

create policy messages_api_select on messages for select to jeeker_app
  using (
    (select is_system from public.current_api_actor())
    or exists (select 1 from public.chat_thread(messages.application_id))
  );

create policy messages_api_insert on messages for insert to jeeker_app
  with check (
    sender_id = (select actor_id from public.current_api_actor())
    and exists (select 1 from public.chat_thread(messages.application_id) thread where thread.writable)
  );

-- migrate:down

drop index public.jobs_client;
drop index public.applications_worker;
drop table messages;
drop function public.chat_threads();
drop function public.chat_thread(uuid);

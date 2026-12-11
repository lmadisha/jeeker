-- migrate:up

create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id) on delete cascade,
  kind        text not null check (kind in ('application', 'hire', 'payment', 'message')),
  -- The app route a tap opens. Only the three screens a notification may open, so a row can never point elsewhere.
  path        text not null check (path ~ '^/(jobs/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/applicants|bookings/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|chats/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$'),
  -- Fills the text, for example {"job_title": "..."}. Never a phone, an address or a message body.
  params      jsonb not null default '{}' check (jsonb_typeof(params) = 'object' and pg_column_size(params) < 1024),
  read_at     timestamptz,
  created_at  timestamptz not null default now(),
  check (
    (kind = 'application' and path like '/jobs/%')
    or (kind in ('hire', 'payment') and path like '/bookings/%')
    or (kind = 'message' and path like '/chats/%')
  )
);

create index notifications_user_created on public.notifications (user_id, created_at desc, id desc);
create index notifications_unread on public.notifications (user_id) where read_at is null;
-- One unread chat notification per person and thread: a burst of messages is one list entry and one push.
create unique index notifications_unread_message on public.notifications (user_id, path)
  where kind = 'message' and read_at is null;

revoke all on public.notifications from public, jeeker_app, jeeker_readonly;
grant select, insert on public.notifications to jeeker_app;
grant update (read_at) on public.notifications to jeeker_app;
grant insert on public.notifications to jeeker_system;
alter table public.notifications enable row level security;

-- Applying and hiring run as the person acting, so the row is for the other party. The actor may write
-- only the notice its own event produces, for a thread that is still open (application pending or hired):
--   message:     path /chats/<application>, either party to the other
--   application: the worker tells the job's client, path /jobs/<job>/applicants
--   hire:        the client tells the worker, path /bookings/<a booking for that application>
-- 'payment' is never allowed here: it is written by the payment webhook as jeeker_system.
create function public.can_notify(p_user uuid, p_kind text, p_path text)
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select
    (p_kind = 'message' and exists (
      select 1
      from public.current_api_actor() actor
      join public.applications a
        on a.id = (regexp_match(p_path, '^/chats/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$'))[1]::uuid
      join public.jobs j on j.id = a.job_id
      where actor.is_active and a.status in ('pending', 'hired')
        and ((actor.actor_id = a.worker_id and p_user = j.client_id)
          or (actor.actor_id = j.client_id and p_user = a.worker_id))
    ))
    or (p_kind = 'application' and exists (
      select 1
      from public.current_api_actor() actor
      join public.jobs j
        on j.id = (regexp_match(p_path, '^/jobs/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/applicants$'))[1]::uuid
      join public.applications a on a.job_id = j.id and a.worker_id = actor.actor_id
      where actor.is_active and a.status in ('pending', 'hired') and p_user = j.client_id
    ))
    or (p_kind = 'hire' and exists (
      select 1
      from public.current_api_actor() actor
      join public.bookings b
        on b.id = (regexp_match(p_path, '^/bookings/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$'))[1]::uuid
      join public.applications a on a.id = b.application_id
      where actor.is_active and a.status in ('pending', 'hired')
        and actor.actor_id = b.client_id and p_user = b.worker_id
    ))
$$;
revoke execute on function public.can_notify(uuid, text, text) from public, jeeker_readonly;
grant execute on function public.can_notify(uuid, text, text) to jeeker_app;

-- A user reads and marks read only their own rows. The actor lookup is an init plan, not a per-row call.
create policy notifications_api_select on public.notifications for select to jeeker_app
  using (user_id = (select actor_id from public.current_api_actor()));

create policy notifications_api_update on public.notifications for update to jeeker_app
  using (user_id = (select actor_id from public.current_api_actor())
         and (select is_active from public.current_api_actor()))
  with check (user_id = (select actor_id from public.current_api_actor())
              and (select is_active from public.current_api_actor()));

create policy notifications_api_insert on public.notifications for insert to jeeker_app
  with check (public.can_notify(user_id, kind, path));

-- The payment webhook has no signed-in user and tells both sides in the funding transaction.
create policy notifications_system_insert on public.notifications for insert to jeeker_system
  with check (true);

-- migrate:down

drop table public.notifications;
drop function public.can_notify(uuid, text, text);

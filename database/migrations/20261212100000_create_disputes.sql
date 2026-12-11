-- migrate:up
create type public.dispute_status as enum ('open', 'resolved');
create type public.dispute_decision as enum ('release', 'refund', 'split');

create table public.disputes (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id),
  raised_by uuid not null references public.users (id),
  reason text not null check (length(btrim(reason)) between 10 and 1000),
  evidence jsonb not null default '[]' check (case
    when jsonb_typeof(evidence) = 'array' then jsonb_array_length(evidence) <= 5
      and not jsonb_path_exists(evidence,
        '$[*] ? (@.type() != "string" || !(@ like_regex "^.{0,150}.{0,150}$" flag "s"))')
    else false
  end),
  status public.dispute_status not null default 'open',
  decision public.dispute_decision,
  client_refund_cents bigint,
  worker_payout_cents bigint,
  decided_by uuid references public.users (id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.disputes enable row level security;
grant select on public.disputes to jeeker_app, jeeker_system;
grant insert (booking_id, raised_by, reason, evidence) on public.disputes to jeeker_app;

create policy disputes_party_select on public.disputes for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    where (a.is_active and a.admin_level is not null) or exists (
      select 1 from public.bookings b where b.id = disputes.booking_id
        and a.actor_id in (b.client_id, b.worker_id)
    )
  ));

create policy disputes_system_select on public.disputes for select to jeeker_system
  using (true);

create policy disputes_party_insert on public.disputes for insert to jeeker_app
  with check (exists (
    select 1 from public.current_api_actor() a
    join public.bookings b on b.id = disputes.booking_id
    where a.is_active and a.actor_id = disputes.raised_by
      and a.actor_id in (b.client_id, b.worker_id)
      and b.status in ('funded', 'marked_done')
  ));

-- The existing booking guard also applies here. UPDATE takes the same row lock
-- as release_booking and rechecks the state if release wins the lock.
create function public.freeze_disputed_booking() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  update public.bookings set status = 'disputed'
  where id = new.booking_id and status in ('funded', 'marked_done');
  if not found then
    raise exception 'booking cannot be disputed' using errcode = '42501';
  end if;
  return new;
end
$$;
revoke execute on function public.freeze_disputed_booking() from public;

create trigger disputes_freeze_booking after insert on public.disputes
  for each row execute function public.freeze_disputed_booking();

-- Only a dispute row may move a booking to disputed.
create or replace function public.guard_booking_update() returns trigger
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

  if (new.expires_at, new.funded_at, new.review_window_ends_at)
    is distinct from (old.expires_at, old.funded_at, old.review_window_ends_at) then
    raise exception 'booking deadlines and funding require the system role' using errcode = '42501';
  end if;

  if actor.actor_id = old.worker_id and old.status = 'funded' and new.status = 'marked_done'
    and new.marked_done_at = now() and new.marked_done_at is distinct from old.marked_done_at
    and exists (select 1 from public.jobs j where j.id = old.job_id and j.starts_at <= now()) then
    new.auto_release_at := new.marked_done_at + make_interval(hours => public.booking_auto_release_hours());
    return new;
  end if;

  if new.auto_release_at is distinct from old.auto_release_at then
    raise exception 'booking deadlines and funding require the system role' using errcode = '42501';
  end if;

  if new.marked_done_at is not distinct from old.marked_done_at and (
    new.status = old.status
    or (actor.actor_id in (old.client_id, old.worker_id)
      and old.status in ('funded', 'marked_done') and new.status = 'disputed'
      and exists (select 1 from public.disputes d where d.booking_id = old.id))
  ) then
    return new;
  end if;

  raise exception 'booking transition is not allowed for this actor' using errcode = '42501';
end
$$;

-- migrate:down
create or replace function public.guard_booking_update() returns trigger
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

  if (new.expires_at, new.funded_at, new.review_window_ends_at)
    is distinct from (old.expires_at, old.funded_at, old.review_window_ends_at) then
    raise exception 'booking deadlines and funding require the system role' using errcode = '42501';
  end if;

  if actor.actor_id = old.worker_id and old.status = 'funded' and new.status = 'marked_done'
    and new.marked_done_at = now() and new.marked_done_at is distinct from old.marked_done_at
    and exists (select 1 from public.jobs j where j.id = old.job_id and j.starts_at <= now()) then
    new.auto_release_at := new.marked_done_at + make_interval(hours => public.booking_auto_release_hours());
    return new;
  end if;

  if new.auto_release_at is distinct from old.auto_release_at then
    raise exception 'booking deadlines and funding require the system role' using errcode = '42501';
  end if;

  if new.marked_done_at is not distinct from old.marked_done_at and (
    new.status = old.status
    or (actor.actor_id in (old.client_id, old.worker_id)
      and old.status in ('funded', 'marked_done') and new.status = 'disputed')
  ) then
    return new;
  end if;

  raise exception 'booking transition is not allowed for this actor' using errcode = '42501';
end
$$;

drop table public.disputes;
drop function public.freeze_disputed_booking();
drop type public.dispute_decision;
drop type public.dispute_status;

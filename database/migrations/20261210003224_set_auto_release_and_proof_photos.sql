-- migrate:up
-- Keep this in sync with AUTO_RELEASE_HOURS in packages/shared/src/constants.ts.
alter table public.money_config
  add column auto_release_hours integer not null default 48 check (auto_release_hours > 0);

-- Keep the booking guard an invoker. Only this lookup needs access to money_config.
create function public.booking_auto_release_hours() returns integer
language sql stable security definer
set search_path = pg_catalog
as $$
  select auto_release_hours from public.money_config;
$$;
revoke execute on function public.booking_auto_release_hours() from public;
grant execute on function public.booking_auto_release_hours() to jeeker_app;

create or replace function public.guard_booking_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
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

create table public.booking_proof_photos (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings on delete restrict,
  uploaded_by uuid not null references public.users,
  object_path text not null unique,
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  -- Keep this in sync with PROFILE_PHOTO_MAX_BYTES in packages/shared/src/constants.ts.
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 4194304),
  created_at timestamptz not null default now()
);
create index booking_proof_photos_booking_id on public.booking_proof_photos (booking_id);
alter table public.booking_proof_photos enable row level security;
grant select, insert on public.booking_proof_photos to jeeker_app;

create policy booking_proof_photos_select on public.booking_proof_photos for select to jeeker_app
  using (exists (
    select 1 from public.current_api_actor() a
    join public.bookings b on a.actor_id in (b.client_id, b.worker_id)
    where b.id = booking_id and a.is_active
  ));

create policy booking_proof_photos_insert on public.booking_proof_photos for insert to jeeker_app
  with check (exists (
    select 1 from public.current_api_actor() a
    join public.bookings b on b.worker_id = a.actor_id
    where b.id = booking_id and b.status = 'funded' and a.is_active and a.actor_id = uploaded_by
  ));

create function public.guard_booking_proof_photo_insert() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  -- Lock the parent before counting. Mark-done and other inserts take the same lock.
  perform 1 from public.bookings
  where id = new.booking_id and status = 'funded' and worker_id = new.uploaded_by
    and (current_user <> 'jeeker_app' or worker_id = (select actor_id from public.current_api_actor()))
  for update;
  if not found then
    raise exception 'proof requires the worker on a funded booking' using errcode = '42501';
  end if;

  -- Keep this in sync with PROOF_PHOTO_MAX_COUNT in packages/shared/src/constants.ts.
  if (select count(*) from public.booking_proof_photos where booking_id = new.booking_id) >= 5 then
    raise exception 'booking proof photo limit reached'
      using errcode = '23514', constraint = 'booking_proof_photos_limit';
  end if;
  -- Version the parent so a concurrent repeatable-read insert must retry.
  update public.bookings set status = status where id = new.booking_id;
  return new;
end
$$;
revoke execute on function public.guard_booking_proof_photo_insert() from public;
create trigger booking_proof_photos_guard_insert before insert on public.booking_proof_photos
  for each row execute function public.guard_booking_proof_photo_insert();

-- migrate:down
drop table public.booking_proof_photos;
drop function public.guard_booking_proof_photo_insert();
create or replace function public.guard_booking_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
declare
  actor record;
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;

  select * into actor from public.current_api_actor();

  if (new.expires_at, new.funded_at, new.auto_release_at, new.review_window_ends_at)
    is distinct from (old.expires_at, old.funded_at, old.auto_release_at, old.review_window_ends_at) then
    raise exception 'booking deadlines and funding require the system role' using errcode = '42501';
  end if;

  if actor.actor_id = old.worker_id and old.status = 'funded' and new.status = 'marked_done'
    and new.marked_done_at = now() and new.marked_done_at is distinct from old.marked_done_at
    and exists (select 1 from public.jobs j where j.id = old.job_id and j.starts_at <= now()) then
    return new;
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

drop function public.booking_auto_release_hours();
alter table public.money_config drop column auto_release_hours;

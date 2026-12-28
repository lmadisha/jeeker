-- migrate:up
-- Any signed-in person's request could read where a job is and where a worker lives, and distances measured from the
-- exact points gave both away after a few dozen requests (#286, #287, #404). From here other people get a point on a
-- grid of 0.01 degrees, about 1 km, and the exact place only through the two functions below.

drop index public.jobs_open_location;
drop index public.offerings_location;

-- PostGIS lets everyone read its statistics about a column, and with a few jobs in one suburb they give each place
-- away to about 50 m. So none are kept for the exact columns. Naming the type again removes those from before.
alter table public.jobs
  alter column location type public.geography(Point, 4326), alter column location set statistics 0;
alter table public.offerings
  alter column base_location type public.geography(Point, 4326), alter column base_location set statistics 0;

-- The API measures from these points. They follow the exact ones by themselves.
alter table public.jobs add column public_location public.geography(Point, 4326) not null
  generated always as (public.st_snaptogrid(location::public.geometry, 0.01)::public.geography) stored;
alter table public.offerings add column public_base_location public.geography(Point, 4326) not null
  generated always as (public.st_snaptogrid(base_location::public.geometry, 0.01)::public.geography) stored;

create index jobs_open_location on public.jobs using gist (public_location) where status = 'open';
create index offerings_location on public.offerings using gist (public_base_location) where is_active;

-- Everything except jobs.address, jobs.location and offerings.base_location. A new column stays closed until it is added here.
revoke select on public.jobs, public.offerings from jeeker_app;
grant select (
  id, client_id, category_id, title, description, starts_at, country, price_cents, currency, workers_needed,
  applicant_cap, accepting_applications, status, created_at, area, public_location
) on public.jobs to jeeker_app;
-- xmax is no data: with it an upsert can tell a new offering from a changed one.
grant select (
  id, worker_id, category_id, rate_cents, currency, max_distance_km, availability, is_active, jobs_completed,
  rating_avg, cancellations, created_at, public_base_location, xmax
) on public.offerings to jeeker_app;

-- The client who posted the job, and the worker while a paid booking for it runs. Nobody else, staff included.
-- With "rows" the planner knows how many rows to expect. Otherwise it assumes 1,000 and then prices a query with one
-- job so high that PostgreSQL compiles it first.
create function public.job_private_location(p_job_id uuid) returns table (address text, location public.geography)
language sql stable security definer rows 1 set search_path = pg_catalog, pg_temp as $$
  select j.address, j.location
  from public.jobs j cross join public.current_api_actor() a
  where j.id = p_job_id and (
    j.client_id = a.actor_id
    or (a.is_active and exists (
      select from public.bookings b
      where b.job_id = j.id and b.worker_id = a.actor_id
        and b.funded_at is not null and b.status in ('funded', 'marked_done', 'disputed')
    ))
  )
$$;

-- A worker reads only their own bases, so there is nothing to ask for.
create function public.own_offering_bases() returns table (offering_id uuid, base_location public.geography)
language sql stable security definer rows 10 set search_path = pg_catalog, pg_temp as $$
  select o.id, o.base_location from public.offerings o
  where o.worker_id = (select actor_id from public.current_api_actor())
$$;

revoke execute on function public.job_private_location(uuid), public.own_offering_bases() from public;
grant execute on function public.job_private_location(uuid), public.own_offering_bases() to jeeker_app;

-- The same function with public_location left out of the comparison: a generated column is still empty in this trigger.
create or replace function public.guard_job_update() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  actor record;
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;

  select * into actor from public.current_api_actor();

  -- Staff change the status and nothing else: release or remove a held job, or remove an open job
  -- without a live booking.
  if actor.admin_level in ('moderator', 'super_admin')
    and (to_jsonb(new) - 'status' - 'public_location') = (to_jsonb(old) - 'status' - 'public_location')
    and (
      (old.status = 'in_review' and new.status in ('open', 'cancelled'))
      or (old.status = 'open' and new.status = 'cancelled' and not exists (
        select 1 from public.bookings b where b.job_id = old.id and b.status not in ('cancelled', 'refunded')
      ))
    ) then
    return new;
  end if;

  if actor.actor_id = old.client_id and (
    new.status = old.status or (old.status = 'open' and new.status = 'cancelled')
  ) then
    return new;
  end if;

  raise exception 'job update is not allowed for this actor' using errcode = '42501';
end
$$;

-- Only the client may name a place in an update, also an unchanged one. Otherwise the comparison above would tell
-- staff whether a guessed address is the right one.
create function public.guard_job_place() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if current_user = 'jeeker_app' and old.client_id is distinct from (select actor_id from public.current_api_actor()) then
    raise exception 'job update is not allowed for this actor' using errcode = '42501';
  end if;
  return new;
end
$$;
revoke execute on function public.guard_job_place() from public;
create trigger jobs_guard_place before update of address, location on public.jobs
  for each row execute function public.guard_job_place();

-- migrate:down
drop trigger jobs_guard_place on public.jobs;
drop function public.guard_job_place();

create or replace function public.guard_job_update() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  actor record;
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;

  select * into actor from public.current_api_actor();

  -- Staff change the status and nothing else: release or remove a held job, or remove an open job
  -- without a live booking.
  if actor.admin_level in ('moderator', 'super_admin')
    and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status')
    and (
      (old.status = 'in_review' and new.status in ('open', 'cancelled'))
      or (old.status = 'open' and new.status = 'cancelled' and not exists (
        select 1 from public.bookings b where b.job_id = old.id and b.status not in ('cancelled', 'refunded')
      ))
    ) then
    return new;
  end if;

  if actor.actor_id = old.client_id and (
    new.status = old.status or (old.status = 'open' and new.status = 'cancelled')
  ) then
    return new;
  end if;

  raise exception 'job update is not allowed for this actor' using errcode = '42501';
end
$$;

drop function public.own_offering_bases();
drop function public.job_private_location(uuid);

-- Taking back SELECT on a table also takes back the grants on its columns.
revoke select on public.jobs, public.offerings from jeeker_app;
grant select on public.jobs, public.offerings to jeeker_app;

alter table public.offerings drop column public_base_location, alter column base_location set statistics -1;
alter table public.jobs drop column public_location, alter column location set statistics -1;
create index offerings_location on public.offerings using gist (base_location) where is_active;
create index jobs_open_location on public.jobs using gist (location) where status = 'open';

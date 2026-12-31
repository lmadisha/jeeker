-- migrate:up
set local lock_timeout = '5s';

-- A limit below the number of workers could never fill the job. This stands first so that `jobs` is
-- locked before `applications`, as when somebody applies or a client cancels: no deadlock with them.
alter table public.jobs add constraint jobs_applicant_cap_covers_workers check (applicant_cap >= workers_needed);

-- Has the job reached the limit that its client set? Only a function sees every application: a worker's
-- own rights show them only their own. `p_inserted`: a new application is in the count already, and it
-- may be the one that takes the last place.
create function public.job_is_full(p_job_id uuid, p_inserted boolean default false) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select j.applicant_cap is not null and j.applicant_cap <= (
    select count(*) - p_inserted::integer from public.applications a
    where a.job_id = j.id and a.status <> 'withdrawn'
  )
  from public.jobs j where j.id = p_job_id
$$;
revoke execute on function public.job_is_full(uuid, boolean) from public;
grant execute on function public.job_is_full(uuid, boolean) to jeeker_app;

-- Applications to one job take turns at this lock, so that the check after the insert counts everyone
-- who came first. With `for share` two workers could take the last place together.
create or replace function public.guard_application_insert() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform 1 from public.jobs where id = new.job_id and status = 'open' for no key update;
  if not found then
    raise exception 'job is not open' using errcode = '42501';
  end if;
  return new;
end
$$;

-- After the insert, like the check for certificates: the insert policy and the unique key answer first.
create function public.check_application_limit() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if public.job_is_full(new.job_id, true) then
    raise exception 'job has reached its limit of applications' using errcode = 'JK008';
  end if;
  return null;
end
$$;
revoke execute on function public.check_application_limit() from public;
create trigger applications_check_limit after insert on public.applications
  for each row when (current_user = 'jeeker_app') execute function public.check_application_limit();

-- migrate:down
alter table public.jobs drop constraint jobs_applicant_cap_covers_workers;
drop trigger applications_check_limit on public.applications;
drop function public.check_application_limit();
create or replace function public.guard_application_insert() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform 1 from public.jobs where id = new.job_id and status = 'open' for share;
  if not found then
    raise exception 'job is not open' using errcode = '42501';
  end if;
  return new;
end
$$;
drop function public.job_is_full(uuid, boolean);

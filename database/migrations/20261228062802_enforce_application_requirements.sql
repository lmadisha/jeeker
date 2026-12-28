-- migrate:up
-- JK006: the worker lacks an approved certificate for an active requirement of the job's category.
-- The API names what is missing.
create or replace function public.guard_application_insert() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  job_category uuid;
begin
  select category_id into job_category from public.jobs where id = new.job_id and status = 'open' for share;
  if not found then
    raise exception 'job is not open' using errcode = '42501';
  end if;
  -- Only for the person who applies. The insert policy refuses an application in another name, and the
  -- answer must not tell whether that worker has the certificate.
  if exists (select 1 from public.current_api_actor() a where a.actor_id = new.worker_id) and exists (
    select 1 from public.category_requirements r
    where r.category_id = job_category and r.is_active
      and not exists (
        select 1 from public.certificates c
        where c.worker_id = new.worker_id and c.requirement_id = r.id and c.status = 'approved'
      )
  ) then
    raise exception 'a required certificate is missing' using errcode = 'JK006';
  end if;
  return new;
end
$$;

-- migrate:down
create or replace function public.guard_application_insert() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  perform 1 from public.jobs where id = new.job_id and status = 'open' for share;
  if not found then
    raise exception 'job is not open' using errcode = '42501';
  end if;
  return new;
end
$$;

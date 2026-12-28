-- migrate:up
-- JK006: the worker lacks an approved certificate for an active requirement of the job's category.
-- The API names what is missing. It runs after the insert, so that the insert policy refuses first: the
-- answer tells nothing about another worker or about a job that the worker cannot see.
create function public.check_application_requirements() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if exists (
    select 1
    from public.jobs j
    join public.category_requirements r on r.category_id = j.category_id and r.is_active
    where j.id = new.job_id
      and not exists (
        select 1 from public.certificates c
        where c.worker_id = new.worker_id and c.requirement_id = r.id and c.status = 'approved'
      )
  ) then
    raise exception 'a required certificate is missing' using errcode = 'JK006';
  end if;
  return null;
end
$$;
revoke execute on function public.check_application_requirements() from public;
create trigger applications_check_requirements after insert on public.applications
  for each row when (current_user = 'jeeker_app') execute function public.check_application_requirements();

-- migrate:down
drop trigger applications_check_requirements on public.applications;
drop function public.check_application_requirements();

-- migrate:up
create or replace function public.user_email_verified(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from public.current_api_actor() a
    join public.users u on u.id = p_user_id
    where u.erased_at is null and u.email_verified_at is not null
      and (a.is_system or (a.is_active and exists (
        select 1 from public.users actor where actor.id = a.actor_id and actor.erased_at is null
      ) and (u.id = a.actor_id or (exists (
        select 1
        from public.applications application
        join public.jobs job on job.id = application.job_id
        where application.worker_id = u.id and job.client_id = a.actor_id
      )))))
  )
$$;

-- migrate:down
create or replace function public.user_email_verified(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from public.current_api_actor() a
    join public.users u on u.id = p_user_id
    where u.erased_at is null and u.email_verified_at is not null
      and (a.is_system or (a.is_active and exists (
        select 1 from public.users actor where actor.id = a.actor_id and actor.erased_at is null
      ) and (u.id = a.actor_id or (u.is_worker and exists (
        select 1
        from public.applications application
        join public.jobs job on job.id = application.job_id
        where application.worker_id = u.id and job.client_id = a.actor_id
      )))))
  )
$$;

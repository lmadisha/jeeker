-- migrate:up
set local lock_timeout = '5s';

-- The new value is not used in this migration (only inside a plpgsql body, which is resolved when it
-- runs), so no separate non-transactional migration is needed.
alter type public.application_status add value if not exists 'closed';

create or replace function public.guard_job_update() RETURNS trigger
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
  if actor.is_system then
    return new;
  end if;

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
  ) and not (
    new.status = 'open' and new.category_id <> old.category_id and exists (
      select 1 from public.categories c where c.id = new.category_id and c.needs_review
    )
  ) then
    return new;
  end if;

  raise exception 'job update is not allowed for this actor' using errcode = '42501';
end
$$;

-- A trigger, so that every way to cancel a job closes its pending applications: by the client, by
-- staff and by the system.
create function public.close_applications_of_cancelled_job() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  update public.applications set status = 'closed', shortlisted = false
   where job_id = new.id and status = 'pending';
  return null;
end
$$;
revoke all on function public.close_applications_of_cancelled_job() from public;

create trigger jobs_close_applications after update of status on public.jobs
  for each row when (new.status = 'cancelled' and old.status <> 'cancelled')
  execute function public.close_applications_of_cancelled_job();

-- The insert policy reads a snapshot. Without this lock, an application sent while the job is being
-- cancelled would be saved after the close above and stay pending.
create function public.guard_application_insert() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  perform 1 from public.jobs where id = new.job_id and status = 'open' for share;
  if not found then
    raise exception 'job is not open' using errcode = '42501';
  end if;
  return new;
end
$$;
revoke all on function public.guard_application_insert() from public;

create trigger applications_guard_insert before insert on public.applications
  for each row when (current_user = 'jeeker_app') execute function public.guard_application_insert();

-- Workers do not see the open jobs of a suspended client. A worker who was hired and waits for the
-- client's payment still does, because existing bookings go on.
-- ponytail: one lookup in users per open job, 20 ms more for 20,000. From about 11,000 open jobs
-- PostgreSQL also compiles the query (JIT) for each new connection. Turn jit off for jeeker_app then.
alter policy jobs_api_select on public.jobs using (exists (
  select 1 from public.current_api_actor() a
  where a.is_system or a.actor_id = jobs.client_id or (a.is_active and (
    (jobs.status = 'open' and (exists (
      select 1 from public.users c where c.id = jobs.client_id and c.suspended_at is null
    ) or exists (
      select 1 from public.bookings b
      where b.job_id = jobs.id and b.worker_id = a.actor_id and b.status = 'awaiting_payment'
    )))
    or a.admin_level is not null
    or exists (
      select 1 from public.bookings b
      where b.job_id = jobs.id and b.worker_id = a.actor_id and b.funded_at is not null
        and b.status in ('funded', 'marked_done', 'completed', 'disputed')
    )
  ))
));

-- migrate:down
create or replace function public.guard_job_update() RETURNS trigger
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
  if actor.is_system then
    return new;
  end if;

  if actor.admin_level in ('moderator', 'super_admin')
    and old.status = 'in_review' and new.status in ('open', 'cancelled')
    and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status') then
    return new;
  end if;

  if actor.actor_id = old.client_id and (
    new.status = old.status or (old.status = 'open' and new.status = 'cancelled')
  ) and not (
    new.status = 'open' and new.category_id <> old.category_id and exists (
      select 1 from public.categories c where c.id = new.category_id and c.needs_review
    )
  ) then
    return new;
  end if;

  raise exception 'job update is not allowed for this actor' using errcode = '42501';
end
$$;

alter policy jobs_api_select on public.jobs using ((EXISTS ( SELECT 1
   FROM public.current_api_actor() a(actor_id, is_client, is_worker, admin_level, is_active, is_system)
  WHERE (a.is_system OR (a.actor_id = jobs.client_id) OR (a.is_active AND ((jobs.status = 'open'::public.job_status) OR (a.admin_level IS NOT NULL) OR (EXISTS ( SELECT 1
           FROM public.bookings b
          WHERE ((b.job_id = jobs.id) AND (b.worker_id = a.actor_id) AND (b.funded_at IS NOT NULL) AND (b.status = ANY (ARRAY['funded'::public.booking_status, 'marked_done'::public.booking_status, 'completed'::public.booking_status, 'disputed'::public.booking_status])))))))))));

drop trigger applications_guard_insert on public.applications;
drop function public.guard_application_insert();
drop trigger jobs_close_applications on public.jobs;
drop function public.close_applications_of_cancelled_job();

-- PostgreSQL cannot drop an enum value, so closed stays in the type.
update public.applications set status = 'pending' where status = 'closed';

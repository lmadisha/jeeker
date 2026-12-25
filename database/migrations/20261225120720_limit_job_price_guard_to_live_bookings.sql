-- migrate:up
create or replace function public.guard_job_price() returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
begin
  if exists (
    select 1 from public.bookings b where b.job_id = old.id and b.status not in ('cancelled', 'refunded')
  ) then
    raise exception 'job price, currency and start time are fixed while the job has a live booking' using errcode = '42501';
  end if;
  return new;
end
$$;

-- migrate:down
create or replace function public.guard_job_price() returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
begin
  if exists (select 1 from public.bookings b where b.job_id = old.id) then
    raise exception 'job price, currency and start time are fixed once booked' using errcode = '42501';
  end if;
  return new;
end
$$;

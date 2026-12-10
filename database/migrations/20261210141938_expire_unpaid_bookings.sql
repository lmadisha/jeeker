-- migrate:up
-- Keep this in sync with PAYMENT_WINDOW_MINUTES in packages/shared/src/constants.ts.
alter table public.money_config
  add column payment_window_minutes integer not null default 30 check (payment_window_minutes > 0);

create function public.booking_payment_window_minutes() returns integer
language sql stable security definer
set search_path = pg_catalog
as $$
  select payment_window_minutes from public.money_config;
$$;
revoke execute on function public.booking_payment_window_minutes() from public;

create or replace function public.guard_booking_insert() returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
begin
  if not exists (
    select 1
    from public.current_api_actor() a
    join public.jobs j on j.client_id = a.actor_id
    join public.applications ap on ap.job_id = j.id
    where a.is_active and a.is_client and a.actor_id = new.client_id
      and j.id = new.job_id and j.status = 'open'
      and j.price_cents = new.price_cents and j.currency = new.currency
      and j.starts_at = new.original_starts_at
      and ap.id = new.application_id and ap.worker_id = new.worker_id
      and ap.worker_id <> j.client_id and ap.status = 'pending'
    for no key update of j
    for share of ap
  ) then
    raise exception 'booking must match an open job and pending application' using errcode = '42501';
  end if;
  if new.fee_cents is distinct from (
    select div(new.price_cents::numeric * fee_rate_bps + 5000, 10000)
    from public.money_config
  ) then
    raise exception 'booking fee must match the configured fee rate' using errcode = '23514';
  end if;

  -- Version the job as well as locking it. A concurrent job edit with
  -- an older repeatable-read snapshot must retry rather than miss the booking.
  update public.jobs set price_cents = price_cents where id = new.job_id;
  new.expires_at := now() + make_interval(mins => public.booking_payment_window_minutes());
  return new;
end
$$;

alter policy bookings_api_insert on public.bookings
  with check (
    bookings.status = 'awaiting_payment' and bookings.funded_at is null
    and bookings.expires_at is not null and bookings.marked_done_at is null
    and bookings.auto_release_at is null and bookings.review_window_ends_at is null
    and exists (
      select 1 from public.current_api_actor() a
      where a.is_active and a.is_client and a.actor_id = bookings.client_id
    )
  );

-- Old unpaid bookings keep their original window and can expire on the first sweep.
update public.bookings
set expires_at = created_at + make_interval(mins => public.booking_payment_window_minutes())
where status = 'awaiting_payment' and expires_at is null;

alter table public.bookings drop constraint bookings_application_id_key;
create unique index bookings_one_live_per_application on public.bookings (application_id)
where status not in ('cancelled', 'refunded');

create index bookings_unpaid_expiry on public.bookings (expires_at)
where status = 'awaiting_payment';

create function public.expire_unpaid_bookings() returns void
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  due_id uuid;
begin
  for due_id in
    select id from public.bookings
    where status = 'awaiting_payment' and expires_at <= now()
    order by expires_at
    for update skip locked
  loop
    begin
      update public.bookings set status = 'cancelled' where id = due_id;
    exception when others then
      raise warning 'unpaid expiry failed for booking %: %', due_id, SQLERRM;
    end;
  end loop;
end
$$;
revoke execute on function public.expire_unpaid_bookings() from public;

do $$
begin
  if exists (select from pg_extension where extname = 'pg_cron')
    and has_schema_privilege(to_regnamespace('cron'), 'usage') then
    perform cron.schedule('jeeker-expire-unpaid', '* * * * *', 'select public.expire_unpaid_bookings()');
  else
    raise notice 'Skipping unpaid expiry scheduling: pg_cron is absent or cron schema usage is unavailable';
  end if;
end
$$;

-- migrate:down
do $$
begin
  if exists (select from pg_extension where extname = 'pg_cron')
    and has_schema_privilege(to_regnamespace('cron'), 'usage') then
    perform cron.unschedule(jobid) from cron.job
    where jobname = 'jeeker-expire-unpaid' and username = current_user;
  else
    raise notice 'Skipping unpaid expiry unscheduling: pg_cron is absent or cron schema usage is unavailable';
  end if;
end
$$;

drop function public.expire_unpaid_bookings();
drop index public.bookings_unpaid_expiry;
drop index public.bookings_one_live_per_application;
-- Restoring the constraint requires that no application has more than one booking.
alter table public.bookings add constraint bookings_application_id_key unique (application_id);

alter policy bookings_api_insert on public.bookings
  with check (
    bookings.status = 'awaiting_payment' and bookings.funded_at is null
    and bookings.expires_at is null and bookings.marked_done_at is null
    and bookings.auto_release_at is null and bookings.review_window_ends_at is null
    and exists (
      select 1 from public.current_api_actor() a
      where a.is_active and a.is_client and a.actor_id = bookings.client_id
    )
  );

create or replace function public.guard_booking_insert() returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
begin
  if not exists (
    select 1
    from public.current_api_actor() a
    join public.jobs j on j.client_id = a.actor_id
    join public.applications ap on ap.job_id = j.id
    where a.is_active and a.is_client and a.actor_id = new.client_id
      and j.id = new.job_id and j.status = 'open'
      and j.price_cents = new.price_cents and j.currency = new.currency
      and j.starts_at = new.original_starts_at
      and ap.id = new.application_id and ap.worker_id = new.worker_id
      and ap.worker_id <> j.client_id and ap.status = 'pending'
    for no key update of j
    for share of ap
  ) then
    raise exception 'booking must match an open job and pending application' using errcode = '42501';
  end if;
  if new.fee_cents is distinct from (
    select div(new.price_cents::numeric * fee_rate_bps + 5000, 10000)
    from public.money_config
  ) then
    raise exception 'booking fee must match the configured fee rate' using errcode = '23514';
  end if;

  -- Version the job as well as locking it. A concurrent job edit with
  -- an older repeatable-read snapshot must retry rather than miss the booking.
  update public.jobs set price_cents = price_cents where id = new.job_id;
  return new;
end
$$;

update public.bookings set expires_at = null
where status = 'awaiting_payment' and expires_at is not null;

drop function public.booking_payment_window_minutes();
alter table public.money_config drop column payment_window_minutes;

-- migrate:up
create table public.payouts (
  booking_id uuid primary key references public.bookings on delete restrict,
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  idempotency_key text not null unique check (idempotency_key = 'payout:' || booking_id),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  provider_operation_id text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'sent') = (provider_operation_id is not null)),
  check (case status when 'sent' then last_error is null
                     when 'failed' then last_error is not null else true end)
);
alter table public.payouts enable row level security;
grant select on public.payouts to jeeker_system;
grant update (status, attempts, provider_operation_id, last_error, next_attempt_at, updated_at)
  on public.payouts to jeeker_system;
create policy payouts_system_select on public.payouts for select to jeeker_system using (true);
create policy payouts_system_update on public.payouts for update to jeeker_system
  using (status = 'pending') with check (status in ('pending', 'sent', 'failed'));
create index payouts_pending on public.payouts (next_attempt_at, created_at, booking_id) where status = 'pending';

create function public.release_booking(booking_id uuid) returns text
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  booking public.bookings%rowtype;
begin
  select * into booking from public.bookings where id = $1 for update;
  if booking.status = 'completed' then
    return 'already_completed';
  end if;
  if booking.status is distinct from 'marked_done' then
    return 'invalid_state';
  end if;

  insert into public.ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
  values (booking.id, 'release', booking.price_cents, booking.currency, 'release:' || booking.id);
  if booking.fee_cents > 0 then
    insert into public.ledger_entries (booking_id, type, amount_cents, currency, provider_event_id)
    values (booking.id, 'fee', booking.fee_cents, booking.currency, 'fee:' || booking.id);
  end if;

  update public.bookings set status = 'completed' where id = booking.id;
  insert into public.payouts (booking_id, amount_cents, currency, idempotency_key)
  values (booking.id, booking.price_cents, booking.currency, 'payout:' || booking.id);
  perform pg_notify('payouts', booking.id::text);
  return 'released';
end
$$;
revoke execute on function public.release_booking(uuid) from public;
grant execute on function public.release_booking(uuid) to jeeker_system;

create function public.release_due_bookings() returns void
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  due_id uuid;
begin
  for due_id in
    select id from public.bookings
    where status = 'marked_done' and auto_release_at <= now()
    order by auto_release_at, id
    -- No batch limit: a capped batch would retry the same failing rows every run and
    -- starve newer bookings. ponytail: one sweep holds its row locks until it commits;
    -- add a cursor past failed rows if the due backlog ever reaches thousands.
    for update skip locked
  loop
    begin
      perform public.release_booking(due_id);
    exception when others then
      raise warning 'auto-release failed for booking %', due_id;
    end;
  end loop;
end
$$;
revoke execute on function public.release_due_bookings() from public;

-- An active worker can read only the status of their own payout through S-11.
create function public.booking_payout_status(booking_id uuid) returns text
language sql stable security definer
set search_path = pg_catalog
as $$
  select p.status
  from public.payouts p
  join public.bookings b on b.id = p.booking_id
  join public.current_api_actor() a on a.actor_id = b.worker_id and a.is_active
  where p.booking_id = $1;
$$;
revoke execute on function public.booking_payout_status(uuid) from public;
grant execute on function public.booking_payout_status(uuid) to jeeker_app;

do $$
begin
  -- An admin installs pg_cron and grants schema usage (database/roles/roles.sql).
  -- The migrator cannot read cron.database_name.
  if exists (select from pg_extension where extname = 'pg_cron')
    and has_schema_privilege(to_regnamespace('cron'), 'usage') then
    perform cron.schedule('jeeker-auto-release', '* * * * *', 'select public.release_due_bookings()');
    perform cron.schedule('jeeker-cron-cleanup', '0 3 * * *',
      'delete from cron.job_run_details where end_time < now() - interval ''7 days''');
  else
    raise notice 'Skipping booking release scheduling: pg_cron is absent or cron schema usage is unavailable';
  end if;
end
$$;

-- migrate:down
do $$
begin
  if exists (select from pg_extension where extname = 'pg_cron')
    and has_schema_privilege(to_regnamespace('cron'), 'usage') then
    perform cron.unschedule(jobid) from cron.job
    where jobname in ('jeeker-auto-release', 'jeeker-cron-cleanup')
      and username = current_user;
  else
    raise notice 'Skipping booking release unscheduling: pg_cron is absent or cron schema usage is unavailable';
  end if;
end
$$;

drop function public.booking_payout_status(uuid);
drop function public.release_due_bookings();
drop function public.release_booking(uuid);
drop table public.payouts;

-- migrate:up

-- The queue of refunds owed to a client after a cancelled funded booking. It mirrors payouts:
-- the API sends each pending row to the payment provider with the stored idempotency key.
create table public.booking_refunds (
  booking_id uuid primary key references public.bookings on delete restrict,
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  idempotency_key text not null unique check (idempotency_key = 'refund:' || booking_id),
  -- The booking party who confirmed the cancellation.
  requested_by uuid not null references public.users on delete restrict,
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
alter table public.booking_refunds enable row level security;

grant select on public.booking_refunds to jeeker_system;
grant insert (booking_id, amount_cents, currency, idempotency_key, requested_by)
  on public.booking_refunds to jeeker_system;
grant update (status, attempts, provider_operation_id, last_error, next_attempt_at, updated_at)
  on public.booking_refunds to jeeker_system;
create policy booking_refunds_system_select on public.booking_refunds for select to jeeker_system using (true);
-- Only the refund the ledger already records for a refunded booking can be queued.
create policy booking_refunds_system_insert on public.booking_refunds for insert to jeeker_system
  with check (
    exists (
      select 1 from public.bookings b
      where b.id = booking_id and b.status = 'refunded'
        and requested_by in (b.client_id, b.worker_id) and currency = b.currency
    )
    and amount_cents = (
      select sum(l.amount_cents) from public.ledger_entries l
      where l.booking_id = booking_refunds.booking_id and l.type = 'refund'
    )
  );
create policy booking_refunds_system_update on public.booking_refunds for update to jeeker_system
  using (status = 'pending') with check (status in ('pending', 'sent', 'failed'));
create index booking_refunds_pending on public.booking_refunds (next_attempt_at, created_at, booking_id)
  where status = 'pending';

-- A party reads the status and amount of their own booking's refund, never the provider's details.
grant select (booking_id, amount_cents, currency, requested_by, status, created_at, updated_at)
  on public.booking_refunds to jeeker_app;
create policy booking_refunds_party_select on public.booking_refunds for select to jeeker_app
  using (exists (
    select 1
    from public.bookings b
    join public.current_api_actor() a on a.actor_id in (b.client_id, b.worker_id)
    where b.id = booking_refunds.booking_id and a.is_active
  ));

-- Cancelling a funded booking queues the worker's share as a payout, as releasing a booking does.
-- Only the release the ledger already records for a refunded booking can be queued (release_booking queues completed ones).
grant insert (booking_id, amount_cents, currency, idempotency_key) on public.payouts to jeeker_system;
create policy payouts_system_insert on public.payouts for insert to jeeker_system
  with check (
    exists (select 1 from public.bookings b where b.id = booking_id and b.status = 'refunded')
    and amount_cents = (
      select l.amount_cents from public.ledger_entries l
      where l.booking_id = payouts.booking_id and l.type = 'release'
    )
  );

-- A cancelled booking reopens the job (the worker cancelled) or ends it (the client cancelled), and
-- the worker's cancellation count goes up. The system already holds update (status) on jobs for funding.
-- Only a filled job with no live booking left, so a booking still in play keeps its job.
create policy jobs_system_release on public.jobs for update to jeeker_system
  using (status = 'filled' and not exists (
    select 1 from public.bookings b where b.job_id = jobs.id and b.status not in ('cancelled', 'refunded')
  ))
  with check (status in ('open', 'cancelled'));

-- The policies cannot see the old and new row together, so this trigger holds the system to exactly
-- the transitions it needs: fill an open job, and open or cancel a filled one.
create function public.guard_system_job_transition() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if current_user = 'jeeker_system' and new.status is distinct from old.status
    and not (
      (old.status = 'open' and new.status = 'filled')
      or (old.status = 'filled' and new.status in ('open', 'cancelled'))
    ) then
    raise exception 'job transition is not allowed for the system role' using errcode = '42501';
  end if;
  return new;
end
$$;
revoke execute on function public.guard_system_job_transition() from public;
create trigger jobs_guard_system_transition before update of status on public.jobs
  for each row execute function public.guard_system_job_transition();

-- The statistics guard evaluated current_api_actor() for every role, which the system role cannot call.
-- Test the role first: the rule for jeeker_app is unchanged.
create or replace function public.guard_offering_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if current_user <> 'jeeker_app' then
    return new;
  end if;
  if (new.jobs_completed, new.rating_avg, new.cancellations)
      is distinct from (old.jobs_completed, old.rating_avg, old.cancellations)
    and (select is_system from public.current_api_actor()) is not true then
    raise exception 'offering statistics require system context' using errcode = '42501';
  end if;
  return new;
end
$$;

grant select (id, cancellations), update (cancellations) on public.offerings to jeeker_system;
create policy offerings_system_select on public.offerings for select to jeeker_system using (true);
create policy offerings_system_update on public.offerings for update to jeeker_system using (true) with check (true);

-- A cancellation notice goes to the other party, to the booking.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('application', 'hire', 'payment', 'message', 'cancellation'));
alter table public.notifications drop constraint notifications_check;
alter table public.notifications add constraint notifications_check check (
  (kind = 'application' and path like '/jobs/%')
  or (kind in ('hire', 'payment', 'cancellation') and path like '/bookings/%')
  or (kind = 'message' and path like '/chats/%')
);
-- can_notify is unchanged: a cancellation is written by the system role, which has its own insert policy.

-- migrate:down

delete from public.notifications where kind = 'cancellation';
alter table public.notifications drop constraint notifications_check;
alter table public.notifications add constraint notifications_check check (
  (kind = 'application' and path like '/jobs/%')
  or (kind in ('hire', 'payment') and path like '/bookings/%')
  or (kind = 'message' and path like '/chats/%')
);
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('application', 'hire', 'payment', 'message'));

create or replace function public.guard_offering_update() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if current_user = 'jeeker_app'
    and (new.jobs_completed, new.rating_avg, new.cancellations)
      is distinct from (old.jobs_completed, old.rating_avg, old.cancellations)
    and (select is_system from public.current_api_actor()) is not true then
    raise exception 'offering statistics require system context' using errcode = '42501';
  end if;
  return new;
end
$$;
drop policy offerings_system_update on public.offerings;
drop policy offerings_system_select on public.offerings;
revoke update (cancellations), select (id, cancellations) on public.offerings from jeeker_system;

drop trigger jobs_guard_system_transition on public.jobs;
drop function public.guard_system_job_transition();
drop policy jobs_system_release on public.jobs;

drop policy payouts_system_insert on public.payouts;
revoke insert (booking_id, amount_cents, currency, idempotency_key) on public.payouts from jeeker_system;

drop table public.booking_refunds;

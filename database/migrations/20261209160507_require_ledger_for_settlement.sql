-- migrate:up
create table public.money_config (
  id boolean primary key default true check (id),
  fee_rate_bps integer not null check (fee_rate_bps between 0 and 10000)
);

alter table public.money_config enable row level security;

-- Keep this in sync with FEE_RATE_BPS in packages/shared/src/constants.ts.
insert into public.money_config (fee_rate_bps) values (1500);

create or replace function public.guard_booking_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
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

create or replace function public.guard_booking_update() RETURNS trigger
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

  if (new.expires_at, new.funded_at, new.auto_release_at, new.review_window_ends_at)
    is distinct from (old.expires_at, old.funded_at, old.auto_release_at, old.review_window_ends_at) then
    raise exception 'booking deadlines and funding require the system role' using errcode = '42501';
  end if;

  if actor.actor_id = old.worker_id and old.status = 'funded' and new.status = 'marked_done'
    and new.marked_done_at = now() and new.marked_done_at is distinct from old.marked_done_at
    and exists (select 1 from public.jobs j where j.id = old.job_id and j.starts_at <= now()) then
    return new;
  end if;

  if new.marked_done_at is not distinct from old.marked_done_at and (
    new.status = old.status
    or (actor.actor_id in (old.client_id, old.worker_id)
      and old.status in ('funded', 'marked_done') and new.status = 'disputed')
  ) then
    return new;
  end if;

  raise exception 'booking transition is not allowed for this actor' using errcode = '42501';
end
$$;

create function public.require_booking_settlement() returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  hold_cents bigint;
  release_cents bigint;
  fee_cents bigint;
  refund_cents numeric;
begin
  if new.status = old.status then
    return new;
  end if;

  if old.status in ('completed', 'refunded', 'cancelled') then
    raise exception 'terminal booking status cannot change' using errcode = '23514';
  end if;

  if new.status in ('completed', 'refunded') and old.status not in ('funded', 'marked_done', 'disputed') then
    raise exception 'booking settlement requires a funded, marked-done or disputed booking' using errcode = '23514';
  end if;

  if new.status = 'cancelled' and old.status = 'awaiting_payment' then
    if exists (select 1 from public.ledger_entries where booking_id = new.id) then
      raise exception 'cancelling an unpaid booking requires an empty ledger' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.status in ('completed', 'refunded')
    or (new.status = 'cancelled' and old.status in ('funded', 'marked_done', 'disputed')) then
    select max(amount_cents) filter (where type = 'hold'),
           max(amount_cents) filter (where type = 'release'),
           max(amount_cents) filter (where type = 'fee'),
           sum(amount_cents) filter (where type = 'refund')
    into hold_cents, release_cents, fee_cents, refund_cents
    from public.ledger_entries where booking_id = new.id;

    if new.status = 'refunded' and refund_cents is null then
      raise exception 'refunding a booking requires a ledger refund' using errcode = '23514';
    end if;
    if hold_cents is null
      or coalesce(release_cents, 0)::numeric + coalesce(fee_cents, 0) + coalesce(refund_cents, 0) <> hold_cents then
      raise exception 'booking settlement requires ledger outflows equal to the hold' using errcode = '23514';
    end if;
    if new.status = 'completed' and refund_cents is null
      and (release_cents is distinct from new.price_cents or coalesce(fee_cents, 0) <> new.fee_cents) then
      raise exception 'completing without a refund requires the booking price and fee split' using errcode = '23514';
    end if;
  end if;

  return new;
end
$$;
revoke execute on function public.require_booking_settlement() from public;

create trigger bookings_require_settlement
before update of status on public.bookings
for each row execute function public.require_booking_settlement();

create function public.guard_ledger_insert() returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  booking_state public.booking_status;
  hold_cents bigint;
  outflow_cents numeric;
begin
  select status into booking_state
  from public.bookings where id = new.booking_id for update;

  if not found then
    return new; -- The foreign key rejects a missing booking.
  end if;

  if new.type = 'hold' then
    if booking_state <> 'awaiting_payment' then
      raise exception 'ledger holds require an awaiting-payment booking' using errcode = '23514';
    end if;
  else
    if booking_state not in ('funded', 'marked_done', 'disputed') then
      raise exception 'ledger outflows require a funded, marked-done or disputed booking' using errcode = '23514';
    end if;
    if new.provider_event_id is null then
      raise exception 'ledger outflows require a provider event id' using errcode = '23514';
    end if;

    select max(amount_cents) filter (where type = 'hold'),
           coalesce(sum(amount_cents) filter (where type in ('release', 'fee', 'refund')), 0)
    into hold_cents, outflow_cents
    from public.ledger_entries where booking_id = new.booking_id;

    if hold_cents is null then
      raise exception 'ledger outflows require a hold for the booking' using errcode = '23514';
    end if;
    if outflow_cents + new.amount_cents > hold_cents then
      raise exception 'ledger outflows cannot exceed the booking hold' using errcode = '23514';
    end if;
  end if;

  -- A waiter with an older snapshot must retry so it can see this ledger row.
  update public.bookings set funded_at = funded_at where id = new.booking_id;

  return new;
end
$$;
revoke execute on function public.guard_ledger_insert() from public;

create trigger ledger_entries_guard_insert
before insert on public.ledger_entries
for each row execute function public.guard_ledger_insert();

-- migrate:down
drop trigger ledger_entries_guard_insert on public.ledger_entries;
drop function public.guard_ledger_insert();

drop trigger bookings_require_settlement on public.bookings;
drop function public.require_booking_settlement();

create or replace function public.guard_booking_update() RETURNS trigger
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

  if (new.expires_at, new.funded_at, new.auto_release_at, new.review_window_ends_at)
    is distinct from (old.expires_at, old.funded_at, old.auto_release_at, old.review_window_ends_at) then
    raise exception 'booking deadlines and funding require the system role' using errcode = '42501';
  end if;

  if old.status <> 'funded' and new.status = 'funded' then
    raise exception 'booking transition is not allowed for this actor' using errcode = '42501';
  end if;

  if actor.actor_id = old.worker_id and old.status = 'funded' and new.status = 'marked_done'
    and new.marked_done_at = now() and new.marked_done_at is distinct from old.marked_done_at
    and exists (select 1 from public.jobs j where j.id = old.job_id and j.starts_at <= now()) then
    return new;
  end if;

  if new.marked_done_at is not distinct from old.marked_done_at and (
    new.status = old.status
    or (actor.actor_id = old.client_id and old.status = 'marked_done' and new.status = 'completed')
    or (actor.actor_id in (old.client_id, old.worker_id) and (
      (old.status = 'funded' and new.status = 'cancelled')
      or (old.status in ('funded', 'marked_done') and new.status = 'disputed')
    ))
    or (actor.admin_level in ('finance', 'super_admin') and old.status = 'disputed'
      and new.status in ('completed', 'refunded'))
  ) then
    return new;
  end if;

  raise exception 'booking transition is not allowed for this actor' using errcode = '42501';
end
$$;

create or replace function public.guard_booking_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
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
  -- Version the job as well as locking it. A concurrent job edit with
  -- an older repeatable-read snapshot must retry rather than miss the booking.
  update public.jobs set price_cents = price_cents where id = new.job_id;
  return new;
end
$$;

drop table public.money_config;

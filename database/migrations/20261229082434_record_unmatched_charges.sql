-- migrate:up
-- A verified payment that cannot fund its booking was only written to the log: the client had paid, and nothing gave the
-- money back (#218). Each one is kept here and paid back in full. The ledger cannot hold it, because a ledger row needs a
-- booking and a booking has one hold. The columns from status on work like those of booking_refunds.
create table public.unmatched_charges (
  id uuid primary key default gen_random_uuid(),
  -- The provider's id of the charge, and the reference as it came in. The booking is null if the reference names none.
  provider_event_id text not null unique check (char_length(provider_event_id) between 1 and 255),
  reference text not null check (char_length(reference) between 1 and 255),
  booking_id uuid references public.bookings on delete restrict,
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  reason text not null check (reason in ('unknown_booking', 'not_payable', 'amount_mismatch', 'duplicate_charge')),
  idempotency_key text not null generated always as ('refund-unmatched:' || provider_event_id) stored unique,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  provider_operation_id text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((reason = 'unknown_booking') = (booking_id is null)),
  check (booking_id is null or booking_id::text = lower(reference)),
  check ((status = 'sent') = (provider_operation_id is not null)),
  check (case status when 'sent' then last_error is null
                     when 'failed' then last_error is not null else true end)
);
create index unmatched_charges_pending on public.unmatched_charges (next_attempt_at, created_at, id)
  where status = 'pending';
alter table public.unmatched_charges enable row level security;

grant select on public.unmatched_charges to jeeker_system;
grant insert (provider_event_id, reference, booking_id, amount_cents, currency, reason)
  on public.unmatched_charges to jeeker_system;
grant update (status, attempts, next_attempt_at, provider_operation_id, last_error, updated_at)
  on public.unmatched_charges to jeeker_system;
create policy unmatched_charges_system_select on public.unmatched_charges for select to jeeker_system using (true);
create policy unmatched_charges_system_update on public.unmatched_charges for update to jeeker_system
  using (status = 'pending') with check (status in ('pending', 'sent', 'failed'));

-- One charge funds a booking or is paid back, never both. The two policies see only saved rows: against two messages at
-- the same moment the API takes a lock on the id of the charge. Only a hold is a charge: the other rows of the ledger
-- have keys of our own.
create policy unmatched_charges_system_insert on public.unmatched_charges for insert to jeeker_system
  with check (not exists (
    select 1 from public.ledger_entries l
    where l.type = 'hold' and l.provider_event_id = unmatched_charges.provider_event_id
  ));
alter policy ledger_entries_system_insert on public.ledger_entries
  with check (type <> 'hold' or not exists (
    select 1 from public.unmatched_charges u where u.provider_event_id = ledger_entries.provider_event_id
  ));

-- What came in stays as it was. Only the columns of the refund change.
create trigger unmatched_charges_keep
  before delete or truncate
    or update of id, provider_event_id, reference, booking_id, amount_cents, currency, reason, created_at
  on public.unmatched_charges
  for each statement execute function public.reject_ledger_mutation();

-- The client of a known booking gets the email about a refund. The key is the id of the row, because one booking can
-- have several late payments beside its own refund.
create or replace function public.email_for_settlement() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  booking record;
  email_params jsonb;
begin
  select b.client_id, b.worker_id, j.title into strict booking
    from public.bookings b join public.jobs j on j.id = b.job_id where b.id = new.booking_id;
  email_params := jsonb_build_object('jobTitle', booking.title, 'cents', new.amount_cents, 'currency', new.currency);
  if tg_table_name = 'payouts' then
    perform public.enqueue_event_email(booking.worker_id, 'payout_released', new.booking_id::text, email_params);
  elsif tg_table_name = 'unmatched_charges' then
    perform public.enqueue_event_email(booking.client_id, 'refund_issued', new.id::text, email_params);
  else
    perform public.enqueue_event_email(booking.client_id, 'refund_issued', new.booking_id::text, email_params);
  end if;
  return new;
exception when others then
  return new;
end
$$;
create trigger email_outbox_unmatched_charge after update of status on public.unmatched_charges
  for each row when (new.status = 'sent' and old.status <> 'sent' and new.booking_id is not null)
  execute function public.email_for_settlement();

-- A client whose late payment is not paid back yet cannot delete the account. One line is added to the check of open
-- money. The rest of this long function stays as it is, so it is not repeated here.
do $$
declare
  old_text constant text := 'where r.booking_id = b.id and r.status <> ''sent''))) then';
  new_text constant text := 'where r.booking_id = b.id and r.status <> ''sent'')
         or exists (select 1 from public.unmatched_charges u where u.booking_id = b.id and b.client_id = actor and u.status <> ''sent''))) then';
  body text := pg_get_functiondef('public.begin_account_erasure(text,text,boolean)'::regprocedure);
begin
  if length(body) - length(replace(body, old_text, '')) <> length(old_text) then
    raise exception 'begin_account_erasure is not the version this migration expects';
  end if;
  execute replace(body, old_text, new_text);
end
$$;

-- migrate:down
-- Refuses while a payment is stored: this table is the only record of it. The lock keeps out one that comes in meanwhile.
lock table public.unmatched_charges in access exclusive mode;
do $$
declare
  old_text constant text := 'where r.booking_id = b.id and r.status <> ''sent'')
         or exists (select 1 from public.unmatched_charges u where u.booking_id = b.id and b.client_id = actor and u.status <> ''sent''))) then';
  new_text constant text := 'where r.booking_id = b.id and r.status <> ''sent''))) then';
  body text := pg_get_functiondef('public.begin_account_erasure(text,text,boolean)'::regprocedure);
begin
  if exists (select 1 from public.unmatched_charges) then
    raise exception 'unmatched_charges still holds payments';
  end if;
  if length(body) - length(replace(body, old_text, '')) <> length(old_text) then
    raise exception 'begin_account_erasure is not the version this migration expects';
  end if;
  execute replace(body, old_text, new_text);
end
$$;
alter policy ledger_entries_system_insert on public.ledger_entries with check (true);
drop table public.unmatched_charges;
create or replace function public.email_for_settlement() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  booking record;
  email_params jsonb;
begin
  select b.client_id, b.worker_id, j.title into strict booking
    from public.bookings b join public.jobs j on j.id = b.job_id where b.id = new.booking_id;
  email_params := jsonb_build_object('jobTitle', booking.title, 'cents', new.amount_cents, 'currency', new.currency);
  if tg_table_name = 'payouts' then
    perform public.enqueue_event_email(booking.worker_id, 'payout_released', new.booking_id::text, email_params);
  else
    perform public.enqueue_event_email(booking.client_id, 'refund_issued', new.booking_id::text, email_params);
  end if;
  return new;
exception when others then
  return new;
end
$$;

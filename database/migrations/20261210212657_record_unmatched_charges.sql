-- migrate:up
create table public.unmatched_charges (
  provider_event_id text primary key,
  reference text not null check (char_length(reference) between 1 and 255),
  booking_id uuid references public.bookings on delete restrict,
  amount_cents bigint not null check (amount_cents > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  reason text not null check (reason in ('unknown_booking', 'not_payable', 'amount_mismatch', 'duplicate_charge')),
  status text not null default 'pending' check (status in ('pending', 'refunded', 'failed')),
  idempotency_key text not null unique check (idempotency_key = 'refund-unmatched:' || provider_event_id),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  refund_operation_id text,
  last_error text check (last_error in ('refund_provider_error', 'invalid_refund_amount')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((reason = 'unknown_booking') = (booking_id is null)),
  check ((status = 'refunded') = (refund_operation_id is not null)),
  check (case status when 'refunded' then last_error is null
                     when 'failed' then last_error is not null else true end)
);

alter table public.unmatched_charges enable row level security;
grant select on public.unmatched_charges to jeeker_system;
-- Retry and outcome columns keep their defaults on insert; only the dispatcher's update changes them.
grant insert (provider_event_id, reference, booking_id, amount_cents, currency, reason, idempotency_key)
  on public.unmatched_charges to jeeker_system;
grant update (status, attempts, refund_operation_id, last_error, next_attempt_at, updated_at)
  on public.unmatched_charges to jeeker_system;
create policy unmatched_charges_system_select on public.unmatched_charges
  for select to jeeker_system using (true);
create policy unmatched_charges_system_insert on public.unmatched_charges
  for insert to jeeker_system with check (status = 'pending');
create policy unmatched_charges_system_update on public.unmatched_charges
  for update to jeeker_system using (status = 'pending')
  with check (status in ('pending', 'refunded', 'failed'));

create index unmatched_charges_pending on public.unmatched_charges
  (next_attempt_at, created_at, provider_event_id) where status = 'pending';

-- migrate:down
drop table public.unmatched_charges;

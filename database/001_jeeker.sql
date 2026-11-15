-- Initial migration. Run once with a migration owner after Supabase Auth exists.
begin;
create schema jeeker;
revoke all on schema jeeker from public;
set local search_path = jeeker, pg_catalog;

create table accounts (
  id uuid primary key references auth.users(id),
  display_name text not null check (btrim(display_name) <> '')
);
-- Presence of each role record enables that role. A member can hold both.
create table clients (account_id uuid primary key references accounts);
create table workers (
  account_id uuid primary key references accounts,
  introduction text not null,
  country_code text not null default 'ZA' check (country_code ~ '^[A-Z]{2}$'),
  city text not null check (btrim(city) <> ''),
  skills text[] not null default '{}'
);
create table categories (
  id bigint generated always as identity primary key,
  name text not null unique
);
create table worker_categories (
  worker_id uuid references workers,
  category_id bigint references categories,
  primary key (worker_id, category_id)
);
create index worker_categories_by_category on worker_categories(category_id, worker_id);
create table portfolio_items (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references workers,
  storage_key text not null unique,
  caption text not null,
  sort_order integer not null default 0,
  visible boolean not null default false,
  hidden_by_moderator boolean not null default false
);
create index portfolio_by_worker on portfolio_items(worker_id, sort_order);
create table payout_accounts (
  worker_id uuid primary key references workers,
  provider text not null,
  beneficiary_ref text not null,
  ready boolean not null default false,
  unique (provider, beneficiary_ref)
);
create table postings (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients,
  category_id bigint not null references categories,
  title text not null,
  description text not null,
  country_code text not null default 'ZA' check (country_code ~ '^[A-Z]{2}$'),
  city text not null check (btrim(city) <> ''),
  area text not null,
  time_zone text not null default 'Africa/Johannesburg',
  cadence text not null check (cadence in ('once','weekly')),
  skill_tags text[] not null default '{}',
  worker_pay_minor bigint not null check (worker_pay_minor between 1 and 999999999999),
  currency text not null default 'ZAR' check (currency ~ '^[A-Z]{3}$'),
  client_fee_bps integer not null default 1500 check (client_fee_bps between 0 and 10000),
  max_workers integer not null default 1 check (max_workers >= 1),
  policy_version text not null
);
create index postings_by_client on postings(client_id);
create index postings_discovery on postings(country_code, lower(city), category_id);
create table meeting_details (
  posting_id uuid primary key references postings,
  address text not null,
  instructions text
);
create table occurrences (
  id uuid primary key default gen_random_uuid(),
  posting_id uuid not null references postings,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  cancelled boolean not null default false,
  occupied integer not null default 0 check (occupied >= 0),
  unique (posting_id, starts_at)
);
create index upcoming_dates on occurrences(starts_at, id) where not cancelled;
create table applications (
  id uuid primary key default gen_random_uuid(),
  occurrence_id uuid not null references occurrences,
  worker_id uuid not null references workers,
  submitted_at timestamptz not null default now(),
  statement text,
  state text not null default 'submitted' check (state in ('submitted','withdrawn','selected','closed')),
  review_decision text not null default 'unreviewed' check (review_decision in ('unreviewed','shortlisted','passed')),
  unique (occurrence_id, worker_id),
  unique (id, occurrence_id)
);
create index applications_by_worker on applications(worker_id, submitted_at);
create table bookings (
  id uuid primary key default gen_random_uuid(),
  occurrence_id uuid not null,
  application_id uuid not null unique,
  foreign key (application_id, occurrence_id) references applications(id, occurrence_id),
  worker_pay_minor bigint not null check (worker_pay_minor between 1 and 999999999999),
  client_fee_bps integer not null check (client_fee_bps between 0 and 10000),
  client_fee_minor bigint generated always as ((worker_pay_minor * client_fee_bps + 5000) / 10000) stored,
  client_total_minor bigint generated always as (worker_pay_minor + (worker_pay_minor * client_fee_bps + 5000) / 10000) stored,
  currency text not null,
  policy_version text not null,
  booked_at timestamptz not null default now(),
  state text not null default 'booked' check (state in ('booked','awaiting_confirmation','under_review','completed','cancelled')),
  show_on_profile boolean not null default false
);
create index bookings_by_date on bookings(occurrence_id);
create table booking_transitions (
  id bigint generated always as identity primary key,
  booking_id uuid not null references bookings,
  actor_id uuid not null references accounts,
  previous_state text,
  next_state text not null,
  reason text,
  recorded_at timestamptz not null default now()
);
create index transitions_by_booking on booking_transitions(booking_id, id);
create table command_receipts (
  actor_id uuid references accounts,
  operation text not null,
  request_key uuid not null,
  fingerprint text not null,
  resource_id uuid not null,
  primary key(actor_id, operation, request_key)
);
-- Server command runs after authenticating actor. Row update serialises
-- competing hires. A failed insert rolls back both counters and application state.
create function reserve_place() returns trigger language plpgsql
set search_path = jeeker, pg_catalog as $$
declare
  terms postings%rowtype;
  chosen applications%rowtype;
begin
  select p.* into strict terms from postings p join occurrences o on o.posting_id=p.id
    where o.id=new.occurrence_id;
  update occurrences set occupied=occupied+1
    where id=new.occurrence_id and not cancelled and starts_at > clock_timestamp()
      and occupied < terms.max_workers;
  if not found then raise exception 'Date closed or hiring cap reached'; end if;
  select * into strict chosen from applications where id=new.application_id
    and occurrence_id=new.occurrence_id for update;
  if chosen.state <> 'submitted' or chosen.worker_id=terms.client_id
    or not exists (select from payout_accounts where worker_id=chosen.worker_id and ready)
    then raise exception 'Application is ineligible'; end if;
  if new.state <> 'booked' then raise exception 'Booking must start booked'; end if;
  new.worker_pay_minor := terms.worker_pay_minor;
  new.client_fee_bps := terms.client_fee_bps;
  new.currency := terms.currency;
  new.policy_version := terms.policy_version;
  update applications set state='selected' where id=chosen.id;
  return new;
end $$;
create trigger reserve_place before insert on bookings for each row execute function reserve_place();

create function guard_booking_update() returns trigger language plpgsql
set search_path = jeeker, pg_catalog as $$
begin
  if (new.id,new.occurrence_id,new.application_id,new.worker_pay_minor,new.client_fee_bps,new.currency,new.policy_version,new.booked_at)
    is distinct from (old.id,old.occurrence_id,old.application_id,old.worker_pay_minor,old.client_fee_bps,old.currency,old.policy_version,old.booked_at)
    then raise exception 'Booked terms are immutable'; end if;
  if new.state=old.state then return new; end if;
  if not ((old.state='booked' and new.state in ('awaiting_confirmation','under_review','cancelled'))
    or (old.state='awaiting_confirmation' and new.state in ('completed','under_review'))
    or (old.state='under_review' and new.state in ('booked','awaiting_confirmation','completed','cancelled')))
    then raise exception 'Invalid booking transition'; end if;
  if new.state='cancelled' then
    update occurrences set occupied=occupied-1 where id=new.occurrence_id;
  end if;
  return new;
end $$;
create trigger guard_booking_update before update on bookings for each row execute function guard_booking_update();

create table issue_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references accounts,
  booking_id uuid references bookings,
  profile_id uuid references accounts,
  kind text not null check (kind in ('cancellation','refund','safety','quality','nonpayment','content')),
  reason text not null,
  opened_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references accounts,
  resolution text,
  check (num_nonnulls(booking_id, profile_id)=1),
  check (num_nonnulls(resolved_at,resolved_by,resolution) in (0,3)),
  unique (id,booking_id)
);
create index issues_by_booking on issue_reports(booking_id);
create table payments (
  booking_id uuid primary key references bookings,
  provider text not null,
  beneficiary_ref text not null,
  earned_minor bigint not null check (earned_minor between 1 and 999999999999),
  fee_minor bigint not null check (fee_minor >= 0),
  settlement_issue_id uuid,
  foreign key (settlement_issue_id,booking_id) references issue_reports(id,booking_id),
  refund_work_reserved bigint not null default 0 check (refund_work_reserved between 0 and earned_minor),
  refund_fee_reserved bigint not null default 0 check (refund_fee_reserved between 0 and fee_minor),
  collected_at timestamptz,
  payout_state text not null default 'waiting' check (payout_state in ('waiting','pending','confirmed','failed')),
  payout_ref text,
  paid_out_at timestamptz,
  check (payout_state='waiting' or collected_at is not null),
  check ((payout_state='confirmed')=(paid_out_at is not null)),
  unique(provider,payout_ref)
);
create table payment_attempts (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references payments,
  provider_ref text unique,
  state text not null check (state in ('pending','failed','collected')),
  created_at timestamptz not null default now()
);
create unique index one_live_collection on payment_attempts(booking_id) where state in ('pending','collected');
create index attempts_by_booking on payment_attempts(booking_id);
create table provider_events (
  provider text not null,
  environment text not null,
  event_ref text not null,
  booking_id uuid references payments,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  primary key(provider,environment,event_ref)
);
create table refunds (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references payments,
  issue_id uuid not null,
  foreign key (issue_id,booking_id) references issue_reports(id,booking_id),
  work_minor bigint not null check (work_minor >= 0),
  fee_minor bigint not null check (fee_minor >= 0),
  state text not null default 'pending' check (state in ('pending','confirmed','failed')),
  provider_ref text unique,
  created_at timestamptz not null default now(),
  check (work_minor > 0 or fee_minor > 0)
);
create index refunds_by_booking on refunds(booking_id);
-- Commands publish complete postings atomically. Changing terms requires a new posting.
create function keep_published_terms() returns trigger language plpgsql as $$
begin
  raise exception 'Published terms are immutable';
end $$;
create trigger keep_published_terms before update on postings
  for each row execute function keep_published_terms();

create function check_application() returns trigger language plpgsql
set search_path = jeeker, pg_catalog as $$
declare
  slot occurrences%rowtype;
  terms postings%rowtype;
begin
  select * into strict slot from occurrences where id=new.occurrence_id for update;
  select * into strict terms from postings where id=slot.posting_id;
  if slot.cancelled or slot.starts_at <= clock_timestamp() or slot.occupied >= terms.max_workers
    or new.worker_id=terms.client_id or new.state <> 'submitted'
    then raise exception 'Cannot apply to this date'; end if;
  return new;
end $$;
create trigger check_application before insert on applications for each row execute function check_application();

create function check_payment_terms() returns trigger language plpgsql
set search_path = jeeker, pg_catalog as $$
declare
  booked bookings%rowtype;
begin
  if tg_op='UPDATE' then
    if (new.booking_id,new.provider,new.beneficiary_ref,new.earned_minor,new.fee_minor,new.settlement_issue_id)
      is distinct from (old.booking_id,old.provider,old.beneficiary_ref,old.earned_minor,old.fee_minor,old.settlement_issue_id)
      then raise exception 'Payment terms are immutable'; end if;
    return new;
  end if;
  select * into strict booked from bookings where id=new.booking_id for update;
  if booked.state <> 'completed' or new.earned_minor > booked.worker_pay_minor
    or (new.earned_minor < booked.worker_pay_minor and not exists (
      select from issue_reports where id=new.settlement_issue_id and booking_id=new.booking_id and resolved_at is not null))
    then raise exception 'Payment requires confirmed completed work'; end if;
  new.fee_minor := (new.earned_minor*booked.client_fee_bps+5000)/10000;
  return new;
end $$;
create trigger check_payment_terms before insert or update on payments for each row execute function check_payment_terms();

-- Pending and confirmed refunds consume the same budget. Failure releases it.
create function reserve_refund() returns trigger language plpgsql
set search_path = jeeker, pg_catalog as $$
begin
  if tg_op='INSERT' then
    if new.state <> 'pending' then raise exception 'Refund must start pending'; end if;
    update payments set refund_work_reserved=refund_work_reserved+new.work_minor,
      refund_fee_reserved=refund_fee_reserved+new.fee_minor
      where booking_id=new.booking_id and collected_at is not null;
    if not found then raise exception 'Refund requires collected funds'; end if;
  else
    if (new.id,new.booking_id,new.issue_id,new.work_minor,new.fee_minor) is distinct from
      (old.id,old.booking_id,old.issue_id,old.work_minor,old.fee_minor) or
      (old.state <> 'pending' and new.state <> old.state)
      then raise exception 'Refund identity, amount and final outcome are immutable'; end if;
    if old.state='pending' and new.state='failed' then
      update payments set refund_work_reserved=refund_work_reserved-new.work_minor,
        refund_fee_reserved=refund_fee_reserved-new.fee_minor where booking_id=new.booking_id;
    end if;
  end if;
  return new;
end $$;
create trigger reserve_refund before insert or update on refunds for each row execute function reserve_refund();

-- Private persistence. Browser and native clients use authenticated server
-- commands. Grant no direct app role access in the schema-only milestone.
commit;

-- migrate:up

create type admin_level as enum ('support', 'moderator', 'finance', 'super_admin');

create table users (
  id                uuid primary key default gen_random_uuid(),
  phone             text unique not null,
  first_name        text not null,
  surname           text not null,
  photo_path        text,
  date_of_birth     date not null,                 -- minimum age check
  country           char(2) not null default 'ZA',
  is_client         boolean not null default false,
  is_worker         boolean not null default false,
  id_verified       boolean not null default false,
  payout_recipient  text,
  admin_level       admin_level,
  suspended_at      timestamptz,
  created_at        timestamptz not null default now(),
  check (admin_level is null or not (is_client or is_worker))
);

create table categories (
  id            uuid primary key default gen_random_uuid(),
  name          text unique not null,
  needs_review  boolean not null default false,    -- "Other" and risky categories
  is_active     boolean not null default true
);

create table offerings (
  id               uuid primary key default gen_random_uuid(),
  worker_id        uuid not null references users (id) on delete cascade,
  category_id      uuid not null references categories (id),
  rate_cents       bigint check (rate_cents >= 0),
  currency         char(3) not null default 'ZAR',
  base_location    geography(Point, 4326) not null,
  max_distance_km  int not null default 25,
  availability     jsonb not null default '{}',
  is_active        boolean not null default true,
  jobs_completed   int not null default 0,
  rating_avg       numeric(3, 2),
  cancellations    int not null default 0,
  created_at       timestamptz not null default now(),
  unique (worker_id, category_id)                  -- one profile per category
);

create index offerings_location on offerings using gist (base_location) where is_active;

create type job_status as enum ('in_review', 'open', 'filled', 'completed', 'cancelled', 'expired');

create table jobs (
  id                      uuid primary key default gen_random_uuid(),
  client_id               uuid not null references users (id),
  category_id             uuid not null references categories (id),
  title                   text not null,
  description             text not null,
  starts_at               timestamptz not null,
  location                geography(Point, 4326) not null,
  address                 text not null,           -- shown only to the hired worker
  country                 char(2) not null default 'ZA',
  price_cents             bigint not null check (price_cents > 0),
  currency                char(3) not null default 'ZAR',
  workers_needed          int not null default 1 check (workers_needed > 0),
  applicant_cap           int check (applicant_cap > 0),
  accepting_applications  boolean not null default true,
  status                  job_status not null default 'open',
  created_at              timestamptz not null default now()
);

create index jobs_open_location on jobs using gist (location) where status = 'open';
create index jobs_open_category on jobs (category_id, starts_at) where status = 'open';

create type application_status as enum ('pending', 'hired', 'rejected', 'withdrawn');

create table applications (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid not null references jobs (id) on delete cascade,
  worker_id    uuid not null references users (id),
  offering_id  uuid not null references offerings (id),   -- the profile the client sees
  note         text,
  shortlisted  boolean not null default false,     -- set by a swipe right
  status       application_status not null default 'pending',
  created_at   timestamptz not null default now(),
  unique (job_id, worker_id)                       -- one application each
);

create index applications_job on applications (job_id, status);

create type booking_status as enum (
  'awaiting_payment', 'funded', 'marked_done', 'completed', 'disputed', 'refunded', 'cancelled'
);

create table bookings (
  id                     uuid primary key default gen_random_uuid(),
  job_id                 uuid not null references jobs (id),
  application_id         uuid not null unique references applications (id),
  client_id              uuid not null references users (id),
  worker_id              uuid not null references users (id),
  price_cents            bigint not null check (price_cents > 0),  -- the worker receives this in full
  fee_cents              bigint not null check (fee_cents >= 0),   -- 15%, paid by the client on top
  currency               char(3) not null,
  status                 booking_status not null default 'awaiting_payment',
  expires_at             timestamptz,              -- an unpaid booking lapses
  funded_at              timestamptz,              -- starts the 10-minute free cancellation
  original_starts_at     timestamptz not null,     -- notice is counted from here after a late reschedule
  marked_done_at         timestamptz,
  auto_release_at        timestamptz,
  review_window_ends_at  timestamptz,
  created_at             timestamptz not null default now()
);

create index bookings_client on bookings (client_id, status);
create index bookings_worker on bookings (worker_id, status);
create index bookings_auto_release on bookings (auto_release_at) where status = 'marked_done';

create type ledger_type as enum ('hold', 'release', 'fee', 'refund');

create table ledger_entries (
  id                 uuid primary key default gen_random_uuid(),
  booking_id         uuid not null references bookings (id),
  type               ledger_type not null,
  amount_cents       bigint not null check (amount_cents > 0),
  currency           char(3) not null,
  provider_event_id  text unique,                  -- a repeated provider message is ignored
  created_at         timestamptz not null default now()
);

-- migrate:down
drop table ledger_entries;
drop table bookings;
drop table applications;
drop table jobs;
drop table offerings;
drop table categories;
drop table users;

drop type ledger_type;
drop type booking_status;
drop type application_status;
drop type job_status;
drop type admin_level;

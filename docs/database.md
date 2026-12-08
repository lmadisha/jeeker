# Jeeker: database schema

The database is plain PostgreSQL 15 or newer with PostGIS, with 18 tables, and runs on any managed service (AWS or GCP). Twelve tables carry the core loop. How the `database/` folder, migrations, roles and tests are laid out is in `database-structure.md`.

> This tab started life for Supabase and was changed to be vendor-neutral. `users.id` is now a plain `uuid` and no longer points at a vendor's sign-in table. Access policies read `current_setting('app.user_id', true)`. Sign-in tables are not designed yet, because the sign-in provider is not chosen.

## ERD

An ERD of the 12 core tables is in the Claude Doc. One user has many offerings and many jobs, one job has many applications, and one application becomes at most one booking. To keep the picture readable, the links from most tables back to `users`, and from `applications` to `offerings`, are shown as FK columns and not as lines. Six support tables are left out of the drawing: `id_verifications`, `offering_media`, `device_tokens`, `blocks`, `reports` and `audit_log`.

## Conventions

Six rules apply to every table, so the SQL below does not repeat the reasons.

| Topic | Rule |
| --- | --- |
| Keys | Every primary key is a `uuid` with its own default. `users.id` is Jeeker's own id, and the sign-in provider's identifier is kept separately |
| Money | Whole cents in a `bigint` plus a three-letter currency code. No decimals or floats anywhere |
| Time | `timestamptz`, stored in UTC |
| Location | A PostGIS `geography` point, which makes distance filters a single indexed query |
| Status | A Postgres enum per record, with the same values as the pseudocode |
| Derived numbers | `jobs_completed`, `rating_avg` and `cancellations` are recalculated by the API and never typed by a user |

Each enum is created in the migration of the first table that uses it. They are listed together here for reference.

```sql
create extension if not exists postgis;   -- created by database/roles/roles.sql, which needs the admin user

create type job_status         as enum ('in_review', 'open', 'filled', 'completed', 'cancelled', 'expired');
create type application_status as enum ('pending', 'hired', 'rejected', 'withdrawn');
create type booking_status     as enum ('awaiting_payment', 'funded', 'marked_done', 'completed',
                                        'disputed', 'refunded', 'cancelled');
create type ledger_type        as enum ('hold', 'release', 'fee', 'refund');
create type review_status      as enum ('pending', 'approved', 'rejected');   -- certificates and ID checks
create type dispute_status     as enum ('open', 'resolved');
create type dispute_decision   as enum ('release', 'refund', 'split');
create type admin_level        as enum ('support', 'moderator', 'finance', 'super_admin');
```

## People and profiles

A worker's profile is one `offerings` row per category, which is what lets one person be both a DJ and a lifeguard.

```sql
create table users (
  id                uuid primary key default gen_random_uuid(),
  phone             text unique not null,
  first_name        text not null,
  surname           text not null,
  photo_path        text,
  date_of_birth     date not null,                 -- minimum age check
  country           char(2) not null default 'ZA',
  is_client         boolean not null default false,   -- user type; an account can hold both
  is_worker         boolean not null default false,
  id_verified       boolean not null default false,   -- level 2
  payout_recipient  text,                          -- level 3. The provider's token, never bank details
  admin_level       admin_level,                   -- null for app users; admin accounts are separate
  suspended_at      timestamptz,
  created_at        timestamptz not null default now(),
  check (admin_level is null or not (is_client or is_worker))
);

create table id_verifications (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users (id) on delete cascade,
  file_path    text not null,                      -- private storage, never public
  status       review_status not null default 'pending',
  reviewed_by  uuid references users (id),
  reviewed_at  timestamptz
);
```

```sql
create table categories (
  id            uuid primary key default gen_random_uuid(),
  name          text unique not null,
  needs_review  boolean not null default false,    -- "Other" and risky categories
  is_active     boolean not null default true
);

create table category_requirements (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid not null references categories (id) on delete cascade,
  name         text not null,                      -- e.g. 'Lifeguard certificate'
  kind         text not null check (kind in ('certificate', 'id_check', 'portfolio'))
);
```

```sql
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

create table offering_media (
  id           uuid primary key default gen_random_uuid(),
  offering_id  uuid not null references offerings (id) on delete cascade,
  file_path    text not null,
  thumb_path   text,                               -- loaded first on slow connections
  kind         text not null check (kind in ('photo', 'clip')),
  created_at   timestamptz not null default now()
);

create table certificates (
  id              uuid primary key default gen_random_uuid(),
  offering_id     uuid not null references offerings (id) on delete cascade,
  requirement_id  uuid not null references category_requirements (id),
  file_path       text not null,                   -- private storage, never public
  status          review_status not null default 'pending',
  reviewed_by     uuid references users (id),
  reviewed_at     timestamptz,
  unique (offering_id, requirement_id)
);
```

## Jobs and hiring

A booking stores the job price and the 15% fee as two separate columns, because the worker receives the first in full and the client pays the second on top.

```sql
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
  applicant_cap           int check (applicant_cap > 0),   -- set by the client; null means no cap
  accepting_applications  boolean not null default true,
  status                  job_status not null default 'open',
  created_at              timestamptz not null default now()
);
```

```sql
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
```

```sql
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
```

`client_id` and `worker_id` are copied onto the booking on purpose. Access rules and the two parties' booking lists then need no joins.

## Money and trust

The ledger is append-only: rows are inserted and never updated or deleted, so the money trail can always be rebuilt.

```sql
create table ledger_entries (
  id                 uuid primary key default gen_random_uuid(),
  booking_id         uuid not null references bookings (id),
  type               ledger_type not null,
  amount_cents       bigint not null check (amount_cents > 0),
  currency           char(3) not null,
  provider_event_id  text unique,                  -- a repeated provider message is ignored
  created_at         timestamptz not null default now()
);
```

```sql
create table reviews (
  id           uuid primary key default gen_random_uuid(),
  booking_id   uuid not null references bookings (id),
  author_id    uuid not null references users (id),
  subject_id   uuid not null references users (id),
  category_id  uuid not null references categories (id),   -- ratings stay per category
  stars        smallint not null check (stars between 1 and 5),
  comment      text,
  visible      boolean not null default false,     -- both reviews are revealed together
  created_at   timestamptz not null default now(),
  unique (booking_id, author_id)                   -- at most two per booking
);

create table disputes (
  id                    uuid primary key default gen_random_uuid(),
  booking_id            uuid not null unique references bookings (id),
  raised_by             uuid not null references users (id),
  reason                text not null,
  evidence              jsonb not null default '[]',
  status                dispute_status not null default 'open',
  decision              dispute_decision,
  client_refund_cents   bigint,                    -- used when the decision is a split
  worker_payout_cents   bigint,
  decided_by            uuid references users (id),
  decided_at            timestamptz,
  created_at            timestamptz not null default now()
);
```

For any completed booking the ledger must balance: the hold equals the release plus the fee plus any refund. The daily payment check tests exactly this.

## Messaging and safety

A chat thread belongs to one application, so only that applicant and that client can ever be in it.

```sql
create table messages (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references applications (id) on delete cascade,
  sender_id       uuid not null references users (id),
  body            text not null,
  created_at      timestamptz not null default now()
);

create table device_tokens (                       -- where push notifications go
  user_id     uuid not null references users (id) on delete cascade,
  token       text not null,
  platform    text not null check (platform in ('android', 'ios')),
  updated_at  timestamptz not null default now(),
  primary key (user_id, token)
);
```

```sql
create table blocks (
  blocker_id  uuid not null references users (id) on delete cascade,
  blocked_id  uuid not null references users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

create table reports (
  id           uuid primary key default gen_random_uuid(),
  reporter_id  uuid not null references users (id),
  subject_id   uuid references users (id),
  job_id       uuid references jobs (id),
  reason       text not null,
  status       text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at   timestamptz not null default now()
);

create table audit_log (                           -- every admin and money action
  id           bigint generated always as identity primary key,
  actor_id     uuid references users (id),
  action       text not null,
  target_type  text not null,
  target_id    uuid,
  detail       jsonb,
  created_at   timestamptz not null default now()
);
```

## Indexes

Nine indexes cover the queries the app runs constantly. The unique constraints in the tables above already index their own columns.

| Index | Query it serves |
| --- | --- |
| `jobs_open_location` | Open jobs near a worker |
| `jobs_open_category` | Open jobs in a category, soonest first |
| `offerings_location` | Workers near a new job, for alerts and matching |
| `applications_job` | A client's applicant list |
| `bookings_client`, `bookings_worker` | Each side's list of bookings |
| `bookings_auto_release` | The hourly automatic release |
| `messages_thread` | A chat thread in order |
| `reviews_subject` | A worker's published reviews in one category |

```sql
create index jobs_open_location    on jobs using gist (location) where status = 'open';
create index jobs_open_category    on jobs (category_id, starts_at) where status = 'open';
create index offerings_location    on offerings using gist (base_location) where is_active;
create index applications_job      on applications (job_id, status);
create index bookings_client       on bookings (client_id, status);
create index bookings_worker       on bookings (worker_id, status);
create index bookings_auto_release on bookings (auto_release_at) where status = 'marked_done';
create index messages_thread       on messages (application_id, created_at);
create index reviews_subject       on reviews (subject_id, category_id) where visible;
```

## Access rules

Only the API connects to the database. It checks the permission first (`docs/permissions.md`), then sets `app.user_id` for the request's transaction. Row-level security is a second layer on every table that holds money or personal data, and each policy reads `current_setting('app.user_id', true)`. System work with no user behind it, such as the payment webhook and scheduled tasks, sets `app.system` to `on` instead. The policy pattern and its tests are in `database-structure.md`.

"Who can write" below means on whose behalf the API writes. The app never writes to the database directly.

| Table | Who can read | Who can write |
| --- | --- | --- |
| `users` | Any signed-in user sees first name, photo and badges. Surname and phone go only to the user and to the other party on a funded booking | The user, for their own profile fields. The API sets verification and admin flags |
| `offerings`, `offering_media` | Any signed-in user | The worker who owns them. The API sets the derived numbers |
| `certificates`, `id_verifications` | The owner and admins | The owner uploads. Admins set the status |
| `categories`, `category_requirements` | Any signed-in user | Admins |
| `jobs` | Any signed-in user sees open jobs without the address. The address goes to the client and the hired worker | The client, through the API |
| `applications` | The applicant and the job's client | The applicant, through the API |
| `bookings`, `ledger_entries`, `disputes` | The two parties and admins | The API only |
| `reviews` | Anyone once visible. Only the author before that | The author, through the API |
| `messages` | The applicant and the client on that application | Either of them |
| `device_tokens`, `blocks` | The owner | The owner |
| `reports`, `audit_log` | Admins | Any user files a report. The API writes the log |

Row-level security hides whole rows, not single columns. The job address, surname and phone therefore need a database view or the API to hide them, and a policy alone will not do it.

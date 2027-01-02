# Jeeker: database schema

The database is plain PostgreSQL 15 or newer with PostGIS. Supabase is the chosen host and is used only as managed PostgreSQL (2026-12-08, #46). Nothing in the schema is specific to Supabase, so it can move to another managed service. Twelve tables carry the core loop. How the `database/` folder, migrations, roles and tests are laid out is in `database-structure.md`.

> This document started life for Supabase Auth and was changed to be vendor-neutral. `users.id` is now a plain `uuid` and no longer points at a vendor's sign-in table. Access policies read the signed-in account from `current_api_actor()`, which accepts it only with a proof from the API (#403). Jeeker issues sign-in codes and sessions itself: `account_sessions` holds a digest of each session token ([account erasure](#account-erasure)), and `sign_in_attempts` holds the resend waits and wrong-code counts ([sign-in attempts](#sign-in-attempts)).

## ERD

An ERD of the 12 core tables is in the Claude Doc, which can be out of date. One user has many offerings and many jobs, one job has many applications, and an application can have booking history with at most one live booking. To keep the picture readable, the links from most tables back to `users`, and from `applications` to `offerings`, are shown as FK columns and not as lines. Six support tables are left out of the drawing: `id_documents`, `offering_media`, `device_tokens`, `blocks`, `reports` and `audit_log`.

## Conventions

Six rules apply to every table, so the SQL below does not repeat the reasons.

| Topic           | Rule                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Keys            | Every primary key is a `uuid` with its own default. `users.id` is Jeeker's own id. People sign in with the phone or verified email on the same row |
| Money           | Whole cents in a `bigint` plus a three-letter currency code. No decimals or floats anywhere                                                 |
| Time            | `timestamptz`, stored in UTC                                                                                                                |
| Location        | A PostGIS `geography` point, which makes distance filters a single indexed query                                                            |
| Status          | A Postgres enum per record, with the same values as the pseudocode                                                                          |
| Derived numbers | `jobs_completed`, `rating_avg` and `cancellations` are recalculated by the API and never typed by a user                                    |

Each enum is created in the migration of the first table that uses it. They are listed together here for reference.

```sql
create extension if not exists postgis;   -- created by database/roles/roles.sql, which needs the admin user

create type job_status         as enum ('in_review', 'open', 'filled', 'completed', 'cancelled', 'expired');
create type application_status as enum ('pending', 'hired', 'rejected', 'withdrawn', 'closed');
create type booking_status     as enum ('awaiting_payment', 'funded', 'marked_done', 'completed',
                                        'disputed', 'refunded', 'cancelled');
create type ledger_type        as enum ('hold', 'release', 'fee', 'refund');
create type review_status      as enum ('pending', 'approved', 'rejected');   -- certificates
create type id_document_status as enum ('pending', 'approved', 'rejected');
create type certificate_status as enum ('pending', 'approved', 'rejected');
create type dispute_status     as enum ('open', 'resolved');
create type dispute_decision   as enum ('release', 'refund', 'split');
create type admin_level        as enum ('support', 'moderator', 'finance', 'super_admin');
```

## People and profiles

A worker's profile is one `offerings` row per category, which is what lets one person be both a DJ and a lifeguard.

```sql
create table users (
  id                uuid primary key default gen_random_uuid(),
  phone             text unique,
  first_name        text,                          -- null until S-05; all three details set or all null
  surname           text,
  photo_path        text,
  date_of_birth     date,                          -- minimum age check
  country           char(2) not null default 'ZA',
  is_client         boolean not null default false,   -- user type; an account can hold both
  is_worker         boolean not null default false,
  id_verified       boolean not null default false,   -- level 2
  payout_recipient  text,                          -- superseded by payout_accounts (#100); will be dropped later. Never bank details
  admin_level       admin_level,                   -- null for app users; admin accounts are separate
  suspended_at      timestamptz,
  created_at        timestamptz not null default now(),
  check (admin_level is null or not (is_client or is_worker))
);

create table id_documents (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references users (id),
  storage_path     text not null,
  status           id_document_status not null default 'pending',
  rejection_reason text,
  created_at       timestamptz not null default statement_timestamp(),
  decided_at       timestamptz,
  decided_by       uuid references users (id),
  check ((decided_by is not null) = (status <> 'pending')
     and (decided_at is not null) = (status <> 'pending')),
  check (storage_path like 'id-documents/' || user_id::text || '/%')
);
```

A partial unique index limits each user to one pending row. The API reserves the row before writing the image to private storage and rolls back the reservation if the write fails. The object key is kept in `storage_path` for authorized review.

```sql
create table categories (
  id            uuid primary key default gen_random_uuid(),
  name          text unique not null,
  needs_review  boolean not null default false,    -- "Other" and risky categories
  is_active     boolean not null default true
);

create table category_requirements (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid not null references categories (id),
  name         text not null,
  is_active    boolean not null default true,
  created_at   timestamptz not null default statement_timestamp()
);
```

```sql
create table offerings (
  id               uuid primary key default gen_random_uuid(),
  worker_id        uuid not null references users (id) on delete cascade,
  category_id      uuid not null references categories (id),
  rate_cents       bigint check (rate_cents >= 0),
  currency         char(3) not null default 'ZAR',
  base_location    geography(Point, 4326) not null,   -- the worker only, no statistics kept
  public_base_location geography(Point, 4326) not null       -- what others are measured from, about 1 km grid
    generated always as (st_snaptogrid(base_location::geometry, 0.01)::geography) stored,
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
  thumb_path   text,                               -- reserved for thumbnails
  kind         text not null check (kind in ('photo', 'clip')),
  created_at   timestamptz not null default now()
);

create table certificates (
  id              uuid primary key default gen_random_uuid(),
  worker_id       uuid not null references users (id),
  requirement_id  uuid not null references category_requirements (id),
  storage_path    text not null,
  status          certificate_status not null default 'pending',
  rejection_reason text,
  created_at      timestamptz not null default statement_timestamp(),
  decided_at      timestamptz,
  decided_by      uuid references users (id)
);
```

A partial unique index reserves one pending or approved row per worker
and requirement. Rejections stay in history and allow a fresh submission.
The API reserves the pending row before writing to private storage and
rolls the reservation back if storage fails.

Issue #69 adds `offering_media` with an index on `offering_id`. The API
keeps `thumb_path` null until thumbnails are built.

## Jobs and hiring

A booking stores the job price and the 15% fee as two separate columns, because the worker receives the first in full and the client pays the second on top.

`jobs.area` is a nullable suburb or neighbourhood entered by the client. Workers may see it before hire. The exact `address` remains private. The API role has INSERT on the table, and column-level SELECT and UPDATE: it can select every column of `jobs` and `offerings` except `jobs.address`, `jobs.location` and `offerings.base_location`, so a new column stays closed until a migration grants it.

```sql
create table jobs (
  id                      uuid primary key default gen_random_uuid(),
  client_id               uuid not null references users (id),
  category_id             uuid not null references categories (id),
  title                   text not null,
  description             text not null,
  starts_at               timestamptz not null,
  location                geography(Point, 4326) not null,   -- client and hired worker only, no statistics kept
  public_location         geography(Point, 4326) not null    -- what others are measured from, about 1 km grid
    generated always as (st_snaptogrid(location::geometry, 0.01)::geography) stored,
  address                 text not null,           -- shown only to the hired worker
  area                    text check (char_length(area) between 1 and 80),
  country                 char(2) not null default 'ZA',
  price_cents             bigint not null check (price_cents > 0),
  currency                char(3) not null default 'ZAR',
  workers_needed          int not null default 1 check (workers_needed > 0),
  applicant_cap           int check (applicant_cap > 0) constraint jobs_applicant_cap_covers_workers check (applicant_cap >= workers_needed), -- the client's limit on applicants, at least workers_needed; null means no limit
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
  application_id         uuid not null references applications (id),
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
  provider_event_id  text unique,                  -- one row per provider event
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
  comment      text check (comment is null or length(comment) <= 500),
  visible      boolean not null default false,     -- both reviews are revealed together
  created_at   timestamptz not null default now(),
  unique (booking_id, author_id)                   -- at most two per booking
);

create table disputes (
  id                    uuid primary key default gen_random_uuid(),
  booking_id            uuid not null unique references bookings (id),
  raised_by             uuid not null references users (id),
  reason                text not null check (length(btrim(reason)) between 10 and 1000),
  evidence              jsonb not null default '[]', -- up to 5 private storage keys
  status                dispute_status not null default 'open',
  decision              dispute_decision,
  client_refund_cents   bigint,                    -- used when the decision is a split
  worker_payout_cents   bigint,
  decided_by            uuid references users (id),
  decided_at            timestamptz,
  created_at            timestamptz not null default now()
);
```

Ledger amounts stay positive and the entry type gives the direction. The
`ledger_entries_booking_id_idx` index supports reads by booking. A partial
unique index on `(booking_id, type)` allows one hold, one release and one fee
per booking. A booking can have multiple refunds.

The API's ledger writer requires a retry key on every row, stored in
`provider_event_id` (unique): a retried row with the same values is skipped, and
the same key with different values is reported as a conflict. A second charge
for a booking with an existing hold also reports a conflict. The ledger
repository accepts the caller's transaction so the hold can commit or roll
back with the funding updates.

A verified charge that cannot fund a booking has no place in the ledger. It is
kept in `unmatched_charges` (#218), with the provider's charge ID, the reference,
amount and currency as they came in, and the reason: `unknown_booking`,
`not_payable`, `amount_mismatch` or `duplicate_charge`. The booking is null only
for `unknown_booking`. The columns of its refund work like those of
`booking_refunds`, with the generated key `refund-unmatched:<provider_event_id>`.
A charge is a hold in the ledger or it is in this list, never both: each insert
policy looks at the other table, and the API locks the charge ID before it looks.
What came in cannot be changed or deleted, not even by the table owner.

The database locks and updates the booking row on every ledger insert. A
hold can be written only while the booking is awaiting payment. This
serializes holds with unpaid cancellation and causes a transaction with an
older repeatable-read snapshot to retry. Release, fee and refund entries are
allowed only while funded, marked done or disputed. Each new outflow needs a
provider event ID and an existing hold, and total outflows may not exceed
that hold. The repository takes the same booking lock before looking up the
retry key for any entry.

| Booking transition | Required ledger state |
| --- | --- |
| Funded, marked done or disputed to `completed` | Total outflows equal the hold. When there are no refunds, the release equals the booking price and the fee equals the booking fee. A zero fee needs no row. |
| Funded, marked done or disputed to `refunded` | At least one refund and total outflows equal the hold. |
| Funded, marked done or disputed to `cancelled` | Total outflows equal the hold. |
| Awaiting payment to `cancelled` | Empty ledger. |

Completed, refunded and cancelled bookings keep their terminal status.
The database enforces these settlement rules on status changes for all roles.

`money_config` stores the booking fee rate in one row. It starts at 1,500 basis
points (15%) and must match `FEE_RATE_BPS` in `packages/shared/src/constants.ts`.
The booking insert trigger checks the fee in whole cents, rounding half cents
up. Row-level security is enabled and runtime roles have no grants on the
table. The owner-defined insert trigger reads the rate. An integration test
compares it with the shared constant.

`money_config.payment_window_minutes` defaults to 30 minutes. The app insert
guard overwrites the submitted deadline with database time plus the configured
window. Existing unpaid bookings with no deadline are backfilled from
`created_at`.

`money_config.auto_release_hours` is a positive integer with a default of 48
hours, matched against `AUTO_RELEASE_HOURS` in the shared constants.
`guard_booking_update` sets `auto_release_at` from `marked_done_at` plus
that window on the worker's allowed transition. The guard keeps its invoker
privileges and reads the one setting through a restricted owner-defined
helper. A pg_cron job runs `release_due_bookings()` every minute and releases
the bookings whose time has come (#99).

`booking_proof_photos` stores the booking and uploader IDs, unique object
path, MIME type, size in bytes and creation time. Its booking foreign key
restricts deletion and has an index. The upload trigger locks the booking
while enforcing the five-photo cap and the funded-state requirement against
concurrent uploads and mark-done requests. The API writes to object storage
before opening the insert transaction and attempts to delete the object if
the insert fails. The integration test checks the photo count and size
limits against the shared constants. See [proof upload inputs and responses](api.md#upload-a-booking-proof-photo).

## Account email

The `users.email` column is nullable, trimmed and lower-case. It accepts
addresses of up to 254 characters. `email_verified_at` is nullable and requires
an address. The `users_verified_email_unique` partial index enforces uniqueness
only for verified rows, so accounts can share an unverified address.
`users_sign_in_identity` requires a phone or a verified email. Accounts with a
verified address store changes in `pending_email`, which uses the same shape
constraint as `email`. Confirmation swaps the addresses and clears the pending
value. The erasure trigger clears both addresses and the verification timestamp.
Erasure replaces the phone with the account's erasure marker. Migration #307 clears rollback placeholders where a verified email satisfies the identity constraint. An unverified row retains its placeholder to satisfy the constraint.

The app role can update its actor's email under `users_api_update` and the user
update guard. It has no direct read grant on either field and no update grant on
the verification timestamp. `current_user_email()` returns the actor's address
and verification boolean. `current_user_pending_email()` returns its pending
address. `confirm_own_email(text)` returns `verified` after
confirmation or when already verified, `taken` if another account verified
the address first, and `stale` if the active, unerased actor no longer holds
the submitted address or the actor is inactive or erased.
`user_email_verified(uuid)` can return true for the
active actor's own account, or when the target applied to a job owned by the
active actor, even if they have since switched to client-only (#315). The `jeeker_system` role reads `id`,
`email`, `email_verified_at` and `erased_at` through `users_system_select`.

`sign_in_by_email(text)` and `sign_in_by_phone(text)` find or create the
account by its verified address or its phone number. Only `jeeker_system` can
call them (#206). `confirm_account_phone(uuid, text)` updates only the
active account owner's phone when it is null or already that number, and reports a uniqueness conflict. `user_has_phone(uuid)`
lets an active actor check their own phone or that of anyone who applied to one of their jobs, even after that person stops being a worker.

### Sign in with Google

`auth_identities` (#163, #165) holds which account a Google account opens: the
provider, the number that the provider has for the person (`subject`) and the
user. No name, address or picture is stored. One account has at most one Google
account, and one Google account opens one Jeeker account. The table has no
policy and no grant: only the functions below reach it. `jeeker_system` can call
all of them but the first, which is for a request of the signed-in person.
`account_sessions.provider` says who opened a session: null for a code.

- `current_user_sign_in_providers()` lists the providers of the signed-in
  account.
- `sign_in_by_provider(text, text)` returns the account, never a deleted or a
  staff account. A suspended account is still found, as with codes.
- `create_provider_session(uuid, text, text, text, timestamptz)` opens the
  session of a provider sign-in (account, digest, provider, subject and the time
  of the provider's answer). It answers `false` when the account no longer has
  this identity, is deleted or is staff.
- `add_sign_in_provider(text, text, text, timestamptz)` takes the digest of a
  session and adds the identity to that session's account. A code must have
  opened the session in the last 15 minutes (`account_sessions.created_at`), and
  the account must not be deleted, suspended or staff. It answers `true` when the
  account now has this identity. A session from before the migration has
  `-infinity`, so it counts as old.
- `remove_sign_in_provider(uuid, text, text)` removes the identity and ends the
  other sessions that the provider opened. The session that asks (its digest)
  stays. The sessions that stay count as old, so adding the identity again takes
  a new code. Removing nothing does nothing.

The provider's answer has a time. Adding needs a session that is newer than the
answer: a code comes after it in both flows, so an open session alone adds
nothing. Signing in needs an answer that is newer than the moment when the
identity was added, so an answer from before a removal opens nothing, also after
the identity is added again. The answer's time comes from the API's clock, the
other two from the database's, so a difference between the clocks moves both
limits by as much. A second or two does not matter: a person takes longer to
enter a code, and a session opened that shortly before the answer is not one that
somebody left open. A large difference refuses honest people or weakens this
rule. The 15 minutes hold in any case.

A trigger removes the identity when the account is deleted. It also removes it
when the account becomes staff, and then ends that account's sessions too, also
one that a provider opened and that outlived a removal. Another trigger puts
`google_added` or `google_removed` in the email outbox.

### Sign-in attempts

`sign_in_attempts` stores HMAC keys, the next send time, wrong-code count and
expiry. Attempt keys domain-separate their HMAC input from email codes. An email challenge expires 10 minutes after sending. Its resend deadline gives the send timestamp. Successful verification expires the challenge in place and preserves its resend deadline. Wrong codes, by phone or email, count against the send’s 10-minute window in a separate attempt row. Once that row holds the limit, a request for a new code is refused until the window ends (#353). Phone linking locks both destination and account resend keys.
The code limits (#323, 2026-12-22) keep one count row per visitor and one for SMS in total, per fixed hour: `wrong_count` holds the count and both times hold the hour's end. Locks are taken destination, visitor, total.
The API removes expired state on access. RLS grants read and write access to
`jeeker_system` only.
The limits on changes, drafts and test notifications per account (#382) use the same table with their own HMAC keys: `wrong_count` holds the count, `expires_at` the end of the window.

## Event email outbox

`email_outbox` (#310) stores one row per event, kind and recipient. The row
contains a user ID, a unique dedupe key, a bounded JSON object for job title,
integer cents, currency or an outcome code, and delivery timestamps, attempts
and a short error code. Only deletion captures the old verified address in
`to_email`. On success or final failure, a trigger clears `params` and `to_email`.
Finished rows retain the kind, recipient ID and timestamps alongside delivery
and deduplication metadata. A table check requires empty params on finished rows.
Pending ordinary mail for an erased recipient fails with `no_address` and has
its payload cleared on that attempt.

Definer triggers enqueue in the originating transaction and isolate enqueue
errors from the event. Hire, funded payment and cancellation use stored
notifications and inherit their preference checks. Other rows track booking,
payout, refund, dispute, report and account transitions. Report dismissal uses
the generic `closed` outcome. Adding or removing a way to sign in queues
`google_added` or `google_removed` (#165), also at a first sign-in with Google.
The worker checks the recipient's current verification and erasure state before
sending ordinary email.

RLS allows only `jeeker_system` reads and updates to delivery columns. A
partial due index supports claims. The worker claims one row at a time, just
before sending it, up to 20 per run, so a committed claim counts as an attempt
only for a row it is about to send. A five-minute lease recovers interrupted
claims, and a per-row lock prevents concurrent sends while SMTP is active. Retries wait 1, 5, 30
and 120 minutes. The fifth failure is terminal. If the process stops after
SMTP accepts a message but before the database records success, a later
attempt can deliver it again.

## Account erasure

For #160, `account_sessions` stores a digest of each app-issued bearer against
the immutable account UUID. Sessions expire after 30 days and all of the
account's sessions are removed when erasure starts. `account_erasures` holds
only a hashed retry receipt, object references and the cleanup state. Cleanup
references are discarded on success. The remaining receipt expires after one
day. Both tables use deny-all RLS and have no direct runtime grants.

The deletion helper serializes against new bookings and in-flight actor
writes. It refuses erasure while a booking is awaiting payment, funded, marked
done or disputed, or while a payout, a refund or, for the client, a payment kept
in `unmatched_charges` (#218) is not sent. On acceptance it
removes profile data, verification documents, certificates, payout destinations,
devices, settings, private media and content authored by the account. Eligible
job and offering records are made inactive and their identifying fields scrubbed.
Only open and in-review jobs become cancelled. Filled, completed and other
settled jobs keep their status, so job history agrees with the ledger.
The account UUID remains as a non-sign-in reference for linked financial records.
Erasing published worker reviews refreshes the affected offering ratings in the
same transaction. Erasure and review publication lock the same offering rows.
Each affected category uses its remaining published worker reviews, with a null
rating when none remain.

Ledger and immutable audit entries remain. Booking, offer, job and application
identifiers required by financial foreign keys remain. Counterparty-authored
messages, reviews, reports, support requests and dispute evidence remain under
their existing access rules, as do provider records and operational backups
subject to their own retention. Free-text content in these retained records may
contain personal details. Cleanup retries until the storage adapter verifies
the relevant objects and versions are absent. Google Cloud Storage must allow
listing of soft-deleted versions. An unsupported listing stops a new deletion
request before erasure starts. Retained versions keep an accepted request
pending through the provider’s retention period. See the [object listing contract](https://docs.cloud.google.com/storage/docs/json_api/v1/objects/list)
and [API results](api.md#account-deletion-nfr-07-s-16).

## Messaging and safety

A chat thread belongs to one application, so only that applicant and that client can ever be in it.
`messages` grants the API role SELECT and INSERT. Row policies allow an
active party to read and to send under their own user ID while the application
is pending or hired. A party can still see
the job ID and title for their own thread when the job closes. The
security-definer lookups `chat_thread(application_id)` and `chat_threads()` return thread metadata only to the active applicant or job client, and the policies and thread list use them.

```sql
create table messages (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references applications (id) on delete cascade,
  sender_id       uuid not null references users (id),
  body            text not null check (length(body) between 1 and 2000),
  created_at      timestamptz not null default now()
);

create table device_tokens (                       -- where push notifications go
  user_id     uuid not null references users (id) on delete cascade,
  token       text not null check (length(token) between 1 and 200),
  platform    text not null check (platform in ('android', 'ios')),
  updated_at  timestamptz not null default now(),
  session_digest text,                             -- the session that registered it
  primary key (user_id, token)
);
```

`notifications` (#115) holds one row per notice: `user_id`, `kind` (`application`,
`hire`, `payment`, `message`, `cancellation`), `path` (one of `/jobs/<id>/applicants`,
`/bookings/<id>`, `/chats/<id>`, checked against `kind`), `params` (a small JSON
object such as the job title) and `read_at`. The API role has SELECT, INSERT and
UPDATE of `read_at` only. A user reads and marks read only their own rows (an
init-plan lookup of the actor, not a per-row call). Insert goes through
`public.can_notify(user, kind, path)`: the actor must be an active party to an
open thread (application pending or hired), and may write only the notice its own
event makes (message either way, application worker to client, hire client to
worker with a booking for that application). `payment` and `cancellation` are
written only by `jeeker_system` (insert only), in the funding and cancel
transactions. A unique partial index
keeps one unread `message` row per user and thread. Event code writes a notice
inside a savepoint, so a failed notice never fails the event.

`user_settings` (#159) holds one optional row per user with an owner-only
`user_id` foreign key, a `language` constrained to the supported i18n codes
(currently `en`), and a `notifications` JSON object of boolean overrides
keyed by known notice kinds. Changes merge by kind and missing kinds default
to enabled. Payment and cancellation are always enabled, regardless of stored
values. The API checks the decision through
`public.notice_enabled()` before the shared notification insert. Authorized
event writers and the system role can check one delivery decision. The system
role has no table grant.

Job review notices (`job_released`, `job_removed`, path `/jobs/{id}`) have their own insert policy through `public.can_notify_job_review()`. It lets an active moderator or super admin notify only the job's client, once, when the job status and the actor's own `audit_log` row match the decision. `public.job_decided_by_actor(job, action)` tells a moderator, who cannot read the audit log, whether they made a decision, so a retry succeeds.

A unique index on `token` gives each installation one owner. The registration
transaction serializes claims for that token, removes another owner's row
through `release_device_token(text)`, then upserts as the caller. Active users can insert and update
their own rows. Signed-in owners can select and delete their own rows, including
while suspended. `jeeker_system` can read the account and the token, and
delete, for sending and pruning. See [database structure](database-structure.md) for the migration and
policy tests.

`session_digest` is the SHA-256 of the session that registered the phone (#468). It is null
for a phone registered before this column or with a test sign-in. A notice goes only to the
phones of `device_tokens_to_notify(user)`: those without a digest, and those whose session
still exists, belongs to the same account and has not run out. Only `jeeker_system` may run it.
The row of any other phone stays until somebody signs in on it or the account is deleted.

```sql
create table blocks (
  blocker_id  uuid not null references users (id) on delete cascade,
  blocked_id  uuid not null references users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table audit_log (                           -- every admin and money action
  id           uuid primary key default gen_random_uuid(),
  actor_id     uuid not null references users (id),
  action       text not null,
  target_type  text not null,
  target_id    uuid not null,
  details      jsonb not null default '{}',
  created_at   timestamptz not null default statement_timestamp()
);
```

### Reports (FR-20, #109)

`blocks` stores one row per direction. The app role can read only rows it
owns and can insert or delete its own rows while active. The migrator-owned
`block_pair_status` view exposes one boolean for the active actor and the
peer set in the transaction. The security-invoker `is_blocked_between()`
function reads that boolean. The API uses the same pair lock for block
changes and protected writes. Recommended jobs ask it for each client in one
query, without the lock (#356).

`reports` stores a reporter, exactly one user or job target, a typed reason,
optional details of up to 500 characters, status and creation time. New
rows default to `open`; a decision moves them to `actioned` or `dismissed`
(`closed` is a legacy value nothing writes). A partial unique index counts nulls as equal to
allow one open report per reporter and target. The RLS actor may insert
only their own report while active, and may read their own reports. Any
active admin can read all reports. The app database role has select and
column-level insert grants. A job ownership lookup lets the API accept
reports even after the job leaves Browse without returning its private
fields. See [database structure](database-structure.md) for the migration
and policy tests.

A moderator or super admin decides a report only through
`public.decide_report(report, decision, note)`. It moves an open report to
`actioned` or `dismissed`, stores `decided_by`, `decided_at` and a note of up to
500 characters, and writes the `report.action` or `report.dismiss` audit row in
the same transaction. It refuses the actor's own records. The app role has no
update grant on `reports`. `public.admin_open_reports()` returns the
moderation queue to the same two levels (an empty set for anyone else).

`support_requests` (#161) stores a user's message to staff: category (`account`, `payment`, `booking`, `safety`, `other`), a message of 1 to 2000 characters (matching `SUPPORT_MESSAGE_MAX_LENGTH`), an optional booking the sender is party to, `status` (`open` or `closed`), `closed_at`, `closed_by`, and the retry keys `request_key` and `close_key`. RLS lets an active user insert and read only their own rows, and lets active support, moderator and super admin staff read all rows. The app role has no update or delete grant. Staff close a request only through `public.close_support_request(id, key)`, which refuses the sender, is idempotent per key, and writes a `support_request.close` audit row in the same transaction.

## Indexes

Indexes cover the queries the app runs constantly. The unique constraints in the tables above already index their own columns.

| Index                                | Query it serves                                                        |
| ------------------------------------ | ---------------------------------------------------------------------- |
| `jobs_open_location`                 | Open jobs near a worker                                                |
| `jobs_open_category`                 | Open jobs in a category, soonest first                                 |
| `offering_media_offering_id`          | Look up media for an offering and support cascaded deletes |
| `offerings_location`                 | Workers near a new job, for alerts and matching                        |
| `applications_job`                   | A client's applicant list                                              |
| `bookings_client`, `bookings_worker` | Each side's list of bookings                                           |
| `bookings_unpaid_expiry`            | Due awaiting-payment bookings |
| `bookings_auto_release`              | The every-minute automatic release                                           |
| `bookings_one_live_per_job`          | One booking per job while its status is neither cancelled nor refunded |
| `bookings_one_live_per_application`  | One booking per application while its status is neither cancelled nor refunded |
| `messages_thread`                    | A chat thread in order                                                 |
| `notifications_user_created`         | A user's notifications, newest first                                   |
| `notifications_unread`               | A user's unread count                                                  |
| `notifications_unread_message`       | One unread chat notification per user and thread                       |
| `applications_worker`                | A worker's applications and chat threads                               |
| `jobs_client`                        | A client's jobs and chat threads                                       |
| `reviews_subject`                    | A worker's published reviews in one category                           |

```sql
create index jobs_open_location    on jobs using gist (public_location) where status = 'open';
create index jobs_open_category    on jobs (category_id, starts_at) where status = 'open';
create index offerings_location    on offerings using gist (public_base_location) where is_active;
create index applications_job      on applications (job_id, status);
create index bookings_client       on bookings (client_id, status);
create index bookings_worker       on bookings (worker_id, status);
create index bookings_auto_release on bookings (auto_release_at) where status = 'marked_done';
create unique index bookings_one_live_per_job on bookings (job_id) where status not in ('cancelled', 'refunded');
create unique index bookings_one_live_per_application on bookings (application_id) where status not in ('cancelled', 'refunded');
create index messages_thread       on messages (application_id, created_at, id);
create index applications_worker   on applications (worker_id);
create index jobs_client           on jobs (client_id);
create index reviews_subject       on reviews (subject_id, category_id) where visible;
create index reviews_booking       on reviews (booking_id);
```

Migration `20261212110000_create_reviews.sql` adds `money_config.review_window_days`
(default 14, greater than zero). The booking completion trigger sets the
deadline. Completed rows without a deadline are backfilled from migration
time. `published_reviews` exposes only visible reviews to signed-in actors
and derives the subject's role from the booking. Migration
`20261212130000_close_review_windows.sql` adds the reviewer's first name to
the view and `close_review_windows()`, which publishes lone reviews of
completed bookings whose window has ended. It runs hourly (minute 17) as the
pg_cron job `close-review-windows`.

## Access rules

`database/tests/rls_coverage.test.sql` runs with `pnpm test:db`. It checks
every table in `public` and matches the policy catalog to a list of table
and policy pairs grouped by their behavioural test suite. For a new table,
enable RLS in its migration, add each policy to the inventory, and exercise
it under the relevant runtime role in an `*_access.test.sql` suite. Use a
permitted action that returns a row or changes state so a no-op cannot pass.
Document any non-sensitive reference or bookkeeping table that needs an
exception in the test itself. Tables with RLS and no policies need an
explicit deny-all entry, as with `money_config`.

Signed-in actors can read visible reviews, and authors can read their own
hidden review. `jeeker_app` writes reviews through `submit_review`. The function
locks the booking, checks the party and deadline, and publishes both rows
together when the second review arrives.

The API connects as `jeeker_app` for user requests, checks the permission
matrix before each endpoint, and names the account with a proof inside the
transaction. Funding and ledger writes
use a separate API pool as `jeeker_system`, configured with
`SYSTEM_DATABASE_URL`. The payment webhook uses this pool for one
transaction that locks the booking, appends the hold and updates the booking,
application and job. Sign-in, new sessions and account erasure use it through
their own functions (#206). Which account a session belongs to is asked as
`jeeker_app`, through `account_for_session(text)`. The migrator owns the
tables and seeds the catalogue. [Permission matrix](permissions.md) ·
[Database context and test setup](database-structure.md#access-rules-without-a-vendor)

| Core table       | Row access through the API                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`          | Active actors can look up profiles. Suspended actors can read their own account. `jeeker_app` has no right to read `date_of_birth`, `payout_recipient`, `phone` or `surname`. The owner reads them through `current_user_private_fields()`, the other side of a paid booking gets the number through `booking_contact_phone()`, and staff search through `admin_find_users()` (#214). The owner sets the date of birth once, with the first details. Only `jeeker_system` creates accounts, through the sign-in functions. No request can change a phone number, country, payout token, admin level or suspension directly (#206). Moderators and super admins can verify other accounts, and suspend them through `set_user_suspended()`. Super admins assign admin levels through `set_admin_level()`.           |
| `id_documents` | Owners can read their status metadata, and active owners can submit a pending row. Active moderators and super admins can read all submission metadata and decide pending submissions. The trigger requires their actor ID and a timestamp, plus a reason for rejection. Only active moderators and super admins can retrieve the object path through `id_document_storage_path(uuid)`. The app role has no direct read grant on `storage_path` and no delete grant. |
| `category_requirements` | Active signed-in actors can read requirements. The app role has no write grants. |
| `certificates` | Owners can read their status and active workers can upload a pending submission for an active requirement in their offerings. Active moderators and super admins can read all status metadata and record one decision per pending row. The guard checks immutable fields, the decision actor, the timestamp and the rejection reason. The app role has no select grant on `storage_path` and no delete grant. |
| `categories`     | The API and readonly roles can read the reference catalogue.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `offering_media` | Active actors and offering owners can read media. Active owning workers can insert or delete rows. `jeeker_app` has select, insert and delete grants. |
| `offerings`      | Active actors can browse. Suspended owners can read their own offerings. Owning workers can create and edit an offering. Worker inserts must leave the derived statistics at their defaults. No request can change those statistics, or move an offering to another category (#206).                                                                                                                                                                                                                                                                                                                                |
| `jobs`           | Owners, active actors browsing open jobs, active workers on qualifying bookings, and active case admins can read. The open jobs of a suspended client are hidden from workers, except from one whose booking on the job awaits payment (#351). Active clients can post an open job or submit it for review. A review-required category must start in review. Clients can edit their own jobs and cancel an open job. The category cannot change (#206). Moderators and super admins can release or remove jobs held for review, and remove an open job without a live booking (#351). They change only the status. `jeeker_system` can read jobs and update only their `status` column: from `open` to `filled`, and from `filled` back to `open` or to `cancelled` after a cancellation. The verified payment webhook uses this grant to fill the job. Price, currency and start time are fixed while the job has a live booking, which is one that is not cancelled or refunded (#352). |
| `applications`   | Applicants and active clients who own the linked job can read. Active workers submit pending applications to open jobs accepting applications, using their own offering in the job category. The insert trigger locks the job, so that no application lands on a job that is being cancelled. After the insert policy, the trigger `applications_check_requirements` refuses an application (JK006) while the worker lacks an approved certificate for an active requirement of the category (#263). The trigger `applications_check_limit` refuses one (JK008) when the job has reached its `applicant_cap` (#81). The insert trigger's lock makes applications to one job take turns, so that two workers cannot take the last place. `job_is_full()` is the one rule for the limit: every application except a withdrawn one counts. It runs as its owner, because a worker's own rights show only their own applications. When a job becomes `cancelled`, whoever does it, the trigger `jobs_close_applications` sets its pending applications to `closed` and clears their shortlist flag (#351). Workers can edit their note or withdraw a pending application. The job's client can shortlist or reject a pending application. The client initiates checkout after confirming the hire, and the verified payment webhook records the application as hired through `jeeker_system`, which can read applications and update their status.                                 |
| `bookings`       | Either party and active case admins can read. The hiring client can create an unpaid booking for their open job and a matching pending application. The database verifies the job price, currency and fee. The API calculates the fee using the shared rate. `jeeker_system` can read bookings and update their state and deadline columns.                                                                                                                                                                                                       |
| `booking_proof_photos` | Active booking parties can read through `jeeker_app`. Only the booking worker can insert, while funded and with their own uploader ID. There are no runtime update or delete grants. |
| `disputes` | Booking parties, active admins and system can read. Active parties can insert under their own user ID on a funded or marked-done booking. App writes are limited to the booking, raiser, reason and evidence columns. |
| `payouts` | `jeeker_system` can read payouts and update dispatch fields on pending rows. It can insert only the payout that the ledger already records for a refunded booking, in the currency of the booking (#426). The new state can be pending, sent or failed. Sent rows are terminal, and so are failed rows for this role: only [`retry_failed_payment()`](#failed-payments) reopens one. An active worker can read the payout status for their booking through `booking_payout_status()`. |
| `booking_refunds` | One refund owed to the client after a cancellation (#104) or dispute decision (#106), with the `refund:<id>` key and who asked for it: the party who cancelled, or the staff member who decided the dispute. `jeeker_system` can read it, insert only the refund the ledger already records for a refunded booking, in the currency of the booking (#426), and update dispatch fields on pending rows. Either booking party can read the amount and status through `jeeker_app`, never the provider's operation or error. |
| `unmatched_charges` | Payments that could not fund a booking, each with its refund (#218). Only `jeeker_system` has access: it can read, insert a charge that is not in the ledger, and update the dispatch fields on pending rows. Finance staff see the failed ones through [`read_failed_payments()`](#failed-payments). |
| `ledger_entries` | Either party on the booking, active finance and super admins can read through `jeeker_app`. `jeeker_system` can read and append, except a hold for a charge that `unmatched_charges` has. Updates, deletes and truncation are refused even for the table owner. Corrections are new entries.                                                                                                                                                                                                                                                                                                                                  |
| `reconciliation_runs`, `reconciliation_differences` | Daily check summary per UTC period and its child differences (#121). Active finance and super admins can select through `jeeker_app`. `jeeker_system` upserts the period and replaces its differences in one transaction. The check reads the append-only ledger, `unmatched_charges` (#218), and `booking_refunds` and `payouts` for the day a refund or payout was sent. One run can hold several differences of one kind for one booking (#431). |
| `payout_accounts` | Own row only, for an active worker: select, insert and update, no delete. The provider's token column is not readable by `jeeker_app`. `jeeker_system` reads it in a later change (the payout dispatcher). Bank details are never stored. `users.payout_recipient` is superseded and will be dropped later. |

On a booking, the worker can mark it done after the job has started and must
set `marked_done_at` to `now()`, the transaction timestamp. Either party can
dispute a funded or marked-done booking. The API locks the booking before
inserting the dispute. An insert trigger changes the booking to `disputed`
in the same transaction, using the existing party transition guard. Evidence
is a JSON array of up to five strings. The `jeeker_app` role can also make
updates that leave status, timestamps and deadlines unchanged. The API
authorizes client confirmations and cancellations before settling via
`jeeker_system`. For admin disputes, `resolve_dispute()` checks the active
staff actor and locks the booking and dispute. Its single transaction writes
ledger outflows, booking status, the existing refund and payout queues,
dispute decision fields and the `dispute.resolve` audit entry. The API calls
the existing dispatchers after commit. `read_admin_disputes()` projects the
queue and case details under the same finance and conflict-of-interest checks.
Funding and review deadlines belong to `jeeker_system`. The database sets payment and release deadlines during hire and mark-done. The migrator-owned `expire_unpaid_bookings()` sweeps only due awaiting-payment rows, skips locked rows and isolates each cancellation in its own exception block. The sweep is unavailable to `jeeker_app` and `jeeker_system`. It writes no ledger entries and leaves applications pending.
Existing unpaid rows are backfilled from `created_at` plus the configured payment window, so overdue rows can expire on the first sweep. The cancelled row stays in booking history while the same pending application can receive a new booking.
`release_booking(uuid)` relies on the API's `can()` and booking ownership
checks for client confirmation. It locks the booking and checks its state
again. A disputed booking returns `invalid_state`. For a marked-done booking,
the function writes the price and any
nonzero fee using `release:<id>` and `fee:<id>`, and completes it. The same
transaction records a pending `payouts` row with `payout:<id>` and notifies
the API. A repeat cannot append a second settlement. The dispatcher claims
pending payouts whose `next_attempt_at` has arrived and holds the row lock
through the provider call. See the retry schedule in the booking workflow.

Cancelling a funded booking (#104) is done by the API as `jeeker_system` in one
transaction with the booking locked: ledger rows `refund`, `release` and `fee`
(keys `refund:<id>`, `release:<id>`, `fee:<id>`, zero amounts skipped), status
`refunded`, then a pending `booking_refunds` row and, for a worker share above
zero, a pending `payouts` row. The settlement trigger already requires the
outflows to equal the hold. The system role may insert only a payout or refund
matching the ledger, move a filled job to `open` or `cancelled` only when no
live booking remains (policy `jobs_system_release`, with
`guard_system_job_transition` holding the exact transitions), and update
`offerings.cancellations`.

`release_due_bookings()` runs with owner privileges and checks every
marked-done booking whose deadlines have passed. It uses the existing partial
index, skips locked rows, and warns when a booking fails to settle before
continuing with the rest. pg_cron calls it every minute and clears run details
older than seven days each day at 03:00 UTC.
[Deployment requirements](environments.md#scheduled-booking-release)

[Booking workflows](pseudocode.md#completion-payout-and-disputes)

A booking must exist before its hold is written. To move it to `funded`, the
database requires a `hold` ledger entry for that booking with a non-null
`provider_event_id`, the booking's currency, and an amount equal to
`price_cents + fee_cents`, the total the client pays. Every new ledger entry
must match the booking's currency. A booking can become funded only from
`awaiting_payment`, so a cancelled or refunded booking cannot be funded again
from its old hold. The checks are triggers with no role exemption: they apply
to `jeeker_app`, `jeeker_system` and the table owner, and raise `23514`
(`check_violation`). A superuser or the owner could still disable a trigger.
"Verified" in the database means the hold carries a `provider_event_id`. The
database cannot tell a real provider message from an invented one: only code
connected as `jeeker_system` can write a hold, and that code must verify the
message first.

The readonly role has access to the core catalogue.

RLS protects rows. The API must use explicit projections for profiles and browse
results. Return surname, phone and exact job address only on authorized detail
paths. The account owner can see their own details and the client can see their
own job address. A booking with `funded_at` populated shows the worker the
address while its status is `funded`, `marked_done` or `disputed`, and shares
contact details with the other party in those statuses and in `completed`. Keep
these details private before funding and after cancellation or refund.
Surname and phone are closed in the database too (#214).
`jeeker_app` cannot select `jobs.address`, `jobs.location` and
`offerings.base_location` (#286, #404). `job_private_location()` gives the
address and the point to the client of the job and to its paid worker, unless
that worker is suspended. `own_offering_bases()` gives a worker their own bases.
Only the client can change the address or the point: staff who name one are
refused, whether it is the right one or not. SQL tests cover row access.
Endpoint tests must cover the returned fields.

Future tables receive their own access rules when their migrations are added.

### Suspending accounts (#118)

`users.suspended_at` changes only through `public.set_user_suspended(target, suspend, reason)`, a security definer function for active moderators and super admins that writes the `user.suspend` or `user.restore` audit row in the same transaction. `jeeker_app` has no right to update the column, so a direct update is `42501` (#206). `public.admin_user_history(target)` returns a user's history counts to any active admin.

While `suspended_at` is set, `jobs_api_select` hides the user's open jobs from workers, who then cannot list, open or apply to them. A worker whose booking on the job awaits payment still sees it. The jobs themselves do not change, so a restore brings them back (#351).

### Failed payments

Two security definer functions, for `jeeker_app` only, serve the staff console (#250). Both refuse everyone but active finance staff and super admins with `42501`.

- `read_failed_payments()` returns the failed rows of `booking_refunds`, `payouts` and `unmatched_charges`, oldest first, without those of a booking to which the reader is a party. It leaves out the idempotency key and the provider's operation.
- `retry_failed_payment(kind, id)` sets one failed row back to `pending` with 0 attempts, due at once, and writes the audit entry `refund.retry`, `payout.retry` or `unmatched_charge.retry` in the same transaction. The amount, currency and key stay. An own booking is `42501`, an unknown row `P0002`, a row that is not failed `JK005`. It holds a share lock on the staff row, so nobody can lose the level between the check and the commit.

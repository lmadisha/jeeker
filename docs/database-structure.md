# Jeeker database folder

The database folder is `database/`. It holds plain SQL that runs on any
PostgreSQL service: Amazon RDS or Aurora, Google Cloud SQL or AlloyDB, or a
container on a laptop. Nothing in it depends on one vendor. The table
definitions themselves are described in `docs/database.md`.

## What portable means here

| Choice | Reason |
| --- | --- |
| PostgreSQL, version 15 or newer | Offered as a managed service by both AWS and GCP |
| Plain SQL migrations | No framework or vendor format to convert later |
| One connection string, `DATABASE_URL` | Moving provider means changing one value |
| Only two extensions: PostGIS and pgTAP | Both are available on RDS and Cloud SQL. pgTAP is used in tests only |
| No vendor schemas or functions | No `auth.uid()`, no storage or realtime tables, no provider roles |
| Three database roles defined by us | `jeeker_migrator`, `jeeker_app`, `jeeker_readonly` |

The migration runner is `dbmate`, a single program that reads plain SQL files
and works with any PostgreSQL. It can be swapped for another runner without
rewriting the migrations, because the files are ordinary SQL.

## Layout

```
database/
├── README.md                    How to run the database locally, in five lines
├── migrations/                  Ordered SQL steps, applied once each, never edited
│   ├── 20261116090000_create_extensions.sql
│   ├── 20261116090500_create_users.sql
│   └── ...
├── schema/
│   └── schema.sql               The whole current schema in one file. Generated, never edited
├── seeds/
│   ├── reference/               Data every environment needs, kept for local rebuilds
│   │   └── 01_categories.sql
│   └── dev/                     Fake data for local development only
│       ├── 01_users.sql
│       └── 02_jobs_and_bookings.sql
├── tests/                       One test file per table's rules
│   ├── bookings_access.test.sql
│   └── ledger_append_only.test.sql
└── roles/
    └── roles.sql                Creates the three roles and their grants
```

At the repo root, `docker-compose.yml` starts a local PostgreSQL with PostGIS,
and `.env.example` names the connection variables.

## Each folder's job

| Folder | Answers | Edited by |
| --- | --- | --- |
| `migrations/` | What steps build the database, in order? | People. This is where you make a change |
| `schema/schema.sql` | What does the database look like now? | The tool, after every migration |
| `seeds/` | What data does a fresh local database need? | People |
| `tests/` | Do the constraints and access rules hold? | People |
| `roles/` | Who may connect, and with what rights? | People, rarely |

Read `schema/schema.sql` to understand the database. Never read the whole
migrations folder to work out what a table looks like.

## Settings

Three variables, set in `.env` locally and in the deploy pipeline elsewhere:

```bash
DATABASE_URL="postgres://jeeker_migrator:password@127.0.0.1:5432/jeeker_dev?sslmode=disable"
DBMATE_MIGRATIONS_DIR="./database/migrations"
DBMATE_SCHEMA_FILE="./database/schema/schema.sql"
```

## Changing the schema

1. Create the file:

   ```bash
   dbmate new add_shortlisted_to_applications
   ```

2. Write the change under `-- migrate:up` and its reverse under `-- migrate:down`.
3. Apply it locally. This also rewrites `schema/schema.sql`:

   ```bash
   dbmate up
   ```

4. Check that the reverse works, then apply again:

   ```bash
   dbmate rollback && dbmate up
   ```

5. Run the database tests with `pnpm test:db`.
6. Regenerate the TypeScript types with `pnpm gen:types`.
7. Commit the migration, `schema.sql` and the types together.

## Rules

- A merged migration is never edited. Fix a mistake with a new migration.
- One migration per pull request.
- Every migration has a working `migrate:down`, used in development only. Live databases only move forward.
- Use only standard PostgreSQL. No vendor functions, schemas or roles.
- A migration must be safe on a database that already holds data. Add a column as nullable or with a default, fill it, then tighten it.
- Add new columns at the end of a table.
- Live databases are changed only by the deploy pipeline, using `jeeker_migrator`. The API connects as `jeeker_app`, which cannot change the structure.
- No real user data in seeds.

## Naming

| Thing | Convention | Example |
| --- | --- | --- |
| Migration | `<YYYYMMDDHHMMSS>_<verb>_<object>.sql` | `20261116090500_create_users.sql` |
| Verbs | create, add, alter, drop, seed, backfill | `add_shortlisted_to_applications` |
| Tables | snake_case, plural | `ledger_entries` |
| Index | `<table>_<columns or purpose>` | `bookings_auto_release` |
| Policy | `<table>_<who>_<action>` | `bookings_parties_select` |
| Test file | `<table>_<what>.test.sql` | `bookings_access.test.sql` |

## What a migration looks like

`database/migrations/20261125090000_create_bookings.sql`:

```sql
-- migrate:up
create table bookings (
  id                     uuid primary key default gen_random_uuid(),
  job_id                 uuid not null references jobs (id),
  application_id         uuid not null unique references applications (id),
  client_id              uuid not null references users (id),
  worker_id              uuid not null references users (id),
  price_cents            bigint not null,
  fee_cents              bigint not null,
  currency               char(3) not null,
  status                 booking_status not null default 'awaiting_payment',
  expires_at             timestamptz,
  funded_at              timestamptz,
  original_starts_at     timestamptz not null,
  marked_done_at         timestamptz,
  auto_release_at        timestamptz,
  review_window_ends_at  timestamptz,
  created_at             timestamptz not null default now()
);

create index bookings_client       on bookings (client_id, status);
create index bookings_worker       on bookings (worker_id, status);
create index bookings_auto_release on bookings (auto_release_at) where status = 'marked_done';

alter table bookings enable row level security;

-- Reads: only the two parties, or a system task such as the payment webhook.
create policy bookings_parties_select on bookings
  for select to jeeker_app
  using (
    current_setting('app.system', true) = 'on'
    or nullif(current_setting('app.user_id', true), '')::uuid in (client_id, worker_id)
  );

-- Writes: allowed for the API, which has already run its permission check.
create policy bookings_api_insert on bookings
  for insert to jeeker_app with check (true);
create policy bookings_api_update on bookings
  for update to jeeker_app using (true) with check (true);

grant select, insert, update on bookings to jeeker_app;
grant select on bookings to jeeker_readonly;

-- migrate:down
drop table bookings;
```

Adding a value to an enum cannot run inside a transaction, so that one kind of
migration starts with `-- migrate:up transaction:false`.

## Access rules without a vendor

The API is the only program that connects to the database. It enforces who may
do what through the permission check described in `docs/permissions.md`.

Row-level security stays as a second layer on the tables that hold money and
personal data. It uses a plain PostgreSQL setting instead of a vendor function.
At the start of each request's transaction the API runs:

```sql
select set_config('app.user_id', '<the caller id>', true);
```

Policies then compare `current_setting('app.user_id', true)` with the row's
owner, as in the example above. This works the same on any PostgreSQL.

Work with no user behind it, such as the payment webhook and the scheduled
tasks, sets `app.system` to `on` instead. Only those code paths may set it.

This layer limits what a faulty query can read. It does not replace the
permission check, because the API could set either value wrongly.

## What a data migration looks like

`database/migrations/20261120080000_seed_launch_categories.sql`:

```sql
-- migrate:up
insert into categories (name, needs_review) values
  ('DJ', false),
  ('Lifeguard', false),
  ('House cleaning', false),
  ('Other', true)
on conflict (name) do nothing;

-- migrate:down
delete from categories where name in ('DJ', 'Lifeguard', 'House cleaning', 'Other');
```

The category names here are placeholders until the launch list is decided.

## What a test looks like

`database/tests/bookings_access.test.sql`, run against the local database:

```sql
begin;
select plan(2);

-- The dev seed creates a booking between two known users.
set local role jeeker_app;

select set_config('app.user_id', '11111111-1111-1111-1111-111111111111', true);
select isnt_empty(
  $$ select 1 from bookings where id = 'b0000000-0000-0000-0000-000000000001' $$,
  'the client on a booking can read it'
);

select set_config('app.user_id', '99999999-9999-9999-9999-999999999999', true);
select is_empty(
  $$ select 1 from bookings where id = 'b0000000-0000-0000-0000-000000000001' $$,
  'a stranger cannot read the booking'
);

select * from finish();
rollback;
```

## The first migrations, in order

The order follows the roadmap, so each sprint adds only the tables it needs.

| Order | Migration | Sprint | Contains |
| --- | --- | --- | --- |
| 1 | `create_extensions` | 0 | Checks PostGIS is present. Each enum is created in the migration of the table that uses it |
| 2 | `create_users` | 1 | `users`, `id_verifications`, sign-in tables |
| 3 | `create_categories` | 2 | `categories`, `category_requirements` |
| 4 | `seed_launch_categories` | 2 | The launch categories |
| 5 | `create_offerings` | 2 | `offerings` in its smallest form |
| 6 | `create_jobs_and_applications` | 2 | `jobs`, `applications`, the distance search function |
| 7 | `create_bookings_and_ledger` | 3 | `bookings`, `ledger_entries` |
| 8 | `add_offering_media_and_certificates` | 5 | `offering_media`, `certificates` |
| 9 | `create_messages_and_device_tokens` | 6 | `messages`, `device_tokens` |
| 10 | `create_reviews_and_disputes` | 7 | `reviews`, `disputes` |
| 11 | `create_blocks_reports_and_audit_log` | 8 | `blocks`, `reports`, `audit_log` |

PostGIS is created by `database/roles/roles.sql`, because on a managed service
it needs the provider's admin role. Run that file once as the admin user. Every
migration then runs as `jeeker_migrator`.

## Moving provider

Because of the choices above, moving from one cloud to another is four steps:
create the database, run `roles/roles.sql` as the admin user, run `dbmate up`, and copy the data across with the provider's transfer
tool.

## What changes in docs/database.md

The schema in `docs/database.md` was written for Supabase. Two things in it
must change to match this file:

- `users.id` no longer refers to a vendor's sign-in table. It becomes a plain `uuid` with its own default, and sign-in details live in tables Jeeker owns.
- Access policies use `current_setting('app.user_id', true)` in place of the vendor's function.

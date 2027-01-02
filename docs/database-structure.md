# Jeeker database folder

The database folder is `database/`. It holds plain SQL that runs on any
PostgreSQL service: Amazon RDS or Aurora, Google Cloud SQL or AlloyDB, or a
container on a laptop. Nothing in it depends on one vendor. The table
definitions themselves are described in `docs/database.md`.

## What portable means here

| Choice                                 | Reason                                                               |
| -------------------------------------- | -------------------------------------------------------------------- |
| PostgreSQL, version 15 or newer        | Offered as a managed service by both AWS and GCP                     |
| Plain SQL migrations                   | No framework or vendor format to convert later                       |
| Migrator connection in `DATABASE_URL`  | Local policy tests use a separate admin connection                   |
| PostGIS, pg_cron and pgTAP | PostGIS provides spatial data, pg_cron runs scheduled booking work, and pgTAP is used in tests only |
| No vendor schemas or functions         | No `auth.uid()`, no storage or realtime tables, no provider roles    |
| Four database roles defined by us      | `jeeker_migrator`, `jeeker_app`, `jeeker_system`, `jeeker_readonly`  |

Settings (#159) stores owner-only preferences in `public.user_settings`.
`database/tests/user_settings_access.test.sql` checks each owner policy, the
language and notification constraints, and the limited delivery function.
See [Settings storage](database.md#messaging-and-safety) for the access boundary.

The migration runner is `dbmate`, a single program that reads plain SQL files
and works with any PostgreSQL. It can be swapped for another runner without
rewriting the migrations, because the files are ordinary SQL.

## Layout

```
database/
├── README.md                    How to run the database locally, in five lines
├── migrations/                  Ordered SQL steps, applied once each, never edited
│   ├── 20261116090000_create_extensions.sql
│   ├── 20261208090000_create_core_schema.sql
│   ├── 20261208090100_add_core_access_policies.sql
│   ├── 20261208233000_add_job_area.sql
│   ├── 20261209072642_separate_system_role.sql
│   ├── 20261209111028_add_ledger_entry_limits.sql
│   ├── 20261209134128_let_system_fill_jobs.sql
│   ├── 20261209160507_require_ledger_for_settlement.sql
│   ├── 20261211100000_create_device_tokens.sql
│   ├── 20261212110000_create_reviews.sql
│   ├── 20261212130000_close_review_windows.sql
│   ├── 20261212140000_create_id_documents.sql
│   ├── 20261212141000_create_reports.sql
│   ├── 20261212142000_create_blocks.sql
│   ├── 20261212150000_create_certificates.sql
│   ├── 20261212204000_create_reconciliation.sql
│   └── ...
├── schema/
│   └── schema.sql               The whole current schema in one file. Generated, never edited
├── seeds/
│   ├── reference/               Data every environment needs, kept for local rebuilds
│   │   └── 01_categories.sql
│   └── dev/                     Fake data for local development only
│       ├── 01_users.sql
│       ├── 02_jobs_and_bookings.sql
│       └── 03_category_requirements.sql
├── tests/                       One test file per table's rules
│   ├── users_access.test.sql
│   ├── offerings_access.test.sql
│   ├── offering_media_access.test.sql
│   ├── device_tokens_access.test.sql
│   ├── id_documents_access.test.sql
│   ├── certificates_access.test.sql
│   ├── jobs_access.test.sql
│   ├── applications_access.test.sql
│   ├── booking_expiry.test.sql
│   ├── booking_release_access.test.sql
│   ├── booking_proof_photos_access.test.sql
│   ├── booking_refunds_access.test.sql
│   ├── bookings_access.test.sql
│   ├── reviews_access.test.sql
│   ├── reports_access.test.sql
│   ├── blocks_access.test.sql
│   ├── close_review_windows.test.sql
│   ├── ledger_entries_access.test.sql
│   ├── ledger_append_only.test.sql
│   ├── ledger_balance.test.sql
│   ├── reconciliation_access.test.sql
│   ├── rls_coverage.test.sql    Public RLS and policy test inventory
│   ├── users_email_access.test.sql  Owner and system access to account email
│   ├── auth_identities_access.test.sql  Sign in with Google
│   ├── auth_identities_removal.test.sql  Removing Google and the sessions that it opened
│   ├── system_role_access.test.sql
│   ├── perf/current_api_actor.sql  Manual actor-query plan check
│   └── core_access_fixture.sql  Shared synthetic policy fixtures
└── roles/
    └── roles.sql                Creates the four roles and their connection grants
```

At the repo root, `docker-compose.yml` starts a local PostgreSQL with PostGIS,
and `.env.example` names the connection variables.

The Compose project is pinned to `jeeker` and the volume to `jeeker_pgdata`, so
the main checkout and every git worktree share one container (`jeeker-db-1` on
127.0.0.1:5432) and one seeded database. Start it once with `pnpm db:up` from any
checkout. `pnpm db:reset` rebuilds it for every worktree at once, so apply a
branch's migration with `dbmate up` and roll it back with `dbmate down` before
switching to work that lacks it.

## Each folder's job

| Folder              | Answers                                     | Edited by                               |
| ------------------- | ------------------------------------------- | --------------------------------------- |
| `migrations/`       | What steps build the database, in order?    | People. This is where you make a change |
| `schema/schema.sql` | What does the database look like now?       | The tool, after every migration         |
| `seeds/`            | What data does a fresh local database need? | People                                  |
| `tests/`            | Do the constraints and access rules hold?   | People                                  |
| `roles/`            | Who may connect, and with what rights?      | People, rarely                          |

Read `schema/schema.sql` to understand the database. Never read the whole
migrations folder to work out what a table looks like.

`20261208233000_add_job_area.sql` adds the optional client-entered suburb or neighbourhood that workers can see before hire. The exact address stays private. See [Jobs and hiring](database.md#jobs-and-hiring).

## Settings

Before running migrations, a database admin must provision the roles from
`database/roles/roles.sql`, including in the shared test environment.
`jeeker_system` must exist before the system-role migration runs. Use
environment-managed credentials for shared databases.

Set the migration variables in `.env` locally and in the deploy pipeline elsewhere.

```bash
DATABASE_URL="postgres://jeeker_migrator:password@127.0.0.1:5432/jeeker_dev?sslmode=disable"
DBMATE_MIGRATIONS_DIR="./database/migrations"
DBMATE_SCHEMA_FILE="./database/schema/schema.sql"
```

Set `TEST_DATABASE_URL` to the admin URL for a disposable local database
before running `pnpm test:db`. Use a PostgreSQL URL with an explicit loopback
host and port. The test database must have pgTAP available. The runner
creates the extension, then runs `psql` through Perl's TAP harness.
This connection can set the database roles while
the tests check privileges as the API, system role, readonly role and table owner.

## Email sign-in

`20261218114103_allow_email_sign_in.sql` adds the user identity check, pending
email and system-only attempt table. `sign_in_attempts_access.test.sql` covers
role access, the identity constraint, address confirmation and erasure.
The rollback preserves email-only records with a reserved phone marker.
Reapplying restores their nullable phones. See [Account email](database.md#account-email).

## Account erasure

`20261214111629_erase_accounts.sql` creates the private session and erasure
tables and adds the deletion fence. `database/tests/account_erasure_access.test.sql`
checks both booking outcomes, the ledger, the erasure-owned records and
counterparty data. See [Account erasure](database.md#account-erasure).

## Sign in with Google

`20261231191500_add_social_sign_in.sql` adds `auth_identities`, its two system
functions, the trigger that removes an identity and `account_sessions.created_at`.
`database/tests/auth_identities_access.test.sql` covers role access, who can
add an identity, staff and account deletion.

`20270101150420_remove_sign_in_provider.sql` adds `account_sessions.provider`,
the functions that list and remove a provider and open its session, and the
emails about a change. `add_sign_in_provider` gets the time of the provider's
answer. `database/tests/auth_identities_removal.test.sql` covers removal, the
sessions that stay, the time rule, the emails and role access.
See [Sign in with Google](database.md#sign-in-with-google).

`20270102004759_add_device_session.sql` adds `device_tokens.session_digest` and
`device_tokens_to_notify()`, so that a phone gets notices only while it is signed in (#468).
`database/tests/device_tokens_access.test.sql` covers both.

## Seeding a local database

Run `dbmate up`, then `pnpm db:seed` with `psql` on the path. The seed command
requires a loopback `DATABASE_URL` for `jeeker_migrator`. It loads reference
SQL first and development SQL second, in filename order, in a single
transaction. Rerunning it preserves existing fixture rows. `pnpm db:reset`
recreates the local Compose database, applies migrations and runs the same
seed command.

The reference category names are local placeholders pending issue #59. The dev
fixtures include a synthetic client, worker, super admin, offering, open job,
pending application and unpaid booking, plus an Event safety certificate
requirement for the demo offering. The demo staff number is `+27000000003`
(`0000000003` as a South African local number). The policy tests use their own
rolled-back fixtures and can also run on a seeded database.

Run `pnpm gen:types` with the same connection and `psql` after applying
migrations. It reads the live `public` schema and generates row and enum types,
excluding dbmate bookkeeping and extension-owned tables. The generated types
represent money as integer cents in `number`. The API must check the safe
integer range when decoding PostgreSQL `bigint` amounts. Track
`packages/shared/src/types/database.types.ts` so a clean checkout can typecheck
without a running database.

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

Generate `schema.sql` on a freshly bootstrapped PostgreSQL 16 and PostGIS
database using dbmate 2.38.1 and `pg_dump` 16.10 or newer in the 16 series.
Run `dbmate dump -- --extension='postgis*' --extension=fuzzystrmatch` to
include the required spatial extensions and keep pg_cron and pgTAP out of the
portable snapshot. Set `DBMATE_NO_DUMP_SCHEMA=true` when applying and rolling
back migrations to leave snapshot generation to the explicit dump.
The [Database checks job](../.github/workflows/README.md) compares the generated
file to the tracked copy, ignoring only the dump's client and server version
comments, then checks rollback and reapply before running pgTAP.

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

| Thing     | Convention                               | Example                           |
| --------- | ---------------------------------------- | --------------------------------- |
| Migration | `<YYYYMMDDHHMMSS>_<verb>_<object>.sql`   | `20261116090500_create_users.sql` |
| Verbs     | create, add, alter, drop, seed, backfill | `add_shortlisted_to_applications` |
| Tables    | snake_case, plural                       | `ledger_entries`                  |
| Index     | `<table>_<columns or purpose>`           | `bookings_auto_release`           |
| Policy    | `<table>_api_<action>`                   | `bookings_api_select`             |
| Test file | `<table>_<what>.test.sql`                | `bookings_access.test.sql`        |

## Access rules without a vendor

The API runs the permission check in [the permission matrix](permissions.md).
The migration `20261208090100_add_core_access_policies.sql` adds operation-specific
policies on the six sensitive core tables. `categories` is reference data
with read-only runtime grants.

At the start of a user request's transaction, the API binds the authenticated
account UUID as `$1` to the following SQL.

```sql
select set_config('app.user_id', $1, true), set_config('app.user_proof', $2, true);
```

The proof is an HMAC-SHA256, in hex, of
`<account>|<pg_backend_pid()>|<extract(epoch from now())>`. `setUser` in
`apps/api/src/db.ts` makes it. `current_api_actor()` gives the account only when
the proof is right, so a changed `app.user_id`, or a proof from another
transaction or connection, names nobody (#403). The key is the one row of `api_actor_key`. The
API reads it as `jeeker_system`, once per process. `jeeker_app` cannot read it.

Set `app.user_id` only with `set_config(..., true)` inside a transaction. Run
all queries for that request on the same connection and transaction. No other
setting names an actor or gives rights (#206). SQL that runs inside a request
still has the rights of the person who sent the request. In the database tests
`pg_temp.act_as(<account>)` signs a user in the same way
(`database/tests/act_as.sql`).

The `jeeker_system` role does what no request may do: sign-in, sessions,
account erasure, sending to devices, funding, ledger writes and application
hire updates. For accounts it only calls functions that `jeeker_app` cannot
execute. Its grants cover booking state and deadlines, application status,
ledger reads and appends, job reads, and reading and deleting device tokens.
The API's separate pool for it uses `SYSTEM_DATABASE_URL`, and the API does not
start with `DATABASE_URL` alone.

A migrator-owned helper reads the current actor's roles and suspension state
without re-entering user RLS. Missing, unknown and malformed actor contexts
deny access to sensitive rows. An empty actor ID is
absent. The migrator remains the table owner for migrations and reference
seeds. The [core access rules](database.md#access-rules) describe the grants,
visibility and API field projections.

Every function of ours in `public` sets `search_path = pg_catalog, pg_temp`. Without
`pg_temp` at the end, PostgreSQL looks there first for types and tables, and a
function with the owner's rights would use what a request had made there.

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

## How access is tested

The policy tests create synthetic fixtures before switching roles with
`SET LOCAL ROLE`. They exercise permitted and refused actions for each
policy. Role tests also check scope and context reset on a reused connection.
Fixture transactions roll back at the end of each test file.

`bookings_settlement.test.sql` checks the ledger requirements across settlement
states. `ledger_balance.test.sql` checks the outflow cap.

The booking access tests also cover the one-live-booking index and hiring a
different pending applicant after cancellation. See the [booking indexes](database.md#indexes).

## The first migrations, in order

Issue #48 creates the schema needed through sprint 4. Issue #49 adds the core
access policies. Later migrations add tables as their features need them.

| Order | Migration                             | Sprint | Contains                                                                                   |
| ----- | ------------------------------------- | ------ | ------------------------------------------------------------------------------------------ |
| 1     | `create_extensions`                   | 0      | Checks PostGIS is present. Each enum is created in the migration of the table that uses it |
| 2     | `create_core_schema`                  | 1–4    | `users`, `categories`, `offerings`, `jobs`, `applications`, `bookings`, `ledger_entries`   |
| 3     | `add_core_access_policies`            | 0      | Runtime grants, core RLS and ledger mutation guards                                        |
| 4     | `seed_launch_categories`              | 2      | The launch categories                                                                      |
| 5     | `create_offering_media`                  | 5      | `offering_media`                                                                           |
| 6     | `create_messages`, `create_device_tokens` | 6 | `messages`, `device_tokens`, one migration each (#112, #114) |
| 7     | `create_reviews_and_disputes`         | 7      | `reviews`, `disputes`                                                                      |
| 8     | `create_id_documents`             | 8      | `id_documents`                                                                         |
| 9     | `create_certificates`                 | 8      | `category_requirements` when certificates need it, and `certificates`                      |
| 10    | `create_blocks_reports_and_audit_log` | 8      | `blocks`, `reports`, `audit_log`                                                           |

The #112 migration `create_messages` adds `messages` and its thread index.
It grants the API role SELECT and INSERT with row-level policies. Device
tokens remain a separate future change.

The #98 migration `set_auto_release_and_proof_photos` adds the
`booking_proof_photos` table and the database-owned release deadline.
`release_bookings_and_queue_payouts` adds the payout outbox with
`next_attempt_at`, guarded settlement functions and two optional pg_cron jobs.
`create_booking_refunds` (#104) adds the refund outbox, the narrow system grants a cancellation needs on payouts, jobs and offering counts, and the `cancellation` notification kind. `expire_unpaid_bookings` adds the configured payment deadline, backfill and
partial index for the unpaid sweep. It also enforces one live booking per
application with a partial unique index. Rollback restores the original unique
constraint and requires at most one booking per application. Its pg_cron job runs every minute.
Migration and rollback manage the jobs when pg_cron is installed and the
migrator has usage on the cron schema. The extension stays under admin control.

`record_unmatched_charges` (#218) adds the list of payments that cannot fund a
booking, and extends the settlement email and the account deletion check to them.
Rollback refuses while a payment is stored.

`retry_failed_payments` (#250) adds `read_failed_payments()` and
`retry_failed_payment()` for A-11, and makes the insert policies of refunds and
payouts compare the currency with the booking (#426).
`failed_payments_access.test.sql` checks roles, own bookings, all three kinds and
the audit entry.

PostGIS is created by `database/roles/roles.sql`, because on a managed service
it needs the provider's admin role. Run that file once as the admin user. Every
migration then runs as `jeeker_migrator`.

`20261212203000_resolve_dispute.sql` adds `resolve_dispute()` and `read_admin_disputes()` for A-05, using the existing dispute decision fields, money queues and audit table. `resolve_dispute.test.sql` checks role and own-record refusals, all three balances, audit and replay.

`20261212100000_create_disputes.sql` adds the dispute table, row-level policies, and an insert trigger that freezes the linked booking. `disputes_access.test.sql` checks access and verifies the release sweep skips an overdue disputed booking.

`20261218054241_create_email_outbox.sql` adds event email triggers, the due
index, system-only delivery policies and a trigger and check for terminal payload cleanup. `email_outbox_access.test.sql` covers
mapping, rollback, deduplication, erasure and role access. The policy inventory
in `rls_coverage.test.sql` checks both system policies.

## Moving provider

Because of the choices above, moving from one cloud to another is four steps:
create the database, run `roles/roles.sql` as the admin user, run `dbmate up`, and copy the data across with the provider's transfer
tool.

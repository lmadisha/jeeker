# Environments

Issue #46. Decisions: `docs/decisions.md` (2026-12-08, Vercel and Supabase rows).

## Test environment

| Part | Where | Deploys from |
| --- | --- | --- |
| Web (`apps/web`) | Vercel project `jeeker-web-test`, root directory `apps/web` | Vercel Git integration, production branch `develop` |
| API (`apps/api`) | Vercel project `jeeker-api-test`, root directory `apps/api`, Node function | Same, production branch `develop` |
| Database | Supabase project used only as managed PostgreSQL 15+ with PostGIS | `.github/workflows/test-environment.yml` runs `dbmate up` as `jeeker_migrator` on each push to `develop` |

Check: `GET /health` on the API deployment returns `{"status":"ok"}`.

The API function is `apps/api/src/vercel.ts`, bundled to `apps/api/api/index.js` by `pnpm --filter api build:vercel` (git-ignored). `apps/api/vercel.json` rewrites every path to it, so `/health` and `/v1/webhooks/payments` work. The container build (`apps/api/Dockerfile`) stays for portability. Do not read `request.body` in the handler: the webhook needs the raw stream.

Supabase is a database host only. Do not use Supabase Auth, Storage, Realtime or its client APIs. Keep plain SQL, dbmate, our three roles and RLS through `app.user_id` / `app.system`.

## One-time setup (owner)

1. **Supabase:** create a project. Enable PostGIS (`create extension if not exists postgis;` as the admin user). Use the direct or session-pooler connection, not the transaction pooler: dbmate and per-session settings need session state.
2. **Roles:** as the admin user, apply the semantics of `database/roles/roles.sql` with real passwords from your secret store: create `jeeker_migrator`, `jeeker_app` and `jeeker_readonly` (login). Do not run the file as is: it holds dev passwords and grants on a database called `jeeker_dev`. Use the Supabase database name instead. Keep the schema grants and the `spatial_ref_sys` select grant. If Supabase requires it for object ownership, grant `jeeker_migrator` to the admin user.
3. **GitHub:** create the environment `test` and add the secret below.
4. **Vercel:** import the repo twice (web, API) with the root directories above and set the production branch to `develop`. The install command already runs from the repo root. Add the env vars below.
5. Push to `develop`. Check the workflow run and `/health`.

## Names to create (values never go in the repo)

| Where | Name | Used for |
| --- | --- | --- |
| GitHub secret (environment `test`) | `TEST_DATABASE_URL_MIGRATOR` | Full connection URL for `jeeker_migrator`, with `sslmode=require`. Read by dbmate only |
| Vercel, API project | `DATABASE_URL` | Connection as `jeeker_app` (never the migrator). When set, `index.ts`, `vercel.ts` and `dev.ts` store accounts in PostgreSQL; unset, production has no accounts and `dev.ts` uses the in-memory fake. Sign-in still returns `503` until a provider is chosen (#61) |
| Vercel, API project | `PAYMENT_WEBHOOK_SECRET` | Reserved until the payment provider is chosen |
| Vercel, web project | `NEXT_PUBLIC_API_URL` | Base URL of the API deployment. Not read by the code yet |

`jeeker_readonly` has no consumer yet, so it needs no secret.

## Scheduled booking release

Enable the hosted provider's pg_cron flag and preload `pg_cron` in
`shared_preload_libraries`. Set `cron.database_name` to the target database
and configure `cron.timezone` as UTC. Restart as the provider requires. As a
database admin, run `create extension pg_cron` in the app database and apply
the cron schema and run-history grants from `database/roles/roles.sql` before
applying the scheduling migrations. If a migration skipped scheduling, run its
`cron.schedule` calls as the migrator once the extension and grants are in place. Some hosts
may disallow `cron.use_background_workers`. Use the provider's supported
execution mode. Confirm all three jobs are active, inspect the first successful
runs, and alert on failed runs in `cron.job_run_details`.

- `jeeker-auto-release` releases due bookings every minute (#99).
- `jeeker-expire-unpaid` cancels overdue unpaid bookings every minute (#95).
- `jeeker-cron-cleanup` clears run history older than seven days at 03:00 UTC daily (#99).
[pg_cron setup and configuration](https://github.com/citusdata/pg_cron#setting-up-pg_cron)

Use one fake-provider API process per local test database. Its checkout balances
and provider operations are in memory, so run the database-backed integration
suite with the walkthrough API stopped.

The payout dispatcher uses a long-lived API process and a direct or
session-pooled `SYSTEM_DATABASE_URL` connection for PostgreSQL `LISTEN`.
A request-scoped Vercel function can settle a client confirmation, but
automatic provider dispatch requires a separate long-lived process. The
deployed TradeSafe adapter and transfer-confirmation webhook are tracked in
#225. Keep `PAYOUTS_LIVE` unset for now. Even with `PAYOUTS_LIVE=true`, the
dispatcher leaves live rows pending until #100 provides real destinations.

The refund dispatcher for charges that could not fund a booking (#218) runs in
the same process and sweep. With a live provider it leaves refunds pending unless
`REFUNDS_LIVE=true`. The local entry and tests use the fake provider in test mode.
Keep `REFUNDS_LIVE` unset until #225 delivers the TradeSafe refund call.

## Local and CI

`pnpm --filter api dev` reads `DATABASE_URL`: set it to the `jeeker_app` login of the local database to use PostgreSQL with the fake sign-in. The repository integration tests (`pnpm test apps/api/src/repositories`) run only when `TEST_APP_DATABASE_URL` is set to that same login; each test rolls back. The CI `Database checks` job sets it after the migrations.

## Not verified

No account exists yet, so nothing here has been deployed. The first deploy must confirm: the rewrite keeps the original path in `req.url`, the esbuild bundle is picked up as the function, and the Supabase connection mode.

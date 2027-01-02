# CI

[`ci.yml`](ci.yml) runs lint, typecheck and tests on PRs targeting `develop`,
`staging` or `main`, and on pushes to `develop`. It uses Node 22 and the pnpm
version declared in `package.json`.

The **Database checks** job builds the disposable PostgreSQL 16 image with PostGIS and pg_cron.
It applies migrations as the migrator role, checks the tracked schema dump,
rolls back and reapplies the latest migration, then runs the pgTAP policy suite
and waits for a successful release job run. It unschedules booking release
before running the integration tests so the scheduler cannot pick up their
fixtures.
See the [database workflow](../../docs/database-structure.md#changing-the-schema).

[`android-test-app.yml`](android-test-app.yml) builds the Android app for an API
on the same computer, when a branch changes the sign-in or the native parts. It
has no secrets, and no branch needs it to merge. See
[Android test app](../../docs/environments.md#android-test-app).

After the first successful GitHub Actions run, the repository owner must require
both **PR checks** and **Database checks** from GitHub Actions on all three
branches.

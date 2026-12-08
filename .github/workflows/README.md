# CI

[`ci.yml`](ci.yml) runs lint, typecheck and tests on PRs targeting `develop`,
`staging` or `main`, and on pushes to `develop`. It uses Node 22 and the pnpm
version declared in `package.json`.

The **Database checks** job uses a disposable PostgreSQL 16 and PostGIS service.
It applies migrations as the migrator role, checks the tracked schema dump,
rolls back and reapplies the latest migration, then runs the pgTAP policy suite.
See the [database workflow](../../docs/database-structure.md#changing-the-schema).

After the first successful GitHub Actions run, the repository owner must require
both **PR checks** and **Database checks** from GitHub Actions on all three
branches.

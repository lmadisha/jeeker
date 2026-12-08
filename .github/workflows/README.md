# CI

[`ci.yml`](ci.yml) runs lint, typecheck and tests on PRs targeting `develop`,
`staging` or `main`, and on pushes to `develop`. It uses Node 22 and the pnpm
version declared in `package.json`.

After the first successful GitHub Actions run, the repository owner must require
the **PR checks** status check from GitHub Actions on all three branches.
Database CI is tracked in issue #45.

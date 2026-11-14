# Jeeker

Jeeker is a mobile marketplace where clients post one-time jobs and young
workers win them on the strength of their profile. Money is held at hire and
released when the job is done.

This file is read by every coding agent. Claude Code reads it through
`CLAUDE.md`, which imports it.

<!-- Maintainers: lines marked ASSUMED were written before the repo existed.
     Replace them with the real values in sprint 0, then delete the marker. -->

## Stack (fixed)

Do not introduce another language, framework or service without a new entry in
`docs/decisions.md`. Web and mobile launch together.

- Mobile: React Native with Expo, TypeScript
- Web: React with Next.js, TypeScript (ASSUMED)
- Admin console: React web app
- API: TypeScript service in a container. The only program that talks to the database
- Database: PostgreSQL 15 or newer with PostGIS, on any managed service (AWS or GCP). Plain SQL only, nothing vendor-specific
- Sign-in, file storage, push, live chat and AI: providers not chosen. Each sits behind an adapter in `apps/api/src/adapters/`
- Payments: provider not chosen. All payment code sits behind one interface in `packages/payments`

## Layout

```
apps/mobile             Expo app
apps/web                Web app, same screens as mobile
apps/admin              Admin console
apps/api                API service
packages/shared         Types, the permission matrix, constants
packages/api-client     Typed API client used by mobile, web and admin
packages/design-tokens  Colours, type, spacing, radius
packages/i18n           User-facing text
packages/payments       Payment provider interface and adapters
database/               migrations/, schema/, seeds/, tests/, roles/
docs/                   Product and technical docs, one file per topic
```

Where things go and who may import what: `docs/repo-map.md`.

The API is bundled into a single file for its container. Never rely on
workspace symlinks at runtime.

## Commands (ASSUMED: pnpm workspaces, dbmate)

- Install: `pnpm install`
- Start the local database: `docker compose up -d db`
- Run mobile: `pnpm --filter mobile start`
- Run web: `pnpm --filter web dev`
- Run API: `pnpm --filter api dev`
- Test one file: `pnpm test path/to/file.test.ts`
- Test everything: `pnpm test`
- Types: `pnpm typecheck`
- Lint: `pnpm lint`
- New migration: `dbmate new <verb>_<object>`
- Apply migrations locally: `dbmate up`
- Database tests: `pnpm test:db`
- Regenerate types: `pnpm gen:types`

## Docs index

Read only the file the task needs. Do not load them all.

| File | Read it when |
| --- | --- |
| `docs/decisions.md` | Before inventing any business rule. If the answer is not there, ask |
| `docs/requirements.md` | You need a requirement ID (FR-xx, NFR-xx) or its priority |
| `docs/api.md` | Adding or changing an endpoint or an error code |
| `docs/permissions.md` | Anything that checks who may do what |
| `docs/database.md` | Writing a migration, a query or an access policy |
| `docs/database-structure.md` | Writing a migration, or unsure how migrations, the schema file, seeds and tests are laid out |
| `docs/repo-map.md` | Unsure where a new file belongs or what may import what |
| `docs/pseudocode.md` | Implementing hiring, payment, payout, disputes, reviews or matching |
| `docs/cancellation-policy.md` | Refund or cancellation logic |
| `docs/screens.md` | Building a screen. Screens have IDs such as S-10, W-01, C-04 |
| `docs/design.md` | Any visual work. Use its tokens, never raw colours or sizes |
| `docs/roadmap.md` | Checking what the current sprint's goal is |

## Rules that are never broken

1. Money is whole cents in an integer, with a currency code. No floats.
2. The API decides everything about money and hiring. The app never reports that a payment succeeded.
3. A booking becomes funded only on a verified message from the payment provider.
4. Every write endpoint accepts an `Idempotency-Key` and is safe to retry.
5. Every endpoint calls `can(user, permission, record)` before doing anything. The matrix lives in `packages/shared`.
6. Only the API connects to the database. Tables holding money or personal data also have row-level security, and every policy has a test.
7. The ledger is append-only. Never update or delete a ledger row.
8. Constants such as the fee rate and the cancellation percentages live in one config file. Never hard-code them.
9. No secrets in code, logs, tests or commits.
10. Bank details and ID documents are never logged and never stored outside their designated place.
11. User-facing text lives in language files, not in components.
12. AI suggests only. A person confirms every application, hire and rejection.

## Workflow

One task is one vertical slice: screen, endpoint and database together. A screen is built for both mobile and web unless the task names one.

1. Read the task, the requirement ID and the one doc it needs.
2. For anything touching money, permissions or a migration, write a plan first and wait for approval.
3. Write the tests from the acceptance steps before the implementation.
4. Implement the smallest change that passes.
5. Run the tests for the files you touched, then types and lint.
6. If behaviour changed, update the matching file in `docs/` in the same pull request.
7. If you made a decision that is not in `docs/decisions.md`, add it with the date and the reason.

Stop and ask when a requirement is missing, two docs disagree, or the task needs a decision listed as open.

## Git rules

- `main` is always releasable. Never commit to it directly.
- One branch per task, branched from `main`: `feat/s3-hire-checkout`, `fix/payout-retry`, `chore/ci-cache`. The `s3` is the sprint.
- A branch lives three days at most. If it is bigger than that, split the task.
- Commits follow Conventional Commits: `feat(api): add cancellation quote endpoint (FR-17)`.
- One logical change per commit. Include the requirement ID when there is one.
- Rebase on `main` before opening a pull request. Never force-push a branch someone else has pulled.
- A pull request changes under 400 lines where possible, has one reviewer, and is squash-merged.
- One migration per pull request. Never edit a migration that has been merged; write a new one.
- Never commit `.env` files, keys, build output or generated files.
- Delete the branch after merging.

## Definition of done

- Reviewed by another person
- Tests pass, including the permission and access-policy tests the change touches
- Works on an entry-level Android phone and in a desktop browser, in light and dark mode
- Loading, empty, offline and error states are in place
- Money paths are tested in the payment provider's test mode
- Docs updated if behaviour changed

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

- Mobile: React Native with Expo, TypeScript. Kotlin only in `apps/mobile/modules/`
- Web: React with Next.js, TypeScript (ASSUMED)
- Admin console: React web app
- API: TypeScript service in a container. The only program that talks to the database
- Database: PostgreSQL 15 or newer with PostGIS. Supabase is the chosen host, used only as managed PostgreSQL (no Supabase Auth, Storage, Realtime or client APIs). Plain SQL only, nothing vendor-specific
- Providers, each behind an adapter in `apps/api/src/adapters/`: sign-in codes by SMS through TextBee (Twilio is the fallback) or WhatsApp through WAHA; email through Resend (codes and security notices) and Brevo (the rest); files in Google Cloud Storage; push through Expo Push Service
- Live chat and AI: providers not chosen. Each goes behind an adapter too
- Payments: TradeSafe (escrow: it holds the funds). All payment code sits behind one interface in `packages/payments`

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
- Build Android: see the [Android release build runbook](docs/environments.md#android-release-build). To try Google's sign-in: the [Android test app](docs/environments.md#android-test-app)
- Run web: `pnpm --filter web dev`
- Run API: `pnpm --filter api dev`
- Preview transactional emails: `pnpm --filter api email:preview`
- Test one file: `pnpm test path/to/file.test.ts`
- Test everything: `pnpm test`
- Measure job-list speed: see [the 3G benchmark](docs/job-list-performance.md)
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
| `docs/environments.md` | Deploying, the test environment, hosting accounts, secret and env var names |
| `docs/roadmap.md` | Checking what the current sprint's goal is |
| `docs/launch.md` | Preparing beta, store submission or launch |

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

## Who does what

This is the default. The owner can decide otherwise for a task.

| Job | Who |
| --- | --- |
| Approve plans, settle open questions, decide on merges | The owner |
| Plan the task, write the brief, review the result, run the walk-through, open the PR | Claude |
| Build from the brief, in the issue's branch | Codex with its Sol model. Near the usage limit, its Luna model. When the limit is used up, a Claude Sonnet agent with the same brief |
| Review the PR on GitHub | Codex, see Codex review |

Claude sends what its review finds back to the builder, and fixes only small things itself.

## Workflow

One task is one vertical slice: screen, endpoint and database together. A screen is built for both mobile and web unless the task names one.

1. Read the task, the requirement ID and the one doc it needs.
2. For anything touching money, permissions or a migration, write a plan first and wait for approval.
3. Write the tests from the acceptance steps before the implementation.
4. Implement the smallest change that passes.
5. Run the tests for the files you touched, then types and lint.
6. Walk the changed flow as a user would and capture the evidence (see Walk-through evidence).
7. If behaviour changed, run the `document-maintainer` skill and update the matching docs in the same pull request.
8. If you made or changed a decision, change its line in `docs/decisions.md`, or add one under its topic, with the reason and the issue number.

Stop and ask when a requirement is missing, two docs disagree, or the task needs a decision listed as open.

## GitHub issue, backlog, branch and PR workflow

Every implementation is tied to a GitHub issue and follows this sequence. The steps are mandatory and need no separate permission once the user has approved the task. Never add an agent as co-author of a commit.

### Environments and branches

| Branch | Environment | Who changes it |
| --- | --- | --- |
| `main` (also `master`, if it exists) | Production | Promotion PR from `staging` only |
| `staging` | Staging, the pre-production copy | Promotion PR from `develop` only |
| `develop` | Integration. Every PR lands here first | Issue-branch PRs only |

- Nobody commits or pushes directly to `main`, `master`, `staging` or `develop`. Hooks enforce it. They change only through pull-request merges.
- Every change goes to `develop` first, then `develop` -> `staging` -> `main` by promotion PRs. No hotfix shortcut: a hotfix is an ordinary issue branch into `develop`, promoted straight away.
- Issue branches are based only on an up-to-date `develop`.
- Every merge into `main` is a release: see Releases below.
- Linked git worktrees are allowed. The same rules apply inside a worktree. Before adding one, remove those no longer in use, because disk space is short. Ask before removing one with uncommitted changes or an open PR.

### Steps

1. **Find or create the issue before coding.** Search open issues for a match. If none fits, create one with problem, scope, acceptance criteria and intended verification. Never invent an issue number.
2. **Put the issue in Backlog.** Add it to the repository's GitHub Project and set status `Backlog` before creating a branch. If no project is attached, several could apply, or GitHub access is unavailable, stop and ask.
3. **Create an issue branch** from an up-to-date `develop`: `<type>/<issue-number>-<short-slug>`, for example `feat/123-hire-checkout`. Types: `feat`, `fix`, `chore`, `docs`. Move the issue to `In Progress` when work starts.
4. **Implement only the ticketed scope.** File a separate Backlog issue for anything else found.
5. **Review and verify before committing.** Read the full diff. Run the tests, types, lint and database checks for the area. Do not call work passing if a required check was not run. Run the `document-maintainer` skill (see Documentation).
6. **Commit and push the issue branch.** Run `git branch --show-current` right before each commit batch and confirm it is the issue branch. Use Conventional Commits with the issue number: `feat(api): add cancellation quote endpoint (#123)`. One logical change per commit. Push to `origin`. Never force-push a shared branch.
7. **Open the pull request** into `develop`, never into `staging` or `main`. Title includes the issue number. Body: what changed, why, verification and results, walk-through evidence (below), and `Closes #<issue>`. Copy the issue's labels and milestone, never invent labels, and assign `lmadisha`. Set these in the `gh pr create` call. Move the issue to `In Review`. Never merge, or call ready, a PR whose CI is red or pending, or that Codex has not reviewed (see Codex review).
8. **Close on merge, by hand.** `develop` is not the default branch, so `Closes #N` does not auto-close. After the user merges, close the issue with a comment naming the PR and move it to `Done`.

Use `gh` or the GitHub integration. If neither is authenticated, report the exact blocker and stop. Never fake an issue, push or PR. Creating the issue, setting its status, committing, pushing and opening the PR are pre-authorised for an approved task. Merging, approving, and closing or deleting issues or PRs need explicit user authorisation.

### Codex review

Codex reviews a PR on GitHub when it opens.

- Fix each point, or say in its thread why not.
- After pushing a fix, comment `@codex review` and wait for the new review.
- A notice that the usage limit is reached is not a review. Wait for the limit to reset, or ask the owner.

### Other rules

- A branch lives three days at most. Split bigger work.
- Bring the branch up to date with `develop` before opening a PR: rebase before the first push, merge `develop` in after it (force pushes are blocked). In `RELEASES.md`, Git keeps both sides without asking (`.gitattributes`): read its diff afterwards. A PR changes under 400 lines where possible and has one reviewer.
- Issue-branch PRs are squash-merged. Promotion PRs get a merge commit, never a squash or a rebase: Git would no longer see which commits were promoted, and the next promotion would conflict.
- One migration per pull request. Never edit a merged migration; write a new one.
- Never commit `.env` files, keys, build output, generated files or `graphify-out/`.
- After a merge, delete the branch and its worktree, and fast-forward local `develop`.

### Git hooks

Committed hooks in `.githooks/` are installed by the root `prepare` script (`core.hooksPath=.githooks`). Run `pnpm run prepare` to reinstall.

- `pre-commit` blocks commits on `main`, `master`, `staging` and `develop`, in any checkout or worktree. It also blocks a commit that changes, removes or renames a merged migration, whatever edited the file. CI runs the same check, `scripts/check-migrations.sh`.
- `pre-push` blocks every push whose remote destination is `main`, `master`, `staging` or `develop`.
- `pnpm run test:git-hooks` proves both hooks, the migration check and Claude Code's file protection.
- The command guard, `.claude/hooks/guard_bash.py`, checks every shell command an agent runs. It blocks force pushes, pushes to and commits on those four branches, skipping git hooks, hard resets, dropping a database, any database that is not local, and deleting the home or project folder with `rm`. It stops mistakes, not an agent that tries to get around it, so a rare shell form can still pass. It reads only the text of a command, any database address in the environment it inherits, and the address that `dbmate` would take from `.env` or an `--env-file`. It does not see other variables, scripts, aliases or programs that read `.env` themselves, and it assumes that every step works. If it blocks something the task needs, ask the user to run it.
- Claude Code loads the guard from `.claude/settings.json`. Codex loads it from `.codex/hooks.json`, but only after the owner trusts the project and approves the hook with `/hooks` in Codex.
- `pnpm run test:agent-hooks` proves the guard and Claude Code's end-of-turn type check. CI runs all hook tests.
- GitHub branch protection on those four branches is the second lock. Turn it on: require a PR, block direct pushes.
- Never bypass hooks with `--no-verify`. If a hook blocks you, fix the branch.

### Releases

Every push to `main` (a merged `staging` -> `main` PR) creates a git tag `vX.Y.Z`, made by `.github/workflows/tag-release.yml`. The version comes from the `VERSION` file.

Before the promotion PR into `main`:

1. Bump `VERSION` and `version` in the root `package.json` (semver: breaking = major, feature = minor, fix = patch).
2. In `RELEASES.md`, rename `[Unreleased]` to `[X.Y.Z] - date` and put a new, empty `[Unreleased]` above it. Check that **What's new** is in plain language for users and non-technical readers. Add the merged pull requests to **Technical changes**, for developers: `git log --first-parent --format='- %s' "$(git describe --tags --abbrev=0 origin/main)"..origin/develop`.
3. The workflow fails if the tag exists, `VERSION` and `package.json` differ, or `RELEASES.md` has no entry for the version. Fix by a new PR through `develop`.

### Post-merge graph refresh

After every merge, run `/graphify . --update` before new work. Check that `graphify-out/` was updated. If it fails, report the failure. `graphify-out/` is git-ignored: never commit or push it.

## Documentation

At the end of any task that implemented, changed, removed or decided something, and before committing, run `.claude/skills/document-maintainer/SKILL.md`. Docs ship in the same commit as the change.

Write each thing down once:

- What changed and why: the pull request and its commit message. There is no changelog file.
- What users notice: one plain-language line in `RELEASES.md`, under What's new, for every change in what a user sees or can do.
- What was decided and why: the line of that rule in `docs/decisions.md`, changed in place. Only if something was decided.

## Walk-through evidence

Every pull request proves the change works by going through the flow as a user would, before it is opened. Tests passing is not enough: the walk-through is there to catch what tests miss (wrong screen order, missing state, broken wiring, bad copy).

- Web screens: run the app and API locally and walk the flow with Playwright or the browser pane. Start from a clean session, with no cookies or storage from an earlier check. Screenshot each step, including the error, empty and loading states the change touches, in light and dark.
- Mobile screens: run the app in the iOS Simulator or an Android emulator and screenshot the same steps.
- API-only changes: the requests and responses for the happy path and the main error, run against the local API and the shared local database (no secrets, phone numbers or personal data in the output).
- Database-only changes: the migration applied, rolled back and reapplied, and the access-policy test output.
- Docs-only changes: no walk-through needed; say so in the PR.

Upload the screenshots to the PR as a comment or in the body, and list the steps followed. A mistake found during the walk-through is fixed before the PR opens. If a flow cannot be run yet (for example a provider is not chosen), say what was walked instead and why.

## Definition of done

- Reviewed by another person
- Tests pass, including the permission and access-policy tests the change touches
- Works on an entry-level Android phone and in a desktop browser, in light and dark mode
- Loading, empty, offline and error states are in place
- Money paths are tested in the payment provider's test mode
- The PR carries walk-through evidence (see Walk-through evidence)
- Docs updated if behaviour changed

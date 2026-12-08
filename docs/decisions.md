# Decisions

The record of what has been decided. Check here before inventing a business rule.
If the answer is not here, ask. Add a line, with the date and the reason, when you decide something new.

## Decided

| Date | Decision | Reason |
| --- | --- | --- |
| 2026-12-08 | **Provisional:** the minimum age is 18, held as `MIN_AGE_YEARS` in `packages/shared/src/constants.ts`. Open until issue #57 confirms it. `PATCH /v1/me` (S-05) returns `422 validation_failed` with `details.reason: under_minimum_age` below it. Age is whole years on the server's UTC date, and the birthday counts as the new age. Names are trimmed and at most `MAX_NAME_LENGTH` (60). A user with no type may also save their details (`account.manage`, own record), so `permissionsFor` shows `account.manage: own` for them. `GET /v1/me` returns `details_complete`, never the date of birth. S-05 ships without the photo (storage provider not chosen): a disabled "add photo" control stands in | Owner decision 2026-12-08. The date is not fixed by law in the docs, so one config value lets it change without touching code |
| 2026-12-08 | A signed-in user with no type may call `POST /v1/me/roles` to pick their first types, and `GET /v1/me` returns `200` with `types: []` for them. Afterwards `roles.switch` applies. A suspended user or an admin-only staff account cannot pick types this way. The rule lives in `can()`, and `permissionsFor` shows `roles.switch: own` to match | `docs/api.md` said "any signed-in user" and also `roles.switch`, which a user with no type does not hold. S-04 exists for exactly that user, and the app needs `types: []` to route to it |
| 2026-11 | Product name: Jeeker (Job + Seeker) | Chosen by the founder |
| 2026-11 | Launch in all South African cities, then expand abroad | Founder's plan |
| 2026-11 | Mostly one-time jobs. Recurring jobs are supported but secondary | Founder's plan |
| 2026-11 | Profiles replace CVs. A worker may offer several categories | The main difference from competitors |
| 2026-11 | The client pays at hire. The money is held and the worker is paid when the job is done | Protects both sides |
| 2026-11 | Fee is 15% of the job price, paid by the client on top. The worker receives the full price | Founder's decision |
| 2026-11 | The client sets a cap on the number of applicants per job | Founder's decision |
| 2026-11 | AI suggests; a person confirms every application, hire and rejection | Trust and legal safety |
| 2026-11 | Applicants are shown as a swipe view or a compact list | Founder's decision |
| 2026-11 | Cancellation rules follow the draft in the cancellation policy, pending legal review | A lawyer will review before launch |
| 2026-11 | Logo: direction 7, two profile cards under a magnifying glass, lowercase wordmark | Chosen by the founder |
| 2026-11 | Slogan "Seek. Job. Work." Work in progress | Not final |
| 2026-11 | Database is plain PostgreSQL with PostGIS, portable across AWS and GCP. Not Supabase | Avoid vendor lock-in |
| 2026-11 | Web and mobile release together. `apps/web` exists from the start | Founder's plan |
| 2026-11-15 | Escrow at hire and plain PostgreSQL win over the PR #1 foundation docs, which describe pay-after-completion and Supabase. Those docs are kept for reference (`docs/*-foundation.md`, `docs/product-requirements.md`, `database/001_*.sql`) and are superseded where they disagree | Founder confirmed during the PR #2 rebase |
| 2026-11 | Monorepo with pnpm workspaces | One place for shared types and the permission matrix |
| 2026-12-08 | Workspace tooling: admin is React on Vite, the API starts on `node:http` with no framework, ESLint flat config with `eslint-plugin-import-x` enforces the import rules in `docs/repo-map.md`, Vitest runs tests from the root | Smallest working choice per app. Rejected for now: an API framework (add when routing needs it), Turborepo (not needed at this size). Issue #42 |
| 2026-11 | Work in two-week sprints, 0 to 12, with a walking skeleton first | See docs/roadmap.md |
| 2026-11 | Git workflow matches lifeguard-app: issue, Backlog, branch from `develop`, PR into `develop`, hooks block `main` and `develop` | One workflow across projects. See business-decisions.md |
| 2026-11 | `document-maintainer` skill, `CHANGELOG.md` and `docs/business-decisions.md` keep docs current | Docs ship in the same commit as the change |
| 2026-11-15 | One token set. Colour, type and shape from `docs/design.md` (ultramarine `#2B3BF5`, Bricolage Grotesque plus the system font, pill buttons, true black). Role names and accessibility rules from the earlier `DESIGN.md`. Values live in `packages/design-tokens/src/tokens.ts` | Two docs disagreed. Founder chose "merge". Rejected: `DESIGN.md`'s `#2563EB` with Plus Jakarta Sans and DM Sans, as too generic |
| 2026-11-15 | No status badges. Status is a line of text; colour and an icon only when it needs attention | Founder's brief: no badges, gradients or template look. Feed-style like X and Instagram |
| 2026-11-15 | Every form control is drawn by Jeeker (date picker, select, checkbox, switch and the rest), on top of a real input. No browser or OS default pickers | Founder's brief. Same look on every phone and browser. See business-decisions.md |
| 2026-11-15 | Web uses a three-column social layout at 1024 and wider, an icon rail from 640, bottom tabs below | Founder's references: X, LinkedIn. Same rows and components as the phone |
| 2026-11-15 | Disabled controls use a quiet fill with readable text, not 40% opacity | Accessibility rule carried over from `DESIGN.md` |
| 2026-11-18 | Loading screen animation: the j's dot winks, and the magnifier glides over the j, magnifies it and bounces home. Built for mobile and web in issue #168 | Founder's idea, plus the wink seen through the lens. Reference videos in `docs/brand/` |
| 2026-11-18 | Web error pages use `docs/brand/logo-error.svg`: the j's dot becomes a red X (the `error` token), then the mark melts. Plays once, holds the melted state, and is still when reduced motion is on | Founder's idea. Rejected: "search comes up empty" (the magnifier searches, finds an X and drops), because the founder kept the melt |
| 2026-11-18 | The logo animations ship in the design v2 PR (#167, issue #166), not on a new branch from `develop` | `develop` has none of the brand files yet. Founder's choice |
| 2026-11 | Branches: `develop` (all PRs) -> `staging` -> `main` (production). No direct commits or pushes to any of them, no hotfix shortcut | Every change is integrated and tested in `develop` first. See business-decisions.md |
| 2026-11 | Every push to `main` creates a `vX.Y.Z` tag and a `RELEASES.md` entry for developers and non-technical readers | Users and the team can see what shipped, and when |
| 2026-12-08 | Issue #48 defers `id_verifications` to sprint 8, `category_requirements` until certificates need it, and the sign-in provider identifier and distance-search function until their contracts are defined | The approved seven-table schema covers the core loop through sprint 4. Verification follows the roadmap, category requirements depend on certificates, and provider identity and distance search need defined interfaces |
| 2026-12-08 | Use one required GitHub Actions check named `PR checks` on `develop`, `staging` and `main` | One dependency install covers lint, typecheck and tests, and one job reports any failure to branch protection. Issue #44 |
| 2026-12-08 | Add `Database checks` as a second required GitHub Actions check. Use dbmate 2.38.1 and PostgreSQL 16 client tools for the schema comparison before loading pgTAP | Detect migration, schema and policy failures on each protected branch. Ignore dump version comments so PostgreSQL patch versions can differ. Issue #45 |
| 2026-12-08 | Issue #43 builds the API on Node 22 slim and runs the esbuild bundle as the `node` user. `GET /health` reports HTTP liveness without authentication or dependency checks | Both stages use the same Node major version. Copying just the bundle avoids runtime workspace links, and the probe is available before the database or providers are configured |
| 2026-12-08 | The #51 starters select semantic colours with React Native appearance on mobile and CSS `light-dark()` on web and admin. Use the web display font stack and system fonts on native and admin. Check app hex literals in ESLint and run contrast in Vitest | Follow system appearance from first paint and verify both palettes with the existing workspace checks. Samples can render without loading fonts |
| 2026-12-08 | Issue #52 keys payments by booking reference and requires a separate idempotency key for each write. Message verification returns a typed charge event or failure. The fake uses operation-scoped retries and a simulated hold balance. | The API can test checkout, settlement and message verification without a provider or a new schema field. |
| 2026-12-08 | Issue #49 uses explicit API projections for private fields. Contact and exact job address sharing require a funded timestamp and a booking in funded, marked done, completed or disputed status | Row-level policies limit row access. The API owns field visibility and ends sharing after cancellation or refund |
| 2026-12-08 | Issue #49 scopes booking writes to the hiring client and authorized updates, with funding and ledger appends handled by trusted system workflows. Case and ledger visibility follow their separate admin permissions | Align database writes and money visibility with the API permission matrix and verified provider path |
| 2026-12-08 | Issue #49 limits the readonly role to catalogue data among core tables, enforces suspended actors' own-read access and leaves ID verification timing, launch admin levels and support chat access open | Sensitive reporting needs an agreed projection. Launch eligibility and support scope remain product decisions |
| 2026-12-08 | Issue #54 injects the payment verifier into the API server and caps raw webhook bodies at 1 MiB. Verification-only requests are safe to retry without an `Idempotency-Key`. | Bound buffering and test the HTTP path before wiring a real provider or applying events. Ledger writes will use the unique `provider_event_id` from issue #49. |
| 2026-12-08 | Issue #50 loads local placeholder categories and synthetic fixtures in one migrator transaction. Generate API row types from the live schema with `psql` and track the output | Reuse the local database tools and let CI typecheck without a running database |

| 2026-12-08 | Issue #168 uses the first screen layout as mobile readiness and hydration as web readiness. Expo SplashScreen owns the native stage, and React Native Animated and CSS keyframes run the vector mark at startup. | The starter has no font or data requests to wait for. The loading mark clears at readiness and can animate without JavaScript per frame. |
| 2026-12-08 | Hosting: Vercel for web and the API. Supabase is used only as managed PostgreSQL with PostGIS (no Auth, Storage, Realtime or client APIs). Reverses the 2026-11 "Not Supabase" row and the "any managed service (AWS or GCP)" wording; the portability rule stands | Owner decision for the test environment, issue #46. Fastest path to a running test environment. See business-decisions.md |
| 2026-12-08 | The API runs as a Vercel Node function that wraps `createApiHandler` from `apps/api/src/server.ts`. The Dockerfile stays for portability. The handler never reads `request.body`, so the webhook gets the raw stream | Reuse the existing routes and keep the container path. Issue #46 |
| 2026-12-08 | The test environment follows pushes to `develop` (Vercel production branch `develop`; migrations by `.github/workflows/test-environment.yml`). The docs named no branch; the issue text says `main`, which is production in the branch flow, and the live environment is out of scope | Changes are tested before `staging` and `main`. Open: owner to confirm. Issue #46 |
| 2026-12 | Level 3 applies to workers only. A client-only user with a payout token stays at level 2, and clients are capped at the Client L2 column | The matrix has no Client L3 column and the level table says "Workers only" (#63) |
| 2026-12 | `can()` takes an explicit owner id and party ids on the record. An "own" permission with no record is denied | Deny by default (#63) |
| 2026-12 | A suspended user keeps only read permissions on their own records. `GET /v1/me` reads `account.manage` with access `read` so a suspended user can see their status | `account.manage` also edits, and the suspension rule allows reading own data (#63) |
| 2026-12 | `GET /v1/me` admits any signed-in account. An account with an admin level but no client or worker type gets 200 with `no` on app permissions and its admin permissions. `can()` grants that read on its own record, so the route has no bypass. It is refused (403) only with neither a type nor an admin level | docs/api.md says any signed-in user (#63) |
| 2026-12-08 | API error `message` is an English fallback for developers. Apps show text from `packages/i18n` keyed by the error `code` | Rule 11 puts user-facing text in language files, and `docs/repo-map.md` keeps `apps/api` from importing `packages/i18n`. Codex review on PR #188 (#63) |
| 2026-12 | With no sign-in adapter configured, authenticated routes return 401 | Sign-in is not chosen yet (#61) |
| 2026-12-08 | Sign-in (#61) is built behind the `AuthAdapter` with a fake only. `POST /v1/auth/pin` and `POST /v1/auth/session` run without `can()` and return `422 validation_failed` for a bad phone or PIN, as `POST /v1/me/roles` now does too. The resend wait, PIN length and phone pattern live in `packages/shared/src/constants.ts`. Idempotency replays and the resend timer are held in memory per process. Production returns `503 sign_in_unavailable` until a provider is chosen. Local development uses `apps/api/src/dev.ts` | The provider is not chosen. The fake lets both apps be built and tested now. In-memory state is enough until the real provider and database exist |
| 2026-12-08 | **Open:** the web app keeps the session token in `localStorage` (`apps/web/src/token-storage.ts`). Move to an httpOnly cookie when the API and web share a domain. Mobile uses `expo-secure-store` | A cookie needs a shared domain, which is not set up. `localStorage` is readable by any script on the page, so the move matters before launch |
| 2026-12-08 | Wrong PINs are capped at `MAX_PIN_ATTEMPTS` (5) per number. After that verify returns `429 too_many_attempts` until a new PIN is requested, which still waits out the resend wait. State is in memory | Six digits can be brute-forced without a cap |
| 2026-12-08 | Every pull request carries walk-through evidence: Playwright or browser screenshots for web, simulator screenshots for mobile, request output for API-only work | Owner rule. Tests passed on PRs whose screens were never opened; a walk-through catches wiring and flow mistakes. Issue #195 |

## Open

| Question | Notes |
| --- | --- |
| Payment provider | Not chosen. Candidates: TradeSafe escrow with Ozow for pay-in, or Paystack. Get written confirmation that funds can be held for several days before choosing |
| Web framework | Next.js is assumed |
| Sign-in, storage, push, realtime and AI providers | Not chosen. Each sits behind an adapter |
| When ID verification is required | The permission matrix requires it before posting or applying. FR-02 says before a first hire or payout |
| Which admin levels exist at launch | Four are designed. Founders may start as super admin only |
| Whether support staff may read chats | Or only moderators and above |
| Auto-release window after a job is marked done | 48 hours is proposed |
| Launch category list | Local seed categories are placeholders pending issue #59 |
| Slogan | Work in progress |
| Small-size logo version | The current mark needs a simpler form below about 24px |

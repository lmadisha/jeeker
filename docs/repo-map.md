# Jeeker repo map

This is the short guide to where things live and where new things go. Update it
when an app, a package, another top-level folder or an import rule changes, not
for each new file. For the database folder, see `docs/database-structure.md`.

The repo is one monorepo using pnpm workspaces. Web and mobile launch together,
so anything both need lives in a shared package. Lines marked ASSUMED were
chosen before the repo existed: GitHub for hosting, Expo Router for mobile and
Next.js for web.

## Top level

| Directory                | What lives there                                                     | Read this first                            |
| ------------------------ | -------------------------------------------------------------------- | ------------------------------------------ |
| `apps/mobile`            | The Expo app for clients and workers                                 | `docs/screens.md`, `docs/design.md`        |
| `apps/web`               | The web app for clients and workers, with the same screens as mobile | `docs/screens.md`, `docs/design.md`        |
| `apps/admin`             | The admin console, a separate web app for your team                  | `docs/screens.md` (A-01 to A-11)           |
| `apps/api`               | The API service. The only program that talks to the database         | `docs/api.md`, `docs/pseudocode.md`        |
| `packages/shared`        | Types, the permission matrix, constants, money helpers               | `docs/permissions.md`                      |
| `packages/api-client`    | One typed client for the API, used by mobile, web and admin          | `docs/api.md`                              |
| `packages/design-tokens` | Colours, type, spacing and radius from the design guide              | `docs/design.md`                           |
| `packages/i18n`          | User-facing text, shared by mobile and web                           | Nothing                                    |
| `packages/payments`      | The payment provider interface and its adapters                      | `docs/pseudocode.md`                       |
| `database`               | Plain SQL: migrations, the schema file, seeds, tests and roles       | `docs/database-structure.md`               |
| `docs`                   | Product and technical docs, one file per topic. `docs/archive` holds replaced documents                       | `docs/decisions.md`                        |
| `scripts`                | Small scripts for types, checks and releases. `raw-colour.test.ts` guards app colours. | [`docs/design.md`](design.md#11-tokens-in-code) |
| `.claude`                | Claude Code settings, hooks, sub-agents, rules and skills            | `CLAUDE.md`                                |
| `.codex`                 | Runs the same command guard in Codex                                 | `AGENTS.md`                                |
| `.github`                | Automated checks and release tagging                                 | [CI setup](../.github/workflows/README.md) |

## Who may import what

Dependencies point one way.

```
apps/mobile ─┐
apps/web    ─┼─►  packages/api-client, design-tokens, i18n, shared
apps/admin  ─┘
apps/api    ──►  packages/shared, packages/payments, packages/design-tokens
packages/api-client ──► packages/shared
packages/payments   ──► packages/shared
packages/shared, design-tokens, i18n ──► nothing in this repo
```

- An app never imports from another app. Code that mobile and web both need moves to a package.
- Screens render their platform’s shared states. `packages/api-client/src/request-state.ts` supplies the request classifier and reachability signal to all three apps.
- Mobile and web subscribe through their `src/connectivity.ts` hooks. The shared API client stores eligible reads in `offline-cache.ts` and queues confirmed writes in `offline-queue.ts`. Each app’s session provider supplies device storage, checks reconnect while visible and clears signed-in data on sign-out.
- The core screen accessible-name and mobile pressable guards live in `apps/web/src/Accessibility.test.tsx`. See [accessibility in the design guide](design.md#101-accessibility).
- A package never imports from an app.
- `packages/shared`, `api-client`, `design-tokens` and `i18n` must run on a phone, in a browser and on a server. No Node-only, browser-only or React Native-only code.
- `packages/payments` is server-only. The fake provider is available to tests via `@jeeker/payments/testing`.
- Only `apps/api` connects to the database, file storage and outside services, and only it holds secrets.
- Outside services sit behind adapters in `apps/api/src/adapters/`, so a provider can be swapped without touching the business rules.
- Shared write response replays live in `apps/api/src/mutate.ts`. `mutate.test.ts` covers expiry, eviction and in-flight retries.
- Profile photo uploads go through `apps/api/src/accounts/photo.ts`. `storage.ts` defines object creation and signed reads, `storage.gcs.ts` wires the private bucket when configured, and `storage.fake.ts` stands in for local development and tests. Both basic-details screens use the typed upload in `packages/api-client`.
- Push delivery uses `apps/api/src/adapters/push.ts` with Expo and fake adapters. Device routes, storage and `notifyUser` live in `apps/api/src/devices/`. The API bundles the push copy from `packages/i18n/src/en.json`. Mobile registers from `apps/mobile/src/pushDevices.ts` and uses the typed client in `apps/mobile/app/account.tsx`. See the [Android verification steps](../apps/mobile/README.md#verify-push-on-android-fr-22).
- Android build and submission profiles live in `apps/mobile/eas.json`. [Android release build runbook](environments.md#android-release-build)
- Native pieces of our own live in `apps/mobile/modules/<name>/`, without JavaScript. Expo finds them by itself. `google-sign-in` (Kotlin, Android only) opens Google's sign-in and returns the ID token. It does not run in Expo Go: see the [Android test app](environments.md#android-test-app).
- Payout accounts (FR-15, W-14): `apps/api/src/payout-accounts/` calls `PaymentProvider.registerPayoutAccount` and stores only the returned token in `payout_accounts`. Bank details are never stored or logged, and the replay store holds a keyed hash. Web and mobile screens are `PayoutAccount.tsx`.
- Phone delivery uses `apps/api/src/adapters/phone.ts` for SMS (TextBee, with Twilio as fallback) and WAHA WhatsApp, over the HTTP helper in `email.http.ts`. `phone.fake.ts` supplies test and development delivery, and `phone.test.ts` checks the HTTP contracts. `apps/api/src/accounts/phone-codes.ts` renders copy from `packages/i18n/src/en.json` and shares `verification-code.ts` with email. Mobile channel selection and resend are covered in `apps/mobile/PhoneChannels.test.tsx`.
- Email delivery uses `apps/api/src/adapters/email.ts` with routed, SMTP and development-only fake options. Routed delivery uses `email.resend.ts` for sign-in and account security over HTTP (`email.http.ts`) and the shared SMTP transport in `email.smtp.ts` for Brevo payments and updates. `apps/api/src/email/` contains `codes.ts`, `layout.ts`, `templates.ts`, `examples.ts` and `preview.ts` with tests, including `email.routed.test.ts`. It bundles English copy from `packages/i18n/src/en.json` and light semantic colours from `packages/design-tokens`.
- Event email (#310) uses `apps/api/src/email/outbox.ts` and `outbox.test.ts`. The task in `apps/api/src/email/routes.ts` is called by `.github/workflows/email-outbox.yml`. Database event mappings and policies live in `database/migrations/20261218054241_create_email_outbox.sql` and `database/tests/email_outbox_access.test.sql`. Local verification evidence is in `docs/evidence/310/`.
- Sign-in and add phone (S-01 to S-03a) share `src/signin/` components in both apps. The add-phone and sign-in-email routes live alongside other app routes. The API persists attempts in `apps/api/src/accounts/sign-in-attempts.ts` and checks mobile readiness with `phone-gate.ts`. See [Account email](database.md#account-email).
- Email (S-05a) uses `apps/mobile/app/email.tsx` and `apps/web/app/email/page.tsx`. Each app shares its `src/EmailForm.tsx` with Settings. The cross-platform editor lives in `packages/api-client/src/email-editor.ts` and the API in `apps/api/src/accounts/`.
- Settings (S-16, NFR-10): both apps reuse their account details and role forms. `packages/api-client/src/settings-editor.ts` shares the settings request state. The account repository owns preference storage and the notification repository checks it before delivery. Each app's `src/RemoveGoogle.tsx` removes Google. The web and the Android app add it: each app's `signin/ConfirmGoogle.tsx` asks for a new code before its `signin/AddGoogle.tsx` adds it.
- Account erasure (S-16, NFR-07): `apps/api/src/accounts/erasure.ts` handles self-service deletion and storage recovery. The account repository issues and revokes sessions and persists cleanup receipts in PostgreSQL.
- Notifications (FR-22, S-07): `apps/api/src/notifications/` holds the list and mark-read routes and repositories. Each event's own repository writes its notification in its transaction and reports it to a sink that calls `notifyUser` after commit. `apps/*/src/Notifications.tsx` is S-07 and the bell, and mobile opens a tapped push through `apps/mobile/src/usePushNavigation.ts`.
- Earnings (FR-15, W-13): `apps/api/src/earnings/` holds the read-only route, `toEarnings` and the repositories. They read the worker's `ledger_entries` as the worker and sum per booking. `apps/*/src/Earnings.tsx` is W-13.
- The menu (#361): its items and rules are in `packages/shared/src/navigation.ts`, and its icons in `packages/design-tokens/src/icons.ts`. Each app's `src/me.tsx` holds the signed-in account, the side and the unread count. On the web, `apps/web/src/AppShell.tsx` and `app-shell.css` draw the menu around every page. On mobile, the tab pages are the `apps/mobile/app/(tabs)/` group and `src/TabBar.tsx` draws the tabs. All other mobile pages stay outside the group and open on top of it.
- Payments and receipts (FR-14, C-10): `apps/api/src/payments/` serves `GET /v1/me/payments` and `.../{id}/receipt` from the ledger, with Postgres and in-memory repositories. `apps/*/src/Payments.tsx` is C-10, with routes at `apps/*/app/payments/` and the mobile list in `(tabs)/payments/`.
- A-03 (ID documents and certificates) lives in `apps/admin/src/Verifications.tsx`, served by `apps/api/src/admin-verifications/`. W-04 and W-05 show a job's certificate requirements through `apps/*/src/JobRequirements.tsx`.

- A-03 (ID documents) lives in `apps/admin/src/Verifications.tsx`, served by `apps/api/src/admin-verifications/`.
- A-04 (jobs in review) lives in `apps/admin/src/Jobs.tsx`, served by `apps/api/src/admin-jobs/`.
- A-06 (open reports) lives in `apps/admin/src/Reports.tsx`, served by `apps/api/src/admin-reports/`.
- A-08 (categories and their requirements) lives in `apps/admin/src/Categories.tsx`, served by `apps/api/src/admin-categories/`.
- A-07 (users: search, history, suspend) lives in `apps/admin/src/Users.tsx`, served by `apps/api/src/admin-users/`.
- A-05 (disputes) lives in `apps/admin/src/Disputes.tsx` with `Disputes.test.tsx`; `apps/api/src/admin-disputes/` serves it with Postgres and in-memory repositories and a gated Postgres test. `apps/api/src/bookings/dispute-evidence.ts` checks upload key ownership on submission and staff reads. The API types and confirmation amounts are in `packages/shared/src/admin-disputes.ts`. The resolution migration and pgTAP suite are in `database/migrations/20261212203000_resolve_dispute.sql` and `database/tests/resolve_dispute.test.sql`.
- A-09 (audit log and staff levels) lives in `apps/admin/src/Audit.tsx`, served by `apps/api/src/admin-audit/`.
- A-02 payment alerts open `apps/admin/src/Reconciliation.tsx`. The task, latest-result route, comparison, repositories and integration tests live in `apps/api/src/reconciliation/`. The configured scheduler is `.github/workflows/payment-reconciliation.yml`.
- A-11 (failed payments) lives in `apps/admin/src/FailedPayments.tsx`, served by `apps/api/src/admin-failed-payments/`. The refund and payout dispatchers send what it puts back in the queue.
- A-01 and A-02 live in `apps/admin/src/AdminApp.tsx`, with styles and browser component tests beside it. The typed client reads the queue counts from `apps/api/src/admin-overview/`, which holds the route, repository implementations and tests.
- API code is grouped by feature: `apps/api/src/<feature>/` holds `<feature>.service.ts` (business rules), `<thing>.repository.ts` (interface and Postgres version), `<thing>.repository.fake.ts`, `routes.ts` (thin: parse, `can()`, service, send) and their tests. The first is `src/accounts/`. A new feature, such as jobs (#73), starts as `src/jobs/` in the same shape. `db.ts`, `http.ts` and `adapters/` stay at `src/`. Rules with no dependencies (age, validation, permissions) are plain functions in `packages/shared`.
- Money and scheduled-job code can use `createSystemDb` in `apps/api/src/db.ts`. Ledger reads and appends live in `apps/api/src/ledger/`, with matching fakes and tests. The ledger entry type and balance calculation live in `packages/shared/src/ledger.ts`.
- The local API entry `apps/api/src/dev.ts` serves test checkout on loopback and sends signed events to the webhook.
- The payment webhook in `apps/api/src/server.ts` verifies the original request bytes and calls `apps/api/src/payments/funding.service.ts`. Its PostgreSQL integration tests live alongside the service. The system pool is scoped to this route and the ledger append it uses.
- W-01 uses `apps/web/app/for-you/page.tsx` and `apps/mobile/app/(tabs)/for-you.tsx`. Each app’s `src/ForYou.tsx` uses `getRecommendedJobs` and shares its open-job rows with Browse jobs (`OpenJobList.tsx` on web and `OpenJobRow.tsx` on mobile). Candidate selection and ranking live in `apps/api/src/jobs/`.
- The [job-list performance check](job-list-performance.md) runs `scripts/measure-job-list.mjs` against the production web build and `apps/api/src/jobs/job-list-perf.fixture.ts`, which starts a loopback API with synthetic in-memory records.
- Browse jobs uses `apps/web/app/browse/page.tsx` and `apps/mobile/app/(tabs)/browse.tsx`. Each app's `src/BrowseJobs.tsx` calls `browseJobsFeed` from the shared API client and reuses its `src/location.ts` with `PostJob.tsx`. The feed query lives in `apps/api/src/jobs/`. W-03 filters live in each `BrowseJobs.tsx`. W-04 uses `apps/web/app/browse/[id]/page.tsx` and `apps/mobile/app/browse/[id].tsx`, each backed by `src/BrowseJobDetail.tsx` and the shared `getOpenJob` call.
- W-05 uses `apps/web/app/browse/[id]/apply/page.tsx` and `apps/mobile/app/browse/[id]/apply.tsx`. Each app’s `src/ApplyToJob.tsx` uses device location, `getOpenJob` and `getMe` to show the preview, then calls `applyToJob` with one retry key per visit. The application write stays in `apps/api/src/jobs/`. Mobile recovery coverage for Apply and Earnings lives in `apps/mobile/PrerequisiteRecovery.test.tsx`.
- W-06 uses `apps/web/app/applications/page.tsx` and `apps/mobile/app/applications.tsx`, backed by each app’s `src/MyApplications.tsx`. The shared client calls the list and withdrawal routes in `apps/api/src/jobs/`. Web interaction tests live in `apps/web/src/MyApplications.test.tsx`.
- My jobs routes live at `apps/web/app/jobs/page.tsx` and `apps/web/app/jobs/[id]/page.tsx`, with mobile equivalents at `apps/mobile/app/(tabs)/jobs/index.tsx` and `apps/mobile/app/jobs/[id].tsx`. Each app's `src/MyJobs.tsx` calls the shared API client and uses `src/PostJob.tsx` for the edit steps. `apps/web/src/MyJobs.test.tsx` covers job detail retry.

- C-04 uses `apps/web/app/jobs/[id]/applicants/page.tsx` and `apps/mobile/app/jobs/[id]/applicants.tsx`. Each app's `src/Applicants.tsx` calls `getJobApplicants` from the shared API client. The owner-scoped applicant query lives in `apps/api/src/jobs/`.
- W-12 uses `apps/web/app/certificates/page.tsx` and `apps/mobile/app/certificates.tsx`, with each app's `src/Certificates.tsx` reached from My categories. W-12 and S-06 share each app's `src/PrivateImageUpload.tsx`. The typed certificate calls reach `apps/api/src/certificates/`, with Postgres and in-memory repositories.
- S-06 uses `apps/web/app/verify-id/page.tsx` and `apps/mobile/app/verify-id.tsx`. Each app's `VerifyId.tsx` uses the shared API client. The API route and repositories live in `apps/api/src/id-documents/` and use the same private storage adapter as profile photos. Each app's `src/NotVerified.tsx` is the shared "Not allowed yet" state that links to S-06 when the API answers `id_not_verified`.
- S-10 uses `apps/web/app/workers/[id]/page.tsx` and `apps/mobile/app/workers/[id].tsx`. W-09 uses `apps/web/app/profile/page.tsx` and `apps/mobile/app/(tabs)/profile.tsx`. Each app's `src/WorkerProfile.tsx` and `src/MyProfile.tsx` call `getWorkerProfile` from the shared API client, and the C-04 applicant card links to S-10. The profile query lives in `apps/api/src/profiles/`, which follows the same shape as `src/jobs/`.
- Offering media uses each app's `src/OfferingMedia.tsx` from W-11 and the shared S-10/W-09 profile body. The typed upload and removal calls reach `apps/api/src/offerings/routes.ts`. Raw file validation lives in `apps/api/src/image-upload.ts`, and the two offering reads use `apps/api/src/offerings/media.ts` to sign the links.
- My categories, W-10 and W-11 use `apps/web/app/offerings/**` and `apps/mobile/app/offerings/**`, backed by each app's `src/Offerings.tsx`, which call `listMyOfferings` and `saveOffering` from the shared API client. The offering store lives in `apps/api/src/offerings/`.
- C-04 uses `apps/web/app/jobs/[id]/applicants/page.tsx` and `apps/mobile/app/jobs/[id]/applicants.tsx`. Each app's `src/Applicants.tsx` calls `getJobApplicants` from the shared API client. The owner-scoped applicant query lives in `apps/api/src/jobs/`. Fit scoring and applicant ranking live in `apps/api/src/matching/score.ts` (pure, reused by job recommendations).
- W-08 opens within S-11 on each platform. The booking API and shared client handle completion and proof uploads. Raw profile and proof images share validation in `apps/api/src/image-upload.ts`, and native uploads share compression in `apps/mobile/src/compressPhoto.ts`.
- S-14 uses `apps/web/app/bookings/[id]/review/page.tsx` and `apps/mobile/app/bookings/[id]/review.tsx`, with `src/BookingReview.tsx` in each app. The booking API owns submission and visibility, and the database migration and policy tests live under `database/`. Web component coverage is in `apps/web/src/Bookings.test.tsx`.
- S-11 and W-07/C-08 use `apps/web/app/bookings/[id]/page.tsx` and `apps/web/app/bookings/page.tsx`, with mobile routes at `apps/mobile/app/bookings/[id]/index.tsx` and `apps/mobile/app/(tabs)/bookings/index.tsx`. Each app's `src/Bookings.tsx` uses the typed booking reads and shared status grouping. S-11 calls the shared checkout client. Component coverage lives in `apps/web/src/Bookings.test.tsx` and `apps/mobile/Bookings.test.tsx`. The API checkout and booking reads live in `apps/api/src/bookings/`.
- Unpaid booking expiry runs in `database/migrations/20261210141938_expire_unpaid_bookings.sql`. Its policy and sweep tests are in `database/tests/booking_expiry.test.sql`.
- C-09 uses S-11 on both platforms, calls `confirmBooking` through the shared client and reads the worker's payout state from the booking. Settlement lives in the `release_bookings_and_queue_payouts` migration. Provider dispatch lives in `apps/api/src/payouts/dispatcher.ts`.
- Blocking (FR-20, S-15) uses the existing `ReportOrBlock.tsx` screens. `apps/api/src/blocks/` holds the routes, repositories and shared Postgres check, and `packages/api-client` exports `getBlock`, `blockUser` and `unblockUser`. The [database structure](database-structure.md) lists the migration and pgTAP tests.
- Reporting (FR-20, S-15) uses `apps/web/app/report/page.tsx` and `apps/mobile/app/report.tsx` with each app’s `src/ReportOrBlock.tsx`. `apps/api/src/reports/` handles the write, `packages/api-client` exports `createReport`, and `packages/shared/src/reports.ts` defines the contract. The migration and RLS test are listed in [database structure](database-structure.md).
- S-13 uses `apps/web/app/bookings/[id]/dispute/page.tsx` and `apps/mobile/app/bookings/[id]/dispute.tsx`, backed by each app’s `src/RaiseDispute.tsx`. The writes and booking status read use `apps/api/src/bookings/` and `packages/api-client`. The migration and access tests are in `database/migrations/20261212100000_create_disputes.sql` and `database/tests/disputes_access.test.sql`.
- S-12 uses `apps/web/app/bookings/[id]/cancel/page.tsx` and `apps/mobile/app/bookings/[id]/cancel.tsx`. Each app renders `src/CancellationQuote.tsx` using the typed API client. The booking API reads the original start and captured amounts, and `packages/shared/src/cancellation.ts` calculates the quote.
- Cancelling a funded booking (FR-17, #104) lives in `apps/api/src/cancellations/`: the repository settles the ledger, booking, queues and job in one system transaction, `RefundDispatcher` sends the queued refund, and `POST /v1/bookings/{id}/cancel` is in `apps/api/src/bookings/routes.ts`. S-12 confirms through `cancelBooking` in the shared client.
- C-07 uses `/bookings/[id]/payment` on web and mobile. The corresponding `src/PaymentWaiting.tsx` components use `getBooking` and `pollBooking` from `packages/api-client` and the status mapping from `packages/shared/src/bookings.ts`.
- C-04 uses `packages/shared/src/undo.ts` for the rejection countdown, undo and flush. Both apps use `rejectApplication` from the shared API client. The write shares the shortlist route and repository checks in `apps/api/src/jobs/`.
- C-05 uses `apps/web/app/jobs/[id]/shortlist/page.tsx` and `apps/mobile/app/jobs/[id]/shortlist.tsx`. Each app’s `src/Shortlist.tsx` shares the C-04 rendering and loads the API-backed flag. Both screens write through `setShortlisted` in the shared API client and the owner-scoped mutation in `apps/api/src/jobs/`.
- C-06 uses `/jobs/[id]/applicants/[applicationId]/hire` on both apps. Each `src/ConfirmHire.tsx` loads the job and applicant through the shared API client, then uses `hireApplication`. The write and checkout call live in `apps/api/src/bookings/`. Jobs and bookings share the replay logic in `apps/api/src/mutate.ts`.

The API image recipe is in `apps/api/Dockerfile` and builds from the repository
root. The runtime stage copies the single esbuild bundle. See the
[API README](../apps/api/README.md) for the local build and smoke test.

S-08 and S-09 use `apps/{web,mobile}/app/chats/`, with the mobile list in
`apps/mobile/app/(tabs)/chats/`, and each app's
`src/Chats.tsx`, `src/ChatThread.tsx` and `src/useChatVisible.ts`.
`apps/api/src/chat/` owns party-scoped reads and sends with Postgres and
in-memory repositories. `packages/shared/src/chat.ts` defines the contracts.
`packages/api-client/src/chat-session.ts` shares polling and optimistic sends.

## Where does it go?

| You are adding                                   | It goes in                                                                                                                                                                                       | Also update                                                                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| A screen                                         | Both `apps/mobile/app/` and `apps/web/app/`, unless the task names one. A mobile tab page goes in `app/(tabs)/` and is named in its `_layout.tsx`                                                | `docs/screens.md` if the screen is new                                                                                                      |
| Logic a screen needs on both platforms           | `packages/api-client` for data, `packages/shared` for rules. Phone formatting and validation for S-02 live in `packages/shared/src/phone.ts`                                                     | Nothing                                                                                                                                     |
| S-02 country copy and browser component coverage | `packages/i18n/src/en.json` for labels and country names, `apps/web/src/signin/Phone.test.tsx` for coverage                                                                                      | `docs/screens.md`                                                                                                                           |
| A reusable button, field or card                 | `src/components/` in the app. Mobile and web each have their own Select, DateField, TimeField, NumberField and Stepper. Pure calendar and time helpers live in `packages/shared/src/calendar.ts` | Nothing                                                                                                                                     |
| A colour, size or font                           | `packages/design-tokens`, font files in its `fonts/`. Web and console import `@jeeker/design-tokens/fonts/fonts.css`, the phone loads the TTF files in `apps/mobile/app/_layout.tsx`             | `docs/design.md`                                                                                                                            |
| User-facing text                                 | `packages/i18n/en.json`                                                                                                                                                                          | Nothing                                                                                                                                     |
| An endpoint                                      | `apps/api/src/<feature>/routes.ts`, logic in `<feature>.service.ts`, client method in `packages/api-client`                                                                                      | `docs/api.md`                                                                                                                               |
| A business rule about money or hiring            | `apps/api/src/services/`                                                                                                                                                                         | `docs/pseudocode.md`, `docs/decisions.md`                                                                                                   |
| A permission                                     | `packages/shared/src/permissions/matrix.ts`                                                                                                                                                      | `docs/permissions.md`                                                                                                                       |
| A fee rate or policy number                      | `packages/shared/src/constants/`                                                                                                                                                                 | `docs/decisions.md`                                                                                                                         |
| An outside service (sign-in, storage, push, AI)  | An adapter in `apps/api/src/adapters/`                                                                                                                                                           | `docs/decisions.md`                                                                                                                         |
| A payment provider                               | `packages/payments/src/adapters/`                                                                                                                                                                | `docs/decisions.md`                                                                                                                         |
| A table, column, index or policy                 | A new file in `database/migrations/`                                                                                                                                                             | `docs/database.md`                                                                                                                          |
| A database policy test                           | `database/tests/*.test.sql`                                                                                                                                                                      | `system_role_access.test.sql` covers funding access. `bookings_settlement.test.sql` covers settlement checks |
| The database RLS coverage check                   | `database/tests/rls_coverage.test.sql` | Public-table RLS, documented exceptions and the behavioural test inventory |
| A manual database query plan check               | `database/tests/perf/`                                                                                                                                                                           | Run `current_api_actor.sql` manually on a disposable database                                                                               |
| Reference data such as categories                | A data migration, plus `database/seeds/reference/`                                                                                                                                               | Nothing                                                                                                                                     |
| An admin page                                    | `apps/admin/src/pages/`                                                                                                                                                                          | `docs/screens.md` if new                                                                                                                    |
| A decision that settles an open question         | `docs/decisions.md`                                                                                                                                                                              | The doc it affects                                                                                                                          |
| A document that another one replaces | `docs/archive/`, moved with `git mv`. Its first line names the replacement | `docs/README.md` |

## Names

| Thing | Style | Example |
| --- | --- | --- |
| Folders, and routes in `app/` | Lowercase with hyphens | `api-client`, `verify-id.tsx` |
| React components | PascalCase | `BrowseJobs.tsx` |
| Hooks | camelCase, starting with `use` | `useChatVisible.ts` |
| Other TypeScript files | Lowercase with hyphens. A dot separates the role | `offline-queue.ts`, `account.service.ts` |
| Tests | Name of the file or feature, plus `.test` | `Bookings.test.tsx` |
| Database tables | snake_case, plural | `ledger_entries` |
| Environment variables | UPPER_SNAKE_CASE | `EMAIL_PROVIDER` |

## What never goes in the repo

- `.env` files, keys and tokens. Commit `.env.example` with names only.
- Build output, `node_modules` and generated bundles.
- ID documents, bank details or real user data, including in tests and seeds.
- Edits to a migration that has already been merged.

## Generated files

These are produced by a command. Do not edit them by hand.

| File                                          | Produced by                                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `database/schema/schema.sql`                  | `dbmate up`, after every migration                                                                   |
| `packages/shared/src/types/database.types.ts` | `pnpm gen:types`, after any schema change. Track the generated row types for API and CI typechecking |
| `pnpm-lock.yaml`                              | `pnpm install`                                                                                       |

The [Sprint 11 security review](security-review.md) records API privacy and rate-limit findings.

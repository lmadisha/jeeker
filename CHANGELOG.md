# Changelog

All notable changes to Jeeker. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Newest first.
Group entries as Added / Changed / Fixed / Removed / Noted and name the files.

## [Unreleased]

### Added

- #106 adds A-05 in `apps/admin/src/Disputes.tsx` and its three routes in `apps/api/src/admin-disputes/`. `20261212203000_resolve_dispute.sql` reads case material and atomically records the decision, balanced ledger, dispatch queues and audit entry. `packages/shared/src/admin-disputes.ts` and `packages/api-client` supply the web console contract.

- #101 adds W-13 Earnings (FR-15) on web and mobile (`apps/*/src/Earnings.tsx`, routes at `apps/*/app/earnings`), linked from the signed-in home for workers. `apps/api/src/earnings/` serves `GET /v1/me/earnings` under `bookings.view`, with Postgres and in-memory repositories, and sums the worker's `ledger_entries` per booking. `packages/shared/src/earnings.ts` holds the response types and `getEarnings` is in `packages/api-client`. No migration.
- #96 adds C-10 (FR-14), reached from My bookings for clients: `apps/*/src/Payments.tsx` lists every charge and refund and opens a receipt, and web has Print receipt. `apps/api/src/payments/` serves `GET /v1/me/payments` and `GET /v1/me/payments/{id}/receipt` from the ledger under `bookings.view`, with Postgres and in-memory repositories and a gated integration test. `listPayments` and `getPaymentReceipt` are in `packages/api-client`. No migration.
- #100 adds W-14 (FR-15): `apps/web/src/PayoutAccount.tsx` and `apps/mobile/src/PayoutAccount.tsx` take a worker's bank details, show "Payout account saved" with Replace and clear the fields after saving. They are linked from home and My profile. `apps/api/src/payout-accounts/` serves `POST` and `GET /v1/me/payout-account`: the details go to the new `PaymentProvider.registerPayoutAccount` (`packages/payments`) and only the token is stored. `20261212191000_create_payout_accounts.sql` adds `payout_accounts` with no bank detail columns, covered by `payout_accounts_access.test.sql`. The payout dispatcher is unchanged and does not read the token yet.
- #120 adds A-09 (FR-23, NFR-08): `apps/admin/src/Audit.tsx`, reached from the overview by a super admin, shows the audit log (staff actions and ledger movements, newest first, 50 at a time, filterable) and a Staff list to grant, change or remove an admin level or add staff by user ID. `apps/api/src/admin-audit/` serves `GET /v1/admin/audit-log`, `GET /v1/admin/staff` and `PUT /v1/admin/users/{id}/admin-level`. `20261212190000_open_audit_actions.sql` replaces the audit action list with a format check, so a new audited action no longer needs a migration, and adds `public.set_admin_level()`, which changes the level and writes the audit row in one transaction. Existing pgTAP checks that relied on the old list now test the format.
- #72 adds certificate decisions to A-03 (FR-04) and the apply check. `apps/api/src/admin-verifications/` serves `/v1/admin/certificates/{id}/image` and `.../decision` and lists pending certificates in the queue. Applying without an approved certificate for an active requirement returns `409 requirement_missing` (`apps/api/src/jobs/`). W-04 and W-05 list the requirements (`apps/*/src/JobRequirements.tsx`). `20261212170000_certificate_decision.sql` extends the audit actions and notices and adds `admin_pending_certificate_count()`, covered by `certificate_decision_access.test.sql`.
- #117 adds A-04 (FR-23): `apps/admin/src/Jobs.tsx`, reached from the Jobs in review tile, lists held jobs and releases or removes them with a reason. `apps/api/src/admin-jobs/` serves `GET /v1/admin/jobs/in-review` and `POST /v1/admin/jobs/{id}/decision`, which sets the status, writes the audit row and notifies the client in one transaction. `20261212180000_job_review_decision.sql` lists every audited action in the `audit_log` check, adds the `job_released` and `job_removed` notices with their own policy, and adds `job_decided_by_actor`. `job_review_access.test.sql` covers the policies.
- #66 adds the ID part of A-03 (FR-02): `apps/admin/src/Verifications.tsx` lists pending ID documents, shows the image and approves or rejects with a reason. `apps/api/src/admin-verifications/` serves `GET /v1/admin/verifications`, `GET .../{id}/image` (300-second signed link) and `POST .../{id}/decision`, and `GET /v1/admin/overview` gains `pendingVerifications`. `20261212160000_create_audit_log.sql` adds the append-only `audit_log`, `admin_pending_id_document_count()` and the `id_document_approved` and `id_document_rejected` notifications, covered by `audit_log_access.test.sql`.
- #67 blocks transactions until the ID is verified (FR-02). `denialReason` in `packages/shared/src/permissions/can.ts` and `sendDenied` in `apps/api/src/http.ts` make `apps/api/src/jobs`, `bookings` and `chat` routes return `403 id_not_verified` for a level-1 user. `apps/*/src/NotVerified.tsx` shows "Not allowed yet" with a link to S-06 on Post job, Apply, Applicants, Confirm hire, Chats and Bookings. `applicants.notAllowed`, `postJob.notAllowed` and `applyNotAllowed` in `packages/i18n/src/en.json` now say wrong role.

- #116 adds staff-only phone and PIN sign-in and queue counts in `apps/admin/src/AdminApp.tsx`. `apps/api/src/admin-overview/` serves the permission-checked overview through PostgreSQL or the development fake, and `database/seeds/dev/01_users.sql` adds a demo super admin.
- #110 adds the S-15 block switch in web and mobile `ReportOrBlock.tsx`, the block API and repositories in `apps/api/src/blocks/`, and the shared client methods. The apply, chat, shortlist and hire repositories enforce blocks in either direction. `20261212142000_create_blocks.sql` and `blocks_access.test.sql` cover persistence and access.

- #109 adds S-15 reporting from profiles, Browse and chat on web and mobile (`apps/*/src/ReportOrBlock.tsx`). `apps/api/src/reports/` and `packages/api-client/src/index.ts` handle creation and retry, and `20261212141000_create_reports.sql` stores one open report per reporter and target with reporter and admin access.
- #71 adds W-12 in `apps/*/src/Certificates.tsx`, reached from My categories, with a photo picker and retry flow shared with ID upload. `apps/api/src/certificates/` provides scoped listing and retry-safe submission. `20261212150000_create_certificates.sql` adds requirements, private certificate metadata and decision guards, covered by `certificates_access.test.sql`.

- #65 adds S-06 on web and mobile (`apps/*/src/VerifyId.tsx`), shared upload and status calls in `packages/api-client`, and private ID storage and status in `apps/api/src/id-documents/`, wired in `apps/api/src/vercel.ts`. The `20261212140000_create_id_documents.sql` migration adds submission history, one pending row per owner, decision validation and restricted storage-path access covered by `id_documents_access.test.sql`.

- #105 adds S-13 on web and mobile, with optional evidence photos and confirmation before freezing a payout (`apps/*/src/RaiseDispute.tsx`, `apps/*/src/Bookings.tsx`). The booking API records disputes atomically with the status change (`apps/api/src/bookings/`, `20261212100000_create_disputes.sql`). The database and integration tests cover the overdue release skip.

- #80 adds W-06 on web and mobile (`apps/*/src/MyApplications.tsx`) and worker-owned application history and withdrawal in `apps/api/src/jobs/`. The shared API client exposes both operations. Withdrawal removes the entry from the client’s applicant list.
- #104 lets the client or the worker confirm a cancellation (FR-17, S-12). `POST /v1/bookings/{id}/cancel` in `apps/api/src/bookings/routes.ts` takes the refund the user was shown and requires an `Idempotency-Key`. `apps/api/src/cancellations/` settles the ledger, booking, refund and payout queues and job in one system transaction, and `RefundDispatcher` sends the refund through the provider after commit and on a 60-second sweep (wired in `server.ts` and `dev.ts`). `database/migrations/20261212120000_create_booking_refunds.sql` adds `booking_refunds`, narrow system grants and a job transition guard, and the `cancellation` notification kind, with `database/tests/booking_refunds.test.sql`. `cancelBooking` is in `packages/api-client`, and S-12 confirms on `apps/*/src/CancellationQuote.tsx`.
  - `guard_offering_update` now tests the role before calling `current_api_actor()`, so the system role can update an offering. The rule for `jeeker_app` is unchanged.
- #103 adds read-only cancellation quotes (FR-17, S-12) to `apps/api/src/bookings/` and `packages/api-client/src/index.ts`. `packages/shared/src/cancellation.ts` calculates the split using the original start. `apps/*/src/Bookings.tsx` opens `CancellationQuote.tsx` on web and mobile.
- #108 publishes lone reviews when their window closes and shows them on S-10. `20261212130000_close_review_windows.sql` adds `close_review_windows()` and the hourly pg_cron job `close-review-windows`, and adds `author_first_name` to `published_reviews`; `close_review_windows.test.sql` covers it. `GET /v1/workers/{id}/profile` replaces `reviews` with `recent_reviews` (latest three, `{ stars, comment, author_first_name, created_at }`), shown in `apps/*/src/WorkerProfile.tsx`. `POST /v1/tasks/close-review-windows` is not built.

- #107 implements paired booking reviews in `apps/api/src/bookings/` and S-14 in `apps/*/src/BookingReview.tsx`. `20261212110000_create_reviews.sql` sets the 14-day deadline, adds review policies and publishes both submissions together. `reviews_access.test.sql` covers visibility and rating updates. Profiles and open job detail use published reviews.

- #253 lists every environment variable the API, web, mobile and tests read in `.env.example`, grouped by app. Live money switches default off, and optional values are commented out because an empty `APP_RETURN_URL` stops the API.
- #83 adds ranked applicant cards with swipe, keyboard actions on web and five-second rejection undo on web and mobile (`apps/*/src/Applicants.tsx`, `packages/shared/src/undo.ts`). The owner-scoped reject endpoint in `apps/api/src/jobs/` clears the shortlist.
- #114 adds device registration, token transfer, sign-out removal and a mobile test push. The API routes and sender live in `apps/api/src/devices/`. The Expo and fake providers live in `apps/api/src/adapters/`. Mobile uses `apps/mobile/src/pushDevices.ts` and `apps/mobile/app/account.tsx`. Migration `20261211100000_create_device_tokens.sql` adds the device table and policies.
- #115 adds notifications for a new application, a hire, a confirmed payment and a chat message (FR-22, S-07). `database/migrations/20261211120000_create_notifications.sql` adds `notifications` with row-level security, covered by `database/tests/notifications_access.test.sql`. `apps/api/src/notifications/` adds `GET /v1/notifications` and `POST /v1/notifications/read`. The job, booking, chat and `funding.service.ts` paths write the row in their own transaction and push after commit. Chat pushes show a generic alert with the job title. `apps/*/src/Notifications.tsx` adds S-07 and a bell with the unread count, and `apps/mobile/src/usePushNavigation.ts` opens a tapped push. `listNotifications` and `markNotificationsRead` are in `packages/api-client`, text in `packages/i18n/src/en.json` and constants in `packages/shared/src/constants.ts`.

- #112 adds job-labelled Messages and Conversation screens on web and mobile (`apps/*/app/chats/`, `Chats.tsx`, `ChatThread.tsx`). The chat API in `apps/api/src/chat/` and the shared API client handle private message reads, polling and retry-safe sends. `20261211071429_create_messages.sql` adds message storage and RLS with `messages_access.test.sql` coverage.

- #84 adds the saved applicant shortlist to C-04 and C-05 on web and mobile (`apps/*/src/Applicants.tsx`, `Shortlist.tsx`). `apps/api/src/jobs/` adds the shortlist mutation and returns the stored flag in applicant cards. The shared client exposes `setShortlisted`.
- #113 adds funded counterparty contact details to booking detail in `apps/api/src/bookings/`, the shared API contract in `packages/shared/src/bookings.ts`, and S-11 in `apps/*/src/Bookings.tsx`.

- #69 adds category photos and clips to W-11, S-10 and W-09 through `apps/*/src/OfferingMedia.tsx`. Upload and removal live in `apps/api/src/offerings/`, with signed URLs on both reads. `database/migrations/20261211011837_create_offering_media.sql` adds the table and RLS, covered by `database/tests/offering_media_access.test.sql`.

- #70 adds `GET /v1/workers/{id}/profile` (`apps/api/src/profiles/`, `packages/shared/src/profiles.ts`, `getWorkerProfile` in `packages/api-client`), S-10 at `/workers/[id]` and W-09 at `/profile` on web and mobile (`src/WorkerProfile.tsx`, `src/MyProfile.tsx`). C-04 applicant cards link to S-10, and the signed-in home links workers to W-09. Reviews stay empty until FR-19.
- #68 lets a worker add a category and edit its offering (FR-03). `apps/api/src/offerings/` adds `GET /v1/me/offerings` and `PUT /v1/me/offerings/{categoryId}`, `packages/api-client` adds `listMyOfferings` and `saveOffering`, and `apps/web/src/Offerings.tsx` and `apps/mobile/src/Offerings.tsx` add W-10, W-11 and a My categories list. The limits are in `packages/shared/src/constants.ts`. No migration.
  - Review fixes normalize stored availability in the API, reject a zero rate, and share saved offerings with jobs in the local API without PostgreSQL.

### Changed

- #125 ranks applicants by a plain score (FR-26). `apps/api/src/matching/score.ts` is new and pure. `apps/api/src/jobs/job.repository.postgres.ts` returns distance, availability, cancellations and the category average rating for scoring. `apps/api/src/jobs/routes.ts` orders `GET /v1/jobs/{id}/applicants` pending first by score, then hired, then rejected. Weights and the default rating are in `packages/shared/src/constants.ts`. The response shape is unchanged. Docs: `docs/api.md`, `docs/decisions.md`. Docs: `docs/api.md`, `docs/decisions.md`, `docs/business-decisions.md`, `docs/repo-map.md`, `docs/file-structure.md`, `RELEASES.md`.

- #220 returns mobile users to the app after checkout. `POST /v1/applications/{id}/hire` and `POST /v1/bookings/{id}/checkout` accept `return_to: "app" | "web"` (`apps/api/src/bookings/`), the API builds the app URL from `APP_RETURN_URL` (default `jeeker://`), `packages/api-client` passes it, and `apps/mobile/src/ConfirmHire.tsx` and `Bookings.tsx` open checkout with `openAuthSessionAsync`, which replaces the Android `AppState` workaround. The dev checkout (`apps/api/src/dev.ts`) redirects to the app URL.

- #95 adds the payment deadline and pg_cron sweep in `database/migrations/20261210141938_expire_unpaid_bookings.sql`. `apps/api/src/bookings/` returns `payment_window_closed` for expired checkout. `apps/*/src/PaymentWaiting.tsx` and `Bookings.tsx` show the deadline and close checkout when time runs out.

- #102 shows the automatic release countdown to the worker as well as the client on S-11 (`apps/web/src/Bookings.tsx`, `apps/mobile/src/Bookings.tsx`). `database/tests/booking_release.test.sql` proves the sweep leaves overdue disputed and cancelled bookings untouched. FR-16 runs through pg_cron from #99, so `POST /v1/tasks/auto-release` is not built.

### Fixed

- #84 disables C-04 shortlist navigation in `apps/*/src/Applicants.tsx` while a shortlist write is pending.
- #113 uses opaque account IDs for local fake sign-in in `apps/api/src/accounts/user.repository.fake.ts` so applicant IDs cannot expose phone numbers.

- #122 refreshes For you when it regains focus in `apps/mobile/src/ForYou.tsx`. The recommendation fake in `apps/api/src/jobs/job.repository.fake.ts` uses saved offering distance and days.
- #70 keeps mobile profile prompts and edit actions reachable by scrolling (`apps/mobile/src/MyProfile.tsx`, `WorkerProfile.tsx`) and shares saved offerings with the local profile fake (`apps/api/src/dev.ts`, `profiles/profile.repository.fake.ts`).
- #70 review fixes account lookup retries in both `MyProfile.tsx` screens and refreshes the mobile profile on focus in `apps/mobile/src/WorkerProfile.tsx`.
- #95 review lets clients rehire the same pending application after expiry and blocks stale hire replays in `apps/api/src/bookings/`. The expiry migration preserves booking history and the checkout deadline is passed to `packages/payments`.
- #99 review adds bounded provider retries in `apps/api/src/payouts/dispatcher.ts`, isolates failed bookings in the release migration, and expands booking integration and pgTAP coverage. The CI workflow unschedules release before integration tests, and Compose uses the pinned amd64 database image.
- #98 review updates `apps/api/src/bookings/` and `apps/api/src/adapters/storage*` to check proof uploads before reading the image, write storage before the insert transaction, and attempt cleanup on rejection. Mark-done retries read the latest booking. The API tests isolate PostgreSQL transactions and pgTAP verifies the proof photo policies.

### Noted

- `docs/decisions.md`, `docs/business-decisions.md`, `AGENTS.md`: TradeSafe is the escrow and payment provider, still behind `packages/payments`. The open questions for TradeSafe are listed under Open; the adapter is #225 (#224).
- `docs/requirements.md`: NFR-15 records that client and worker flows have the same features on web and mobile at launch, with the admin console web only. `docs/features.md`, `docs/permissions.md`, `docs/screens.md` and `docs/decisions.md` reference it, list where the two platforms differ and add three open decisions (parity exceptions, browser floor, public pages) (#204).
- `AGENTS.md`, `CLAUDE.md`: every pull request carries walk-through evidence (screenshots or request output) from going through the changed flow (#195).
- `AGENTS.md`, `CLAUDE.md` aligned: walk-through step in the workflow, CLAUDE.md points to AGENTS.md for git rules instead of repeating them, rebase rule matches the force-push hook (#195).
- `docs/business-decisions.md`: narrative entry for the walk-through evidence rule (#195).

### Added

- #122 adds rule-based job recommendations to `apps/api/src/jobs/` and `packages/api-client/src/index.ts`. `apps/*/src/ForYou.tsx` shows the results on web and mobile using shared Browse jobs rows.

- #99 adds C-09 to web and mobile `Bookings.tsx`, the confirmed-booking route in `apps/api/src/bookings/`, and the dispatcher in `apps/api/src/payouts/`. The payout migration adds atomic settlement, the outbox and pg_cron scheduling. `database/docker/Dockerfile`, Compose and CI use the same database image.

- #98 adds W-08 and completion details to `apps/*/src/Bookings.tsx`, backed by mark-done and proof photo routes in `apps/api/src/bookings/`. Shared types, API calls and copy support both apps. The `set_auto_release_and_proof_photos` migration sets the 48-hour deadline and protects proof photo rows, with pgTAP and API coverage.

- #97 review adds checkout resume in `apps/api/src/bookings/` and `server.ts`, with the response type in `packages/shared/src/bookings.ts` and the request in `packages/api-client/src/index.ts`. On both platforms, `Bookings.tsx` opens checkout from S-11 and offers historical booking roles in My bookings. Checkout messages live in `packages/i18n/src/`.

- #97 adds Booking detail and My bookings on web and mobile in `apps/*/src/Bookings.tsx` and `app/bookings/`. `apps/api/src/bookings/` adds the party-scoped list and expands detail. The typed client, status grouping and English copy live in `packages/api-client`, `packages/shared/src/bookings.ts` and `packages/i18n/src/en.json`.

- FR-14 (#92) adds the C-07 payment waiting route to web and mobile, a party-scoped booking read in `apps/api/src/bookings/`, and a signed local test checkout in `apps/api/src/dev.ts`. Mobile checkout uses `expo-web-browser`.

- `apps/api/src/payments/`, `server.ts` and `database/migrations/20261209134128_let_system_fill_jobs.sql`: verified payment funding, with the hold and the booking, application and job status updates in one system transaction. Added route, integration and system-role coverage (#93).

- `CANCELLATION` constants and `cancellationSummary()` in `packages/shared/src/constants.ts`, with `cancellation.test.ts`. The C-06 cancellation summary is filled from them, not hard-coded in `en.json` (Codex review, #91).
- C-04 Hire and C-06 Confirm hire on web and mobile in `apps/*/src/Applicants.tsx` and `ConfirmHire.tsx`. Added the hire API and tests in `apps/api/src/bookings/`, a typed client call, and the one-live-booking index and pgTAP coverage in `database/` (#91).
- Added `20261209111028_add_ledger_entry_limits.sql` and `ledger_balance.test.sql` for per-booking ledger limits and funded totals. Added the system pool in `apps/api/src/db.ts`, the retry-safe ledger repository and tests in `apps/api/src/ledger/`, and shared balance arithmetic in `packages/shared/src/ledger.ts` (#94).
- C-04 applicant cards show profile photos with initial fallbacks in `apps/*/src/Applicants.tsx`. The owner-scoped endpoint in `apps/api/src/jobs/` returns short-lived signed links under `worker.photo_url` (#211).
- `apps/api/src/adapters/storage*.ts` and `apps/api/src/accounts/photo.ts`: private Google Cloud Storage with create-only uploads and signed reads. `GET /v1/me` returns a signed photo URL. Both `BasicDetails.tsx` screens compress and upload optional profile photos through the typed API client. Mobile uses the system photo picker, so it asks for no photo library permission (#211).
- C-04 compact applicant list in `apps/*/src/Applicants.tsx` and the `/jobs/[id]/applicants` routes, linked from C-03 in `MyJobs.tsx`. Added the owner-scoped GET endpoint in `apps/api/src/jobs/` and `server.ts`, a typed API client call, shared card type, English copy and API, repository and web tests (#82).
- `database/roles/roles.sql` and `database/migrations/20261209072642_separate_system_role.sql`: add a dedicated system role for funding and ledger writes, require a verified hold for the full client payment before funding, and enforce booking currency on ledger inserts. Added `database/tests/system_role.test.sql` and the manual actor query plan check in `database/tests/perf/current_api_actor.sql` (#181). Funding is allowed only from `awaiting_payment`. Follow-ups filed: #206, #207.
- W-04 application entry and W-05 on web and mobile in `BrowseJobDetail.tsx`, `ApplyToJob.tsx` and the `/browse/[id]/apply` routes. Added caller-specific job detail, the retry-safe application endpoint in `apps/api/src/jobs/`, shared types, client calls, English copy and application tests (#79).
- W-03 filters and W-04 public job detail in `apps/*/src/BrowseJobs.tsx`, `BrowseJobDetail.tsx` and the new `/browse/[id]` routes. Added matching API, client, shared types, English copy and tests (#76).
- Optional area on post, edit and client job detail in `apps/*/src/PostJob.tsx` and `MyJobs.tsx`. Added `jobs.area` and its update grant in `database/migrations/20261208233000_add_job_area.sql`, with a grant assertion in `jobs_access.test.sql` (#76).
- W-02 Browse jobs on web and mobile (`apps/*/src/BrowseJobs.tsx`, the `/browse` routes and signed-in home). Browse and posting share each app's `src/location.ts` (#75).
- `GET /v1/jobs/open` in `apps/api/src/jobs/` and `server.ts`, with shared types and settings, a typed client call, English copy and tests for permissions, search, ordering, privacy and pagination (#75).
- My jobs and job detail on web and mobile (`apps/*/src/MyJobs.tsx` and the `/jobs` routes), with applicant counts, partial edits using `PostJob.tsx` and confirmed cancellation (#74).
- Owner-scoped job reads and retry-safe edits and cancellation in `apps/api/src/jobs/`, `server.ts` and `packages/api-client/src/index.ts`. Shared types, English copy and coverage for the job owner cancellation policy live in `packages/shared/src/jobs.ts`, `packages/i18n/src/en.json` and `database/tests/jobs_access.test.sql` (#74).
- Post a job now uses `Select.tsx`, `DateField.tsx`, `TimeField.tsx`, `NumberField.tsx` and `Stepper.tsx` in the web and mobile `src/components/` folders, with `Picker.tsx` for the overlays and shared calendar and time helpers in `packages/shared/src/calendar.ts` (#73).
- `GET /v1/categories` and `POST /v1/jobs` in `apps/api/src/jobs/` (service, Postgres and fake repositories, input checks), `FEE_RATE_BPS` and `feeCents()` in `packages/shared/src/jobs.ts`, job limits in `packages/shared/src/constants.ts`, client calls in `packages/api-client`, and screen C-02 in four steps on mobile (`apps/mobile/src/PostJob.tsx`, with `expo-location`) and web (`apps/web/src/PostJob.tsx`). A job in a category with `needs_review` is saved `in_review`. Two requests at once with the same `Idempotency-Key` post one job. The dev seed makes the demo client ID-verified, and `.github/workflows/ci.yml` seeds reference data and runs the job repository integration test (#73).
- `apps/api/src/db.ts` and `apps/api/src/accounts/`: the API's first PostgreSQL layer (`pg`, per-request transaction with `app.user_id`, errors stripped to code and constraint), `PostgresUserRepository`, and `AccountService`; API code is now grouped by feature. Migration `20261208133429_allow_user_without_details.sql` lets a user exist before basic details (all-or-none check); date of birth is set once (#192).
- `PATCH /v1/me` and screen S-05 (`apps/mobile/app/basic-details.tsx`, `apps/web/app/basic-details/page.tsx`): first name, surname and date of birth, refused with 422 under `MIN_AGE_YEARS` (18, provisional until #57) from `packages/shared/src/constants.ts`; `GET /v1/me` gains `details_complete`; `updateDetails` in `packages/api-client`. Photo control disabled until a storage provider is chosen (#64).
- Phone number and PIN sign-in: `POST /v1/auth/pin` and `POST /v1/auth/session` in `apps/api/src/routes/auth.ts` behind the sign-in adapter (fake only, wired by `apps/api/src/dev.ts`; production returns 503), resend wait and a five-wrong-PIN cap from `packages/shared/src/constants.ts`, screens S-01 to S-03 on mobile (token in expo-secure-store) and web (token in localStorage), `requestPin` and `createSession` in `packages/api-client` (#61).
- `POST /v1/me/roles` returns 422 `validation_failed`, as `docs/api.md` specifies (#61).
- `POST /v1/me/roles` and screen S-04 (`apps/mobile/app/choose-role.tsx`, `apps/web/app/choose-role/page.tsx`): pick client, worker or both; a user with no type gets `GET /v1/me` 200 with `types: []` and may make the first pick through `can()`; `setRoles` in `packages/api-client` (#62).
- Test environment: Vercel config for web and API (API as a Node function wrapping the existing handler), `.github/workflows/test-environment.yml` migrating the Supabase-hosted test database on pushes to `develop`, and `docs/environments.md` (#46).
- `packages/shared/src/permissions/`: the permission matrix and `can(user, permission, record)` with level, suspension and admin rules; `GET /v1/me` in `apps/api/src/routes/me.ts` behind a sign-in adapter (`adapters/auth.ts`, test fake only) and a user repository; `getMe` in `packages/api-client` (#63).
- `apps/api/src/server.ts`: `POST /v1/webhooks/payments` verifies the provider signature on the raw body (200 valid, 400 invalid, 405 wrong method, 413 over 1 MiB, 503 no provider configured). No booking or ledger writes yet (#54).
- `database/seeds/`, `scripts/local-db.mjs`, `pnpm db:seed`, `pnpm gen:types`: placeholder reference categories, fake dev data, and database types generated into `packages/shared/src/types/database.types.ts` (#50).
- `.github/workflows/ci.yml`: `Database checks` job runs migrations, a schema-file drift check, a rollback, and the pgTAP tests on PostgreSQL 16 with PostGIS (#45).
- Startup loading screen: native splash then the animated logo on mobile (`apps/mobile/src/StartupScreen.tsx`) and an SVG plus CSS version on web, with light, dark and reduced-motion variants (#168).
- `.github/workflows/ci.yml`: the `PR checks` job runs lint, typecheck and tests on every pull request into `develop`, `staging` and `main` (#44).
- `apps/api/src/server.ts`, `apps/api/Dockerfile`, `.dockerignore`: `GET /health` liveness route and a container image that runs only the bundled file (#43).
- Token-only sample screens in mobile, web and admin following the system light or dark setting, a lint rule against raw hex colours in apps, and the contrast check as a test (#51).
- `packages/payments`: `PaymentProvider` interface (checkout/hold, payout, refund, verify a signed provider message) with idempotency keys, a `Money` type in `packages/shared`, and a test-only fake at `@jeeker/payments/testing` (#52).
- `database/migrations/20261208090100_add_core_access_policies.sql`: row-level security and column grants on the six core tables, per-role guard triggers for bookings, jobs, applications, offerings and users, an append-only ledger (update, delete and truncate refused even for the owner), and pgTAP tests per policy (#49).
- `database/migrations/20261208090000_create_core_schema.sql` adds the seven core tables and their indexes with a reversible migration for issue #48.
- Workspace manifests and starter entries for all four apps and five packages, with import boundaries in `eslint.config.mjs` and a shared Vitest smoke test (#42).
- `RELEASES.md`, `VERSION`, `.github/workflows/tag-release.yml`: every push to `main` creates a `vX.Y.Z` tag, and the workflow fails without a version bump and a release-notes entry (plain-language and technical parts).
- `scripts/test-git-hooks.sh` and `pnpm test:git-hooks`: prove the hooks block protected branches.
- `.githooks/pre-commit`, `.githooks/pre-push`: block commits and pushes to `main` and `develop`. Installed by the `prepare` script in `package.json`.
- `.claude/skills/document-maintainer/SKILL.md`: checklist that keeps docs in sync before each commit.
- `CHANGELOG.md` and `docs/business-decisions.md`.
- `packages/design-tokens/src/tokens.ts`: the single token set (palette, light and dark roles, space, radius, type, sizes, breakpoints, motion, shadows).
- `packages/design-tokens/src/contrast.check.ts`: fails if a token pair drops below WCAG 2.2 AA. 50 of 50 pass as of 2026-11-15.
- Design system canvas and page designs for mobile and web, and the Stitch project "Jeeker — App design v2". Links in `docs/design/coverage.md`.
- Web boards for the 27 remaining first-release screens on the design canvas ("More web screens", version 58). Every first-release screen now has a mobile and a web design, 41 each, as of 2026-11-17. Listed in `docs/design/coverage.md`.
- Admin console boards A-01 to A-09 on the design canvas ("Admin console", version 60), with admin styles (sidebar with queue counts, list and detail split, tables, decision bar) in the canvas's `jeeker.css`. Listed in `docs/design/coverage.md`.
- W-15 Job alerts and C-11 Rehire, mobile and web, on a "Later release" canvas page (version 61). The canvas styles gained a disabled look for picker fields, sliders and switch rows.
- Completed tab (job history) of W-07 and C-08 My bookings, mobile and web (canvas version 64). All 43 mobile boards were checked in dark: no contrast faults. Notes in `docs/design/coverage.md`.
- `docs/brand/logo-error.svg`: animated error logo for web error pages. The j's dot becomes a red X, then the mark melts. Light, dark and reduced motion built in.
- `docs/brand/jeeker-logo-wink.mp4`, `docs/brand/jeeker-logo-wink-dark.mp4`: reference videos for the loading screen in issue #168.

### Fixed

- #97 review adds address filtering in the booking repositories and limits worker reads to the job price in `apps/api/src/bookings/`. The booking screens in `apps/*/src/Bookings.tsx` keep status tabs on one row, label the other party and address, and provide a back control on detail.

### Changed

- `database/migrations/20261209160507_require_ledger_for_settlement.sql` enforces terminal booking states, the exact price and fee split on completion without refunds, and provider event IDs on new outflows. It caps outflows at the hold and locks the booking for every ledger insert. `apps/api/src/ledger/ledger.repository.postgres.ts` takes the same lock before looking up a retry. Added coverage in `database/tests/bookings_settlement.test.sql` and `apps/api/src/ledger/ledger.repository.integration.test.ts` (#207).

- S-02 on web and mobile now uses a searchable country-code select, local as-you-type formatting and shared E.164 validation. Updated both `Phone.tsx` screens, their form controls and `en.json`. Added `packages/shared/src/phone.ts` and `apps/web/src/signin/Phone.test.tsx` (#210).
- Dev seed phones are now `+27000000001` and `+27000000002` (`database/seeds/dev/01_users.sql`), typed on S-02 as `0000000001` and `0000000002`. The old ones were not shaped like South African numbers (#210).
- `docker-compose.yml`: project and volume names pinned to `jeeker`, so every checkout and worktree shares one local database (#193).
- `docs/design.md`: token names and values merged with `DESIGN.md`; status badges replaced by status text (8.2); new section 8.4 for controls drawn by Jeeker (date and time picker, select, checkbox, radio, switch and others); web layout added (4.2); the code block in section 11 replaced by a pointer to `packages/design-tokens`.
- `DESIGN.md`: rewritten as the tool-facing mirror of the merged tokens. Was `#2563EB` with Plus Jakarta Sans and DM Sans.
- `PRODUCT.md`: payment and stack lines corrected to escrow at hire and plain PostgreSQL, matching `docs/decisions.md`.
- `docs/file-structure.md`, `packages/design-tokens/README.md`: tokens are one file.
- Branch model is now `develop` -> `staging` -> `main` (production). Hooks block commits and pushes on `main`, `master`, `staging` and `develop`. Hotfix-to-main exception removed. See `AGENTS.md`, `CLAUDE.md`.
- `AGENTS.md`, `CLAUDE.md`: git workflow now matches lifeguard-app (issue, Backlog, issue branch from `develop`, PR into `develop`, hand-close on merge).
- `.gitignore`: `graphify-out/` is ignored.

## 2026-11 — Project foundation

### Added

- Monorepo scaffold, agent rules, local database setup, product docs and Claude Code config. See `git log` for the commits.

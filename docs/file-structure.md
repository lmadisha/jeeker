# Jeeker file structure

This is the planned tree for the repo at the end of sprint 0, with the files
that later sprints add shown where they will go. Web and mobile launch together. Screen IDs refer to
`docs/screens.md`. For the short "where does it go" guide, see
`docs/repo-map.md`.

## Root

```
jeeker/
├── AGENTS.md                    Instructions for every coding agent
├── CLAUDE.md                    Imports AGENTS.md, adds Claude Code rules
├── README.md                    What Jeeker is, the money rule, how to run it and where the docs are
├── package.json                 Workspace scripts: test, typecheck, lint, gen:types
├── pnpm-workspace.yaml          Lists apps/* and packages/*
├── tsconfig.base.json           Shared TypeScript settings
├── eslint.config.mjs            Lint rules, including who may import what
├── .prettierrc
├── .gitignore
├── .dockerignore                Limits the API image build context
├── .env.example                 Variable names only, never values
├── docker-compose.yml           Local PostgreSQL with PostGIS
├── .claude/                     Claude Code settings, hooks, agents, rules, skills
├── .codex/hooks.json            Runs the same command guard in Codex
├── .github/workflows/           Automated checks and deploys
│   └── ci.yml                   Pull request checks
├── apps/                        mobile, web, admin, api
├── packages/                    shared, api-client, design-tokens, i18n, payments
├── database/                    migrations, schema, seeds, tests, roles
├── docs/
└── scripts/
```

## apps/mobile

```
apps/mobile/
├── app.config.ts                Expo configuration and native splash
├── eas.json                     Android preview, store build and internal submission profiles
├── app.config.test.ts           Checks native splash assets and theme configuration
├── Bookings.test.tsx             Checks mobile checkout, browser return and historical roles
├── PhoneChannels.test.tsx      Checks mobile phone channel selection and resend
├── PrerequisiteRecovery.test.tsx Checks category, certificate and ID recovery on mobile focus
├── PushDevices.test.tsx          Checks prompting, foreground refresh and sign-out removal
├── package.json
├── app/                         Routes. One file is one screen
│   ├── _layout.tsx              Startup splash, theme, sign-in state, offline banner
│   ├── index.tsx                S-01 Welcome
│   ├── account.tsx              S-16 Account test notification
│   ├── (auth)/
│   │   ├── phone.tsx            S-02
│   │   ├── pin.tsx              S-03
│   │   ├── role.tsx             S-04
│   │   ├── details.tsx          S-05
│   │   └── verify-id.tsx        S-06
│   ├── (worker)/                Bottom tabs for a worker
│   │   ├── _layout.tsx
│   │   └── profile.tsx          W-09
│   ├── (client)/                Bottom tabs for a client
│   │   ├── _layout.tsx
│   │   └── payments.tsx         C-10
│   ├── for-you.tsx              W-01 For you
│   ├── browse.tsx               W-02 Browse jobs
│   ├── browse/[id].tsx          W-04 Open job detail
│   ├── workers/[id].tsx         S-10 Public profile
│   ├── profile.tsx              W-09 My profile
│   ├── browse/[id]/apply.tsx    W-05 Apply for the job
│   ├── post-job.tsx             C-02 Post a job
│   ├── jobs/
│   │   ├── index.tsx            C-01 My jobs
│   │   ├── [id].tsx             C-03 Job detail
│   │   ├── [id]/apply.tsx       W-05
│   │   ├── [id]/applicants.tsx  C-04 compact applicant list
│   │   ├── [id]/applicants/[applicationId]/hire.tsx  C-06 confirm hire
│   │   └── [id]/shortlist.tsx     C-05 saved applicant shortlist
│   ├── applications.tsx       W-06 My applications
│   ├── bookings/
│   │   ├── index.tsx            W-07 and C-08
│   │   ├── [id]/index.tsx       S-11
│   │   ├── [id]/payment.tsx     C-07 payment waiting
│   │   ├── [id]/done.tsx        W-08 and C-09
│   │   ├── [id]/cancel.tsx      S-12
│   │   ├── [id]/dispute.tsx     S-13
│   │   └── [id]/review.tsx      S-14
│   ├── profile/[id].tsx         S-10 Public profile
│   ├── offerings/               W-10 and W-11
│   ├── certificates.tsx         W-12 Certificate upload and status
│   ├── earnings/                W-13 and W-14
│   ├── chats/                   S-08 and S-09
│   ├── notifications/           S-07
│   ├── report.tsx              S-15 report form route
│   ├── email.tsx                S-05a
│   ├── settings.tsx             S-16
│   └── help.tsx                 S-17
├── src/
│   ├── pushDevices.ts          Signed-in push registration and removal
│   ├── StartupScreen.tsx        Animated mark during the native startup handoff
│   ├── ForYou.tsx              Worker job recommendations
│   ├── OpenJobRow.tsx          Row shared by For you and Browse jobs
│   ├── BrowseJobs.tsx           Worker feed, search, filters and paging
│   ├── BrowseJobDetail.tsx      Public job detail and application entry
│   ├── ApplyToJob.tsx           Offering preview and application form
│   ├── MyApplications.tsx       Application history and withdrawal confirmation
│   ├── location.ts              Device location used by browse and post
│   ├── MyJobs.tsx               Client list, detail and edit/cancel flow
│   ├── Applicants.tsx           Ranked applicant cards, compact list and rejection undo
│   ├── Shortlist.tsx            Shared applicant screen in shortlist mode
│   ├── ConfirmHire.tsx          Price preview and checkout handoff
│   ├── Chats.tsx / ChatThread.tsx  S-08 and S-09
│   ├── useChatVisible.ts        Polling visibility and focus
│   ├── Bookings.tsx             Booking detail and role-filtered list
│   ├── ReportOrBlock.tsx       S-15 report form and entry link
│   ├── RaiseDispute.tsx         S-13 form, photo attachments and confirmation
│   ├── CancellationQuote.tsx     S-12 cancellation quote
│   ├── PaymentWaiting.tsx      C-07 status and retry
│   ├── components/              Shared fields: Select, DateField, TimeField, NumberField, Stepper, and their Picker sheet
│   ├── features/                One folder per feature, each with the same shape
│   │   ├── jobs/
│   │   │   ├── components/      Parts used only by this feature
│   │   │   ├── hooks/           Data loading and actions
│   │   │   └── api.ts           Calls through packages/api-client
│   │   ├── applications/
│   │   ├── bookings/
│   │   ├── profile/
│   │   ├── matching/
│   │   ├── chat/
│   │   └── account/
│   ├── theme/                   Maps packages/design-tokens to React Native styles
│   ├── lib/
│   │   ├── session.ts           Stores the sign-in token securely on the device
│   │   ├── offlineQueue.ts      Queues writes when there is no signal
│   │   └── permissions.ts       Reads GET /v1/me to hide what is not allowed
│   └── state/                   Session and role
└── assets/                      Fonts, icon, splash
    ├── icon.png                 Native app icon
    ├── splash-light.png         Native splash mark for light mode
    └── splash-dark.png          Native splash mark for dark mode
```

## apps/web

The web app has the same screens as mobile, under the same route names, so a
screen ID points to one file in each app. It assumes Next.js.

```
apps/web/
├── next.config.ts
├── package.json
├── app/                         Routes, mirroring apps/mobile/app
│   ├── layout.tsx               Theme, startup splash, sign-in state
│   ├── page.tsx                 S-01 Welcome
│   ├── (auth)/                  S-02 to S-06
│   ├── (worker)/                W-07, W-09
│   ├── (client)/                C-08, C-10
│   ├── for-you/page.tsx        W-01 For you
│   ├── browse/page.tsx          W-02 Browse jobs
│   ├── browse/[id]/page.tsx     W-04 Open job detail
│   ├── browse/[id]/apply/page.tsx W-05 Apply for the job
│   ├── workers/[id]/page.tsx    S-10 Public profile
│   ├── profile/page.tsx         W-09 My profile
│   ├── post-job/page.tsx        C-02 Post a job
│   ├── jobs/
│   │   ├── page.tsx             C-01 My jobs
│   │   ├── [id]/page.tsx        C-03 Job detail
│   │   ├── [id]/applicants/page.tsx C-04 compact applicant list
│   │   ├── [id]/applicants/[applicationId]/hire/page.tsx C-06 confirm hire
│   │   └── [id]/shortlist/page.tsx C-05 saved applicant shortlist
│   ├── applications/page.tsx  W-06 My applications
│   ├── bookings/                S-11 to S-14, C-07, C-09, W-08
│   │   ├── page.tsx             W-07 and C-08
│   │   ├── [id]/page.tsx        S-11
│   │   ├── [id]/dispute/page.tsx S-13
│   │   ├── [id]/payment/page.tsx C-07 payment waiting
│   │   └── [id]/cancel/page.tsx S-12 cancellation quote
│   │   └── [id]/review/page.tsx  S-14 leave and read reviews
│   ├── report/page.tsx         S-15 report form route
│   ├── help/page.tsx           S-17 Help route
│   ├── profile/[id]/page.tsx    S-10 Public profile
│   ├── offerings/  earnings/  chats/
│   ├── certificates/page.tsx   W-12 Certificate upload and status
│   └── notifications/  settings/  help/
├── src/
│   ├── StartupScreen.tsx        Loading mark in the initial HTML
│   ├── ForYou.tsx              Worker job recommendations
│   ├── OpenJobList.tsx         Rows shared by For you and Browse jobs
│   ├── ForYou.test.tsx         Checks recommendations, loading, error and empty states
│   ├── Accessibility.test.tsx  Checks core web control names and native pressable declarations
│   ├── BrowseJobs.tsx           Worker feed, search, filters and paging
│   ├── BrowseJobDetail.tsx      Public job detail and application entry
│   ├── ApplyToJob.tsx           Offering preview and application form
│   ├── MyApplications.tsx       Application history and withdrawal confirmation
│   ├── location.ts              Device location used by browse and post
│   ├── MyJobs.tsx               Client list, detail and edit/cancel flow
│   ├── Applicants.tsx           Ranked applicant cards, compact list and rejection undo
│   ├── ConfirmHire.tsx          Price preview and checkout handoff
│   ├── Chats.tsx / ChatThread.tsx  S-08 and S-09
│   ├── useChatVisible.ts        Polling visibility and focus
│   ├── Chats.test.tsx           Chat list and thread view tests
│   ├── Bookings.tsx             Booking detail and role-filtered list
│   ├── Help.tsx                 S-17 questions and support form
│   ├── Help.test.tsx            Help questions and form checks
│   ├── ReportOrBlock.tsx       S-15 report form and entry link
│   ├── ReportOrBlock.test.tsx  Reason, confirmation and offline retry checks
│   ├── RaiseDispute.tsx         S-13 form, photo attachments and confirmation
│   ├── CancellationQuote.tsx     S-12 cancellation quote
│   ├── PaymentWaiting.tsx      C-07 status and retry
│   ├── BrowseJobs.test.tsx      Checks list states and filter controls
│   ├── BrowseJobDetail.test.tsx Checks public detail and application entry
│   ├── MyJobs.test.tsx          Checks job detail recovery after a failed read
│   ├── MyApplications.test.tsx Checks withdrawal, retry, states and row destinations
│   ├── ApplyToJob.test.tsx      Checks application preview and feedback
│   ├── Shortlist.tsx            Shared applicant screen in shortlist mode
│   ├── Shortlist.test.tsx       Checks pending shortlist cards, removal, states and hire links
│   ├── Applicants.test.tsx      Checks applicant cards, shortlist controls, list states and hire navigation
│   ├── ConfirmHire.test.tsx     Checks price, submission, retry and errors
│   ├── Bookings.test.tsx        Checks role tabs, visibility, amounts and offline retry
│   ├── PaymentWaiting.test.tsx  Checks polling, timeout, retry and offline recovery
│   ├── StartupScreen.test.tsx   Checks the loading mark in server HTML
│   ├── signin/
│   │   └── Phone.test.tsx       S-02 formatting, country selection, validation, and PIN requests
│   ├── startup-screen.css       SVG keyframes and reduced-motion rules
│   ├── components/              Shared fields: Select, DateField, TimeField, NumberField, Stepper, and their Picker popover
│   ├── features/                Same folders and shape as mobile: components/, hooks/, api.ts
│   ├── theme/                   Maps packages/design-tokens to CSS variables, light and dark
│   └── lib/                     session.ts, permissions.ts
└── public/                      Icons and static files
```

What web and mobile share, and what they do not:

| Shared through packages         | Separate in each app        |
| ------------------------------- | --------------------------- |
| API calls and their types       | Components and layout       |
| Permission matrix and constants | Navigation                  |
| Design tokens                   | Sign-in token storage       |
| All user-facing text            | Offline queue (mobile only) |

S-06 lives in each app's `src/VerifyId.tsx`, with routes at `apps/web/app/verify-id/page.tsx`
and `apps/mobile/app/verify-id.tsx`. Web behavior is covered by `apps/web/src/VerifyId.test.tsx`. `src/NotVerified.tsx` in each app is the "Not allowed yet" state shown for `id_not_verified`.
Each app's `src/PrivateImageUpload.tsx` shares photo selection, resizing and retries between S-06 and the W-12 `src/Certificates.tsx`.
Web W-12 behavior is covered by `apps/web/src/Certificates.test.tsx`. The ID and certificate route tests share `apps/api/src/id-documents/private-upload.test-helper.ts`.
The server's `apps/api/src/id-documents/` contains `routes.ts`, `routes.test.ts`,
`id-document.repository.ts`, `id-document.repository.fake.ts`, `id-document.repository.postgres.ts`
and `id-document.repository.integration.test.ts`. The migration is
`database/migrations/20261212140000_create_id_documents.sql`, covered by `database/tests/id_documents_access.test.sql`.

Account email (#306) is added by `database/migrations/20261217174221_add_user_email.sql`
and covered by `database/tests/users_email_access.test.sql`. The API is `apps/api/src/accounts/`
(`email-gate.ts`, `email.test.ts`), S-05a is `apps/*/app/email` with `apps/web/src/EmailForm.tsx`
(tested by `EmailForm.test.tsx`) and `apps/mobile/src/EmailForm.tsx`, and the shared rule is `packages/shared/src/email.ts`.

Push storage is added by `database/migrations/20261211100000_create_device_tokens.sql`
and covered by `database/tests/device_tokens_access.test.sql`.

The payout account token (#100) is added by `database/migrations/20261212191000_create_payout_accounts.sql`
and covered by `database/tests/payout_accounts_access.test.sql`. W-14 is `apps/web/src/PayoutAccount.tsx`
and `apps/mobile/src/PayoutAccount.tsx`, with the shared limits in `packages/shared/src/payout-account.ts`.

S-14 lives in `apps/web/src/BookingReview.tsx` and `apps/mobile/src/BookingReview.tsx`.
`database/migrations/20261212110000_create_reviews.sql` defines review storage and publication.
`database/tests/reviews_access.test.sql` covers visibility and database permissions.
`database/migrations/20261212130000_close_review_windows.sql` adds the hourly sweep that publishes lone reviews.
`database/tests/close_review_windows.test.sql` covers it.

Notifications are added by `database/migrations/20261211120000_create_notifications.sql`
and covered by `database/tests/notifications_access.test.sql`. The API lives in
`apps/api/src/notifications/` (routes, repositories, tests). S-07 and the bell are
`apps/web/src/Notifications.tsx` and `apps/mobile/src/Notifications.tsx`, with routes
at `apps/*/app/notifications/`. Mobile opens a tapped push from
`apps/mobile/src/usePushNavigation.ts`.

Earnings (W-13, no migration) are `apps/api/src/earnings/` (route, `toEarnings`, Postgres and in-memory repositories, tests, a gated integration test), `apps/web/src/Earnings.tsx` and `apps/mobile/src/Earnings.tsx`, with routes at `apps/web/app/earnings/` and `apps/mobile/app/earnings.tsx`.

Payments and receipts (C-10) need no migration. The API lives in `apps/api/src/payments/` (routes, repositories, tests). The screens are `apps/web/src/Payments.tsx` and `apps/mobile/src/Payments.tsx`, with routes at `apps/*/app/payments/`.

Offering media uses `apps/web/src/OfferingMedia.tsx` and `apps/mobile/src/OfferingMedia.tsx`. The `20261211011837_create_offering_media.sql` migration is covered by `database/tests/offering_media_access.test.sql`.

Mobile photo uploads share `apps/mobile/src/compressPhoto.ts`. Booking proof policies and the deadline trigger are tested in `database/tests/booking_proof_photos_access.test.sql`.

`apps/web/src/PushDevices.test.tsx` checks the signed-in browser's push exception.

A-05 is in `apps/admin/src/Disputes.tsx`, with `Disputes.test.tsx` for the console flow and `apps/web/src/Bookings.test.tsx` for the customer’s resolved status. The API types and amount calculation are in `packages/shared/src/admin-disputes.ts`. The shared server-side key validation is in `apps/api/src/bookings/dispute-evidence.ts`.

## apps/api

```
apps/api/
├── Dockerfile                   Builds and runs the single API bundle
├── package.json                 Includes the esbuild command
├── src/
│   ├── index.ts                 Starts the HTTP listener
│   ├── server.ts                Creates the HTTP server and serves the health probe
│   ├── server.test.ts           Checks the health probe over HTTP
│   ├── accounts/
│   │   ├── phone-codes.ts       Issues and checks phone codes and renders delivery copy
│   │   ├── verification-code.ts Shared code derivation and timing-safe checks
│   │   └── photo.ts             Raw profile photo upload and caller-scoped replay handling
│   ├── image-upload.ts          Shared raw photo and clip validation
│   ├── image-upload.test.ts     Clip format detection
│   ├── db.ts                    User and system database pools
│   ├── mutate.ts                Shared write replay handling
│   ├── mutate.test.ts           Checks replay expiry, eviction and in-flight reuse
│   ├── bookings/
│   │   ├── booking.repository.ts
│   │   ├── booking.repository.postgres.ts
│   │   ├── booking.repository.fake.ts
│   │   ├── booking.repository.integration.test.ts
│   │   ├── booking.service.ts
│   │   ├── bookings.test.ts
│   │   └── routes.ts
│   ├── cancellations/           Cancelling a funded booking (FR-17)
│   │   ├── cancellation.repository.ts  Contract and the one cancellation rule
│   │   ├── cancellation.repository.postgres.ts / .fake.ts / .integration.test.ts
│   │   ├── cancellation.service.ts  Settles, then sends the refund and payout
│   │   ├── refund-dispatcher.ts / refund-dispatcher.test.ts  Sends queued refunds
│   │   └── cancellations.test.ts
│   ├── chat/
│   │   ├── routes.ts / routes.test.ts
│   │   ├── chat.repository.ts
│   │   ├── chat.repository.postgres.ts / chat.repository.integration.test.ts
│   │   └── chat.repository.fake.ts
│   ├── reports/                FR-20 report creation
│   ├── blocks/                 FR-20 block routes, repositories and tests
│   │   ├── routes.ts / routes.test.ts
│   │   ├── report.repository.ts
│   │   ├── report.repository.fake.ts
│   │   └── report.repository.postgres.ts / report.repository.integration.test.ts
│   ├── ledger/
│   │   ├── ledger.repository.ts  Repository contract and append validation
│   │   ├── ledger.repository.postgres.ts
│   │   ├── ledger.repository.fake.ts
│   │   ├── ledger.repository.test.ts
│   │   └── ledger.repository.integration.test.ts
│   ├── certificates/            W-12 upload and status
│   │   ├── routes.ts / routes.test.ts
│   │   ├── certificate.repository.ts
│   │   ├── certificate.repository.postgres.ts / certificate.repository.integration.test.ts
│   │   └── certificate.repository.fake.ts
│   ├── offerings/               Worker offerings per category (FR-03): routes, input, repositories, tests
│   │   ├── media.ts             Signed URLs for offering photos and clips
│   │   └── offering-media.test.ts  Upload, removal and media listing route tests
│   ├── matching/
│   │   ├── score.ts  Plain fit score and applicant ranking (FR-26), no language model
│   │   └── score.test.ts
│   ├── devices/                Push registration and test sends
│   │   ├── routes.ts
│   │   ├── notify.ts
│   │   ├── device.repository.ts
│   │   ├── device.repository.fake.ts
│   │   ├── device.repository.postgres.ts
│   │   ├── device.repository.integration.test.ts
│   │   └── devices.test.ts
│   ├── payout-accounts/        Payout account token (FR-15, W-14): routes, repositories, tests
│   │   ├── routes.ts / payout-accounts.test.ts
│   │   ├── payout-account.repository.ts
│   │   ├── payout-account.repository.fake.ts
│   │   └── payout-account.repository.postgres.ts / payout-account.repository.integration.test.ts
│   ├── admin-overview/          Staff overview counts
│   ├── admin-verifications/     Staff ID document and certificate queue, image link and decision
│   │   ├── routes.ts / admin.test.ts
│   │   ├── overview.repository.ts
│   │   ├── overview.repository.fake.ts
│   │   ├── overview.repository.postgres.ts
│   │   └── overview.repository.integration.test.ts
│   ├── admin-jobs/              Staff jobs-in-review queue and decision (routes, job-review.repository*.ts, tests)
│   ├── admin-reports/           Staff open-reports queue and decision (routes, report-review.repository*.ts, tests)
│   ├── support-requests/        S-17 support requests and the staff queue (routes.ts, support-request.repository*.ts, routes.test.ts)
│   ├── admin-categories/        Super admin categories and requirements (routes, category.repository*.ts, tests)
│   ├── admin-disputes/          A-05 dispute review, settlement and evidence (routes.ts, routes.test.ts, dispute.repository.ts, dispute.repository.fake.ts, dispute.repository.postgres.ts, dispute.repository.integration.test.ts)
│   ├── admin-audit/             Super admin audit log, staff list and admin levels (routes, audit.repository*.ts, tests)
│   ├── admin-users/             Staff user search, detail and suspend (routes, user-admin.repository*.ts, tests)
│   ├── reconciliation/          Daily scheduler task and latest-result read
│   │   ├── routes.ts / routes.test.ts
│   │   ├── compare.ts / compare.test.ts
│   │   ├── reconciliation.repository.ts
│   │   ├── reconciliation.repository.fake.ts
│   │   └── reconciliation.repository.postgres.ts / reconciliation.integration.test.ts
│   ├── payments/
│   │   ├── funding.service.ts  Applies a verified payment in one system transaction
│   │   └── payment-webhook.integration.test.ts  Signed delivery and PostgreSQL funding checks
│   ├── routes/                  Thin handlers: check, validate, call a service
│   │   ├── jobs.ts
│   │   ├── applications.ts
│   │   ├── bookings.ts
│   │   ├── me.ts
│   │   ├── recommendations.ts
│   │   ├── reports.ts
│   │   ├── admin/               verifications, certificates, jobs, disputes, users, categories, audit-log
│   │   ├── webhooks/payments.ts
│   │   └── tasks/               reconcile
│   ├── services/                The business rules from docs/pseudocode.md
│   │   ├── hiring.ts
│   │   ├── payouts.ts
│   │   ├── cancellation.ts
│   │   ├── disputes.ts
│   │   ├── reviews.ts
│   │   └── matching/            score.ts, explain.ts, draftNote.ts
│   ├── middleware/
│   │   ├── auth.ts              Reads the user from the token
│   │   ├── can.ts               Calls the permission check
│   │   ├── idempotency.ts
│   │   └── errors.ts            The one error shape
│   ├── adapters/                Outside services behind interfaces
│   │   ├── auth.ts              Bearer parsing and fixture-token interface
│   │   ├── auth.fake.ts         Seeded fixture-token lookup
│   │   ├── phone.ts             SMS (TextBee, Twilio fallback) and WAHA delivery
│   │   ├── phone.fake.ts        Development and test delivery
│   │   ├── phone.test.ts        Provider requests, SMS fallback, safe errors and WAHA URL rules
│   │   ├── email.ts             Email adapter interface and provider selection
│   │   ├── email.resend.ts      Resend transport for sign-in and account security
│   │   ├── email.http.ts        Shared HTTP timeout and safe errors for Resend, TextBee, Twilio and WAHA
│   │   ├── email.smtp.ts        Nodemailer transport for Brevo and SMTP mode
│   │   ├── email.fake.ts        In-memory email delivery for dev and tests
│   │   ├── storage.ts           Object creation and signed reads
│   │   ├── storage.gcs.ts       Private Google Cloud Storage adapter
│   │   ├── storage.fake.ts      In-memory object storage for dev and tests
│   │   ├── storage.fake.test.ts Verifies that the fake refuses overwrites
│   │   ├── ai.ts               AI provider interface (job reasons)
│   │   ├── ai.fake.ts          Canned AI replies for development and tests
│   │   ├── push.ts             Push provider interface
│   │   ├── push.fake.ts        In-memory push delivery for development and tests
│   │   ├── push.expo.ts        Expo Push Service adapter
│   │   ├── push.expo.test.ts   Expo ticket and batch behaviour
│   │   ├── realtime/            Live chat delivery
│   │   └── llm/                 The AI model
│   ├── email/                   Verification codes and transactional email
│   │   ├── codes.ts             Stateless verification codes
│   │   ├── layout.ts            Shared inline-styled table layout
│   │   ├── templates.ts         Typed HTML and plain-text rendering
│   │   ├── examples.ts          Synthetic entries for every template kind
│   │   ├── outbox.ts            Claims and sends event email through the adapter
│   │   ├── outbox.test.ts       PostgreSQL delivery, retry and concurrency tests
│   │   ├── preview.ts           Writes to the ignored .email-preview/ directory
│   │   ├── codes.test.ts        Code binding and expiration tests
│   │   ├── email.smtp.test.ts   Transport selection and delivery tests
│   │   ├── email.routed.test.ts Routed delivery, configuration and error tests
│   │   └── templates.test.ts    Rendering, escaping and currency tests
│   └── lib/                     config.ts, logger.ts
└── tests/                       Mirrors src/: routes/, services/
```

`apps/web/src/AdminReconciliation.test.tsx` exercises the staff console's
payment alert in a browser component test. `.github/workflows/payment-reconciliation.yml`
invokes the daily task once configured.

## apps/admin

The screen-state components live in `apps/mobile/src/components/ScreenState.tsx`, `apps/web/src/components/ScreenState.tsx` and `apps/admin/src/ScreenState.tsx`. The web jsdom tests are in `apps/web/src/components/ScreenState.test.tsx`. The API client shares request-state classification and the reachability signal in `packages/api-client/src/request-state.ts`.

```
apps/admin/
├── package.json
└── src/
    ├── main.tsx                 Mounts the console and sets the theme tokens
    ├── AdminApp.tsx             A-01 staff sign-in and A-02 overview
    ├── AdminApp.test.tsx        Staff access, session and queue states
    ├── Users.tsx                A-07 user search, detail and suspend or restore
    ├── Users.test.tsx           Search, history, suspend, restore and who sees the buttons
    ├── Reconciliation.tsx       A-02 payment alert details
    └── admin.css                Shared console layout and controls
```

The mobile and web `src/connectivity.ts` hooks expose the platform's
offline signal to banners and write controls. The read snapshot lives in
`packages/api-client/src/offline-cache.ts` and its fallback is exercised in
`offline-cache.test.ts`. The durable replay store and its tests are
`packages/api-client/src/offline-queue.ts` and `offline-queue.test.ts`.
Both apps use `src/offline-writes.tsx` for queue state and refusal notices.
`apps/web/src/OfflineContent.test.tsx` covers reopening a list offline,
disabled write feedback and sending an offline application on reconnect.

## packages

```
packages/
├── shared/
│   └── src/
│       ├── undo.ts              Applicant rejection window and pure expiry rules, covered by undo.test.ts
│       ├── calendar.ts          Pure calendar and half-hour slot helpers, with calendar.test.ts
│       ├── chat.ts              Shared chat response types
│       ├── ledger.ts            Shared ledger types and balance, with ledger.test.ts
│       ├── phone.ts             S-02 countries, formatting and E.164 conversion, tested in index.test.ts
│       ├── permissions/         matrix.ts and can.ts
│       ├── constants/           fees.ts, cancellationPolicy.ts, limits.ts
│       ├── types/               database.types.ts (generated), api.ts
│       ├── money.ts             Cents arithmetic and formatting
│       └── errors.ts            Error codes from docs/api.md
├── api-client/
│   └── src/                     One method per endpoint, adds the token and the Idempotency-Key
│       └── chat-session.ts / chat-session.test.ts  Shared polling, paging and send retry
├── design-tokens/
│   └── src/                     tokens.ts, contrast.check.ts and contrast.test.ts
├── i18n/
│   └── src/                     en.json and the lookup helper
└── payments/
    └── src/
        ├── index.ts             The payment provider interface and types
        ├── adapters/            One file per provider
        ├── testing.ts           The fake provider exported as @jeeker/payments/testing
        └── verifyWebhook.ts
```

## database, docs, scripts

```
database/                        See docs/database-structure.md
├── migrations/                  Plain SQL, timestamped, up and down
│   ├── 20261208233000_add_job_area.sql  Optional worker-visible suburb
│   ├── 20261209072642_separate_system_role.sql  System grants and funding checks
│   ├── 20261209111028_add_ledger_entry_limits.sql  Booking lookup and entry limits
│   ├── 20261209134128_let_system_fill_jobs.sql  Job status grant and policy for funding
│   ├── 20261209160507_require_ledger_for_settlement.sql  Settlement, outflow and fee checks
│   ├── 20261209121503_limit_live_bookings_per_job.sql  One live booking per job
│   ├── 20261210100000_release_bookings_and_queue_payouts.sql  Settlement, payouts and cron
│   ├── 20261210141938_expire_unpaid_bookings.sql  Payment deadlines and expiry cron
│   ├── 20261212150000_create_certificates.sql  Category requirements, submissions and policies
│   ├── 20261211071429_create_messages.sql  Chat rows, index and access policies
│   └── 20261212100000_create_disputes.sql  Dispute rows, access and booking freeze
│   └── 20261212120000_create_booking_refunds.sql  Refund queue, cancellation grants and notice kind
│   ├── 20261212141000_create_reports.sql  Report targets, open uniqueness and access
│   ├── 20261212142000_create_blocks.sql  Block pairs, ownership and interaction lookup
│   ├── 20261212200000_report_decision.sql  Actioned and dismissed statuses, decide_report() and the staff queue
│   ├── 20261212203000_resolve_dispute.sql  Staff dispute reads and atomic settlement
│   ├── 20261212204000_create_reconciliation.sql  Daily check results and finance policies
├── schema/schema.sql            Generated after every migration
├── seeds/                       reference/ and dev/
│   └── dev/03_category_requirements.sql  Event setup certificate requirement
├── tests/
│   ├── rls_coverage.test.sql    Public RLS and policy test inventory
│   ├── system_role_access.test.sql     Funding, currency and role access
│   ├── booking_expiry.test.sql  Payment deadlines, expiry sweep and cron permissions
│   ├── booking_release_access.test.sql  Confirmation, auto-release, scheduler and payout permissions
│   ├── certificates_access.test.sql  Requirements and certificate grants, row policies and decision guard
│   ├── resolve_dispute.test.sql  Staff access, replay, audit and balanced decisions
│   ├── disputes_access.test.sql  Party, system and insert policies, plus overdue release skip
│   ├── booking_refunds_access.test.sql  Refund queue, cancellation grants and job guard
│   ├── bookings_settlement.test.sql  Ledger checks on terminal booking statuses
│   ├── messages_access.test.sql  Chat participant, status and grant checks
│   ├── reports_access.test.sql   Reporter and admin visibility, insert rules and grants
│   ├── blocks_access.test.sql   Block ownership, grants and pair lookup
│   ├── report_decision.test.sql  Report queue, decide_report() rules and audit entries
│   ├── ledger_balance.test.sql  Funded totals, currency, outflow cap and entry limits
│   ├── reconciliation_access.test.sql  Reconciliation read and system write policies
│   └── perf/current_api_actor.sql  Manual RLS query plans
└── roles/roles.sql

docs/
├── decisions.md                 Dated decisions and their reasons
├── requirements.md  api.md  permissions.md  database.md  pseudocode.md
├── security-review.md         Sprint 11 security findings and follow-ups
├── cancellation-policy.md  screens.md  design.md  roadmap.md
├── repo-map.md  file-structure.md  database-structure.md
├── archive/                     Replaced documents. Each opens with a line naming its replacement. List in README.md
└── brand/                       Logo files, logo animations and the error logo. List in brand/README.md

scripts/
├── measure-job-list.mjs         Chrome 3G timing against apps/api/src/jobs/job-list-perf.fixture.ts
├── raw-colour.test.ts           Rejects raw colours in app source and stylesheets
├── gen-types.sh                 Regenerates database.types.ts
└── check-migrations.sh          Fails if a merged migration was edited
```

### Email sign-in (#307)

- `apps/mobile/app/sign-in-email.tsx` and `apps/web/app/sign-in-email/page.tsx` reuse the sign-in form for email.
- `apps/mobile/app/add-phone.tsx` and `apps/web/app/add-phone/page.tsx` reuse phone entry and PIN screens after a phone gate. The web route has coverage in `AddPhone.test.tsx`, and `AddPhoneThrottle.test.tsx` covers an account-wide send wait.
- `apps/api/src/accounts/sign-in-attempts.ts` stores resend and verification state. `apps/api/src/accounts/phone-gate.ts` checks the actor and worker before marketplace actions.
- `20261218114103_allow_email_sign_in.sql` and `sign_in_attempts_access.test.sql` cover the database changes.
- `docs/evidence/307/` holds the redacted walk-through. `2026-12-18-1100-feat-email-sign-in-plan.md` records the approved scope.
- `docs/evidence/317/` holds the SMS and WhatsApp sign-in walk-through, in dark and light, with test numbers and the fixed development PIN.
- `docs/evidence/323/` holds the code limit walk-through: web and admin screens in light and dark, with test numbers.

### Event email (#310)

- `.github/workflows/email-outbox.yml` calls the authenticated task in `apps/api/src/email/routes.ts` about every five minutes.

- `database/migrations/20261218054241_create_email_outbox.sql` adds the outbox and event triggers.
- `database/tests/email_outbox_access.test.sql` covers event and policy behaviour.
- `docs/plans/2026-12-18-1200-feat-email-outbox-plan.md` records the approved scope.
- `docs/evidence/310/walkthrough.json` records the masked local API and Mailpit results.

### Settings (#159)

- `apps/mobile/app/settings.tsx` and `apps/web/app/settings/page.tsx` expose S-16. `apps/web/src/Settings.tsx` renders the web screen and `apps/web/src/Settings.test.tsx` tests switch and offline-retry behaviour.
- `packages/api-client/src/settings-editor.ts` shares the read, write and retry state between both screens.
- `database/migrations/20261213224338_create_user_settings.sql` adds settings storage and the delivery check. `database/tests/user_settings_access.test.sql` covers row access and the delivery function.

### Account erasure (#160)

- `apps/api/src/accounts/erasure.ts` verifies authorized requests and retries private-storage cleanup.
- `packages/api-client/src/account-deletion.ts` keeps the confirmed request key across restarts. The web and mobile `AccountDeletionGate.tsx` components show its recovery state. The platform `Settings.test.tsx` files cover clearing queued writes and cached reads after deletion completes. `apps/web/src/token-storage.test.ts` checks stale browser writes during erasure.
- `database/migrations/20261214111629_erase_accounts.sql` adds private session and erasure storage. `database/tests/account_erasure_access.test.sql` checks session, booking and retention boundaries.

## Naming

| Thing                  | Convention                                     | Example                  |
| ---------------------- | ---------------------------------------------- | ------------------------ |
| Folders                | lowercase with hyphens                         | `close-review-windows`   |
| React components       | PascalCase file, one component per file        | `JobRow.tsx`             |
| Hooks                  | camelCase starting with `use`                  | `useApplicants.ts`       |
| Other TypeScript files | camelCase                                      | `offlineQueue.ts`        |
| Route files            | lowercase with hyphens, as Expo Router expects | `verify-id.tsx`          |
| Tests                  | Same name as the file, plus `.test`            | `hiring.test.ts`         |
| Database objects       | snake_case, plural tables                      | `ledger_entries`         |
| Environment variables  | UPPER_SNAKE_CASE                               | `PAYMENT_WEBHOOK_SECRET` |

A feature folder always has the same three parts: `components/`, `hooks/` and
`api.ts`. If you know where one feature keeps something, you know where every
feature keeps it.

The shared booking contracts and status grouping live in `packages/shared/src/bookings.ts`, with state tests in `bookings.test.ts`. The cancellation calculation lives in `packages/shared/src/cancellation.ts`, with policy tests in `cancellation.test.ts`.

The payout dispatcher lives in `apps/api/src/payouts/dispatcher.ts`. The local
and CI database use `database/docker/Dockerfile`.

The shared S-15 request and response types live in `packages/shared/src/reports.ts`.

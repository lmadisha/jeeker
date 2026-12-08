---
title: Backend API and Schema - Plan
type: feat
date: 2026-11-15
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Backend API and Schema - Plan

## Goal Capsule

- **Objective:** A person can sign in by phone PIN, Google or Apple and complete the whole Jeeker loop through the API alone: post a job, apply, hire, pay into escrow, mark done, get paid, cancel, dispute and review, with admins able to run the service.
- **Means:** One TypeScript API in `apps/api` over plain PostgreSQL, built sprint by sprint, with every outside service behind an adapter (KTD1, KTD2, KTD17).
- **Authority, highest first:** the twelve rules in `AGENTS.md`, then `docs/decisions.md`, then this plan, then the other docs. Where this plan and an older doc disagree, the plan's Documentation unit (U31) updates the doc.
- **Stop and ask when:** a business rule is missing from `docs/decisions.md`, a unit needs a value listed under Open Questions as blocking, or a real provider must be chosen.
- **Execution profile:** one unit is one or more pull requests, each with one migration at most, built test-first, in sprint order.
- **Who finishes:** the developer on each sprint task. Units touching money or permissions go through `money-permissions-reviewer`, and units with a migration go through `db-reviewer`, before the pull request opens.

---

## Product Contract

### Summary

This plan covers the first-release backend for sprints 0 to 10: the database schema as dbmate migrations, every API endpoint, sign-in by phone PIN plus Google and Apple, profiles, and the adapters for payments, storage, push, chat and AI. Each implementation unit names the sprint and the GitHub issues it serves.

### Problem Frame

`apps/api`, `packages/shared`, `packages/api-client` and `packages/payments` hold only a README. `database/migrations/` holds one migration that creates PostGIS. `docs/api.md` still describes the old Supabase design: it expects a Supabase token on every request and sends sign-in, browsing, profiles, chat, uploads, push and blocking straight to Supabase. `docs/decisions.md` has since ruled Supabase out, so 18 sprint tasks have no endpoint to build against. `docs/database.md` says the sign-in tables are not designed. Sign-in comes first because every other endpoint needs to know who is calling.

### Key Decisions

- **Google and Apple sign-in are added as FR-28, priority Should.** The requirements only had phone and PIN. Governs R2, R3, R4.
- **Every account verifies a phone number before level 1, whatever the sign-in method.** Clients and workers reach each other by phone once a booking is funded. Governs R4.
- **When ID verification is required stays a setting, defaulting to "before posting or applying".** `docs/decisions.md` lists it as open, and `docs/api.md` already uses that default. Governs R24.

### Requirements

**Sign-in and accounts**

- R1. A person can sign in with a phone number and a one-time PIN (FR-01).
- R2. A person can sign in with Google or with Apple (FR-28).
- R3. One person has one account. An account can hold a phone, a Google and an Apple sign-in method, and a signed-in user can add or remove one, but never the last one and never the phone.
- R4. An account reaches level 1 only after it has verified a phone number and given basic details, and sign-up stops for anyone under the minimum age (FR-02).
- R5. A user can end their session. A suspended account can read its own data and is refused every write (`docs/permissions.md`).
- R6. `GET /v1/me` returns the user's types, level, admin level and permissions, and a user can add or drop the client or worker type (FR-01).

**Access and safety**

- R7. Every endpoint calls `can(user, permission, record)` before anything else, using one matrix in `packages/shared` (`AGENTS.md` rule 5).
- R8. Every table holding money or personal data has row-level security, and every policy has a test (`AGENTS.md` rule 6, NFR-05).
- R9. Every write endpoint accepts an `Idempotency-Key` and returns the first response on a repeat (`AGENTS.md` rule 4).
- R10. Errors use the one shape and the codes in `docs/api.md`.
- R11. The exact job address, surname and phone are returned only to the people `docs/database.md` allows (NFR-08).

**Jobs and applying**

- R12. A client can post, edit and cancel a job, set an applicant cap, and have a risky post held for review (FR-05, FR-09).
- R13. A worker can browse open jobs by distance and filter by category, date and pay (FR-06).
- R14. A worker can apply once per job and withdraw (FR-08).
- R15. A client can list applicants, shortlist and reject (FR-10).

**Money**

- R16. Hiring creates a booking awaiting payment, with price, fee and total in whole cents and the fee rate read from config (FR-14, `AGENTS.md` rules 1 and 8).
- R17. A booking becomes funded only on a verified message from the payment provider, and a repeated message changes nothing (FR-14, NFR-06, `AGENTS.md` rule 3).
- R18. The worker marks the job done, the client confirms, and the worker is paid the full price. An unanswered booking releases on its own, and an unpaid one lapses (FR-15, FR-16).
- R19. The ledger is append-only, and for a completed booking the hold equals the release plus the fee plus any refund (`AGENTS.md` rule 7).
- R20. Either party can see a cancellation quote and cancel a funded booking under `docs/cancellation-policy.md` (FR-17).
- R21. A dispute freezes the payout until an admin releases, refunds or splits it (FR-18).
- R22. A worker registers a payout account, and only the provider's token is stored. Workers see earnings and clients see charges and refunds (FR-15, `AGENTS.md` rule 10).

**Profiles and trust**

- R23. A worker has one offering per category with rate, area, availability, photos, clips and certificates, shown on a public profile (FR-03, FR-04).
- R24. A user uploads an ID document, an admin decides, and approval raises the user to level 2 (FR-02).
- R25. Reviews stay hidden until both sides have reviewed or the window closes, and a rating belongs to its category (FR-19).
- R26. A user can report a user or job and block a user, and a blocked pair cannot apply to, hire or message each other (FR-20).

**Messaging**

- R27. A client and an applicant can chat about one application (FR-21).
- R28. A new applicant, a hire, a payment and a message each produce one stored notification and one push (FR-22).

**Admin and matching**

- R29. Admins act through endpoints gated by admin level, cannot decide their own cases, and every admin action is written to the audit log (FR-23, NFR-08).
- R30. A daily task compares the ledger with the provider's records and raises an alert on any difference (NFR-06).
- R31. Workers get recommended jobs and clients get ranked applicants from rule-based scoring, each with a one-line reason from the AI or from the rules when the AI is down (FR-24, FR-26, NFR-12, NFR-13).
- R32. The AI drafts an application note on request, and no AI code path creates an application, a booking or a rejection (FR-25, FR-27, `AGENTS.md` rule 12).

**Documentation**

- R33. `docs/api.md` lists every endpoint the API serves and no longer refers to Supabase.

### Acceptance Examples

- AE1. **Covers R3, R4.** Given a person signed in with Google who has no phone on the account, when they verify a phone number that an existing account already holds, then the Google sign-in method belongs to the existing account and the empty account is gone.
- AE2. **Covers R3.** Given two accounts whose Google and Apple emails match, when neither has verified the other's phone, then they stay two accounts.
- AE3. **Covers R17.** Given a booking awaiting payment, when the same provider message arrives twice, then the booking is funded once and the ledger holds one hold row.
- AE4. **Covers R16.** Given a job priced at R1,000, when the client hires, then the booking shows price 100000, fee 15000 and total 115000 cents.
- AE5. **Covers R20.** Given that R1,150 booking 20 hours before its start, when the client asks for a quote, then the refund is 86250, the worker receives 25000 and the platform keeps 3750 cents.
- AE6. **Covers R26.** Given user A has blocked user B, when B applies to A's job, then the API answers `403 blocked`.

### Scope Boundaries

- No mobile, web or admin screens. Each screen task builds its screen against the endpoints here.
- No real provider adapters. Payment, SMS, storage, push, chat and AI providers are not chosen, so each unit builds the interface and a fake.
- No Sprint 11 hardening and no Sprint 12 launch work.
- No endpoints for job alerts, instant booking, several workers per job or rehiring (FR-07, FR-11, FR-12, FR-13). `docs/api.md` marks them not specified.
- No email-and-password sign-in.
- Considered and not built: joining accounts by matching email. An email from one provider does not prove who holds an account at another, and a wrong join hands an account to a stranger. A request from users who lose access to their phone would change this.
- Considered and not built: signed tokens that the API checks without a database read. Every request already reads the user for `can()`, so a stored session costs nothing extra and can be ended at once (KTD6). Measured session-lookup load would change this.
- Considered and not built: telling the owner when a sign-in method is added or removed. Adding or removing one already needs a fresh PIN on the account's phone (KTD10), and stored notifications only arrive in Sprint 6. A reported account takeover would change this.
- Considered and not built: a shared rate limiter across API instances. One instance runs at launch. A second instance would change this.

#### Deferred to Follow-Up Work

- CI workflows and the test and live environments: issues #44 to #47.
- Account deletion and notification choices: Sprint 11 issue #146.
- The real payment adapter, once the provider confirms it can hold funds for several days.
- A scheduler that calls the task routes with the service secret. It is a deployment prerequisite for Sprint 4 and belongs with the environments in issues #46 and #47. Until it exists, auto-release and unpaid expiry do not run.
- Alerts when a task run or a payout transfer keeps failing. NFR-11 requires them and no sprint holds them yet.

### Open Questions

- **Blocking U8:** the minimum age. `docs/requirements.md` assumes 18.
- **Blocking U16 and U17:** the payment window and the auto-release window. Neither has a value in any doc, and 48 hours is only proposed for auto-release.
- **Blocking the first pull request:** `AGENTS.md` says to branch from `main`, while `docs/decisions.md` says to branch from `develop`, which does not exist on origin yet.
- **Deferred to U27:** how admins sign in. This plan assumes the same sign-in endpoints, with the console refusing accounts that have no admin level, and the first super admin set by a seed script. Whether admins, who can move escrow, need a second factor is part of this question.
- **Deferred:** whether support staff may read chats (`docs/permissions.md`).
- **Deferred:** how a user changes their phone number. R3 forbids removing the phone and no unit replaces it, so a user who changes number keeps an account tied to the old one.
- **Deferred to the web sign-in task:** how the web app holds the session token. The API reads it from the `Authorization` header. A cookie would need cross-site request protection on every write route, which no unit plans.

### Sources

- `docs/database.md` owns the 18 tables, enums, indexes and access table. This plan adds five tables and relaxes four columns (KTD7, KTD11, KTD13, KTD18).
- `docs/database-structure.md` owns migration naming, the policy pattern and the migration order by sprint.
- `docs/permissions.md` owns both matrices, the six override rules and the `can()` pseudocode.
- `docs/pseudocode.md` owns the business procedures. Units cite a procedure by name and do not restate it.
- `docs/api.md` owns the 37 existing endpoints, the error table and the access table.
- `docs/file-structure.md` owns the layout of `apps/api` and `packages/`.
- `.claude/rules/api.md`, `.claude/rules/db.md` and the `new-endpoint` and `new-migration` skills own the per-change steps.
- No web research was run. The Google and Apple token checks in KTD9 follow general OpenID Connect practice and must be checked against each provider's current documentation in U9.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Fastify serves HTTP.** Its hook chain matches the middleware order in `docs/file-structure.md`, and it bundles to one file. It needs an entry in `docs/decisions.md`.
- KTD2. **Kysely over `pg` runs queries, and `kysely-codegen` fills `pnpm gen:types`.** Queries stay close to SQL and are type-checked against the generated schema. dbmate still owns every migration. It needs an entry in `docs/decisions.md`.
- KTD3. **Zod schemas in `packages/shared/src/types/api.ts` validate requests and type the client.** The API and `packages/api-client` then cannot drift apart.
- KTD4. **Vitest runs API tests against the local PostgreSQL, with fake adapters and no database mocks.** Row-level security and constraints are part of the behaviour under test.
- KTD5. **Each request runs in one transaction that first sets `app.user_id`.** Three paths run with `app.system` instead, through one helper in `apps/api/src/lib/db.ts`: the webhook route, the task routes, and sign-in. Sign-in means the session lookup in the auth middleware and the services in `apps/api/src/services/auth.ts` and `apps/api/src/services/identity.ts`, each in its own short transaction before the request's transaction sets `app.user_id`. A refusal that must leave a record commits that record before the error is returned: a PIN attempt count, a resend count, and a provider message the webhook refused. The matching services run their queries in a separate read-only transaction with the caller's `app.user_id`.
- KTD6. **Sessions are random tokens stored hashed in a `sessions` table.** Signing out deletes the row, which ends access on the next request. Suspension keeps sessions, and `can()` refuses the writes (R5).
- KTD7. **Sign-in methods live in `auth_identities`, one row per provider and provider subject.** `users` stays provider-neutral, as `docs/database.md` requires.
- KTD8. **The API creates and checks one-time PINs itself, and the SMS adapter only sends text.** Changing SMS vendor is then one adapter. PINs are stored hashed, expire, and allow a fixed number of attempts and resends, with the limits in `packages/shared/src/constants/limits.ts`.
- KTD9. **For Google and Apple the app sends the provider's ID token and the API verifies it.** The API checks signature against the provider's published keys, issuer, audience, expiry and nonce. The nonce is issued by the API, single use, and stored hashed with a short expiry, so a captured token cannot be replayed. No server redirect flow is built.
- KTD10. **An identity joins an account in two ways only: a signed-in user adds it, or a phone verification matches the account's phone.** This rules out joining by email (AE2). Adding or removing a sign-in method while signed in needs a PIN verified on the account's phone within a limit in `limits.ts`, so a stolen session alone cannot add one.
- KTD11. **A `users` row is created at first sign-in, with `phone`, `first_name`, `surname` and `date_of_birth` nullable until registration completes.** A new `registered_at` marks level 1. Sessions and identities then always point at a user. The alternative, holding unregistered sign-ins in a separate table, needs a second kind of session.
- KTD12. **The fee rate is stored as 1500 basis points and all money maths is integer.** The fee rounds half up to the cent. In a cancellation split the client's refund takes the remainder, so the three amounts always sum to the amount paid.
- KTD13. **On routes with a signed-in user, idempotency keys are stored per user with a hash of the request and the stored response, written in the request's transaction.** The same key with a different request returns `idempotency_conflict`. The sign-in routes, the webhook and the task routes store nothing and are safe to retry by their own rules: a PIN and a nonce are single use, a provider message is unique by `provider_event_id`, and tasks check status under the row lock. No stored response may hold a session token.
- KTD14. **Every booking status change goes through one transition function that locks the booking row.** Only the webhook handler can request the change to funded.
- KTD15. **The database refuses updates and deletes on `ledger_entries`.** `jeeker_app` gets insert and select only, and a trigger raises on anything else.
- KTD16. **Task routes require a service secret compared in constant time, and the webhook route requires a valid provider signature.** Neither accepts a user session.
- KTD17. **Each outside service is an interface with a fake, chosen by config.** Auth, storage, push, realtime and llm live in `apps/api/src/adapters/`, and payments in `packages/payments`. Local development and tests use the fakes. The API refuses to start with any fake selected when the environment is production, because a fake accepts forged payment messages and sign-in tokens.
- KTD18. **Notifications are rows in a new `notifications` table, and the push is sent after the transaction commits.** A failed push never undoes a hire or a payment, and the list on S-07 is still correct.
- KTD19. **One projection function per public shape removes private columns.** Row-level security hides rows, not columns, so the job address, surname and phone are dropped in the API (`docs/database.md`, Access rules).
- KTD20. **The level each permission needs is data in `packages/shared/src/permissions/matrix.ts`.** Moving ID verification later is then one edit.

### High-Level Technical Design

Components and what may call what:

```mermaid
flowchart TB
  Apps[mobile, web, admin] --> Client[packages/api-client]
  Client --> Routes[apps/api routes]
  Routes --> MW[middleware: errors, auth, can, idempotency]
  MW --> Services[services]
  Services --> DB[(PostgreSQL)]
  Services --> Pay[packages/payments]
  Services --> Adapters[adapters: auth, storage, push, realtime, llm]
  Routes --> Shared[packages/shared: matrix, constants, schemas, errors]
  Services --> Shared
  Provider[payment provider] --> Webhook[webhooks/payments]
  Scheduler[scheduler] --> Tasks[tasks/*]
  Webhook --> Services
  Tasks --> Services
```

Sign-in, for all three methods:

```mermaid
sequenceDiagram
  participant App
  participant API
  participant Adapter as auth adapter
  participant DB
  alt phone
    App->>API: POST /v1/auth/otp/request
    API->>DB: store hashed PIN
    API->>Adapter: send PIN by SMS
    App->>API: POST /v1/auth/otp/verify
    API->>DB: check PIN, attempts, expiry
  else Google or Apple
    App->>API: POST /v1/auth/google or /apple with ID token
    API->>Adapter: verify token
  end
  API->>DB: find or create identity and user
  API->>DB: insert session, hashed
  API-->>App: session token
```

How an identity finds its account:

```mermaid
flowchart TB
  A[Verified identity arrives] --> B{Identity already stored?}
  B -->|yes| C[Sign in to its user]
  B -->|no| D{Caller already signed in?}
  D -->|yes| E[Add identity to caller's user]
  D -->|no| F{Is it a phone that a user already holds?}
  F -->|yes| C
  F -->|no| G[Create user and identity]
  E --> H{Phone identity, and another user holds that phone?}
  H -->|no| J[Done]
  H -->|yes| K{Caller registered, or that user already has this provider?}
  K -->|yes| L[Refuse, no merge]
  K -->|no| I[Move caller's identities and sessions to that user, delete the empty user]
```

New tables beside the 18 in `docs/database.md`:

```mermaid
erDiagram
  users ||--o{ auth_identities : has
  users ||--o{ sessions : has
  users ||--o{ notifications : receives
  users ||--o{ idempotency_keys : sends
  auth_identities {
    uuid id
    uuid user_id
    text provider
    text subject
    text email
  }
  sessions {
    uuid id
    uuid user_id
    text token_hash
    timestamptz expires_at
  }
  auth_challenges {
    uuid id
    text kind
    text phone
    text code_hash
    int attempts
    timestamptz expires_at
  }
  notifications {
    uuid id
    uuid user_id
    text kind
    jsonb target
    timestamptz read_at
  }
  idempotency_keys {
    uuid user_id
    text key
    text request_hash
    jsonb response
  }
```

Booking status, the only path each change may take:

```mermaid
stateDiagram-v2
  [*] --> awaiting_payment: hire
  awaiting_payment --> funded: verified provider message
  awaiting_payment --> cancelled: payment window ends
  funded --> marked_done: worker marks done
  funded --> refunded: cancelled under policy
  funded --> disputed: dispute raised
  marked_done --> completed: client confirms or timer ends
  marked_done --> disputed: dispute raised
  disputed --> completed: admin releases or splits
  disputed --> refunded: admin refunds
```

### Sequencing

Units follow the roadmap's sprints. Within a sprint, the migration unit lands before the endpoint units that read it. U1 to U5 block everything. U6 to U9 block every endpoint that needs a signed-in user. Offerings are created through the API from U18 and ID approval from U25, so until then the tests of U11, U13 and U15 seed offerings and `id_verified` directly.

### Risks

| Risk | Effect | Response |
| --- | --- | --- |
| The payment provider cannot hold funds for days | R17 and R18 change shape | Money units build against the interface only. Issue #53 proves the hold before Sprint 3 |
| Apple sends the user's name only on the first sign-in | A lost first response leaves no name | U9 saves the name at once, and basic details asks for it anyway |
| A phone number is recycled to a new person | The new holder verifies it and enters the old account | Recorded as a known limit. Reported cases are handled by suspension through the admin console |
| SMS cost and abuse through PIN requests | Cost and lockout of real users | KTD8 limits, per phone and per network address |
| `docs/api.md` drifts again | Screens build against the wrong contract | U31 rewrites it first, and each endpoint unit updates it in the same pull request |

---

## Implementation Units

| Unit | Title | Sprint | Key paths | Depends on |
| --- | --- | --- | --- | --- |
| U1 | API service skeleton | 0 | `apps/api/src/index.ts`, `apps/api/build.ts` | none |
| U2 | Database access and request transaction | 0 | `apps/api/src/lib/db.ts` | U1 |
| U3 | Shared package: matrix, constants, errors | 0 | `packages/shared/src/` | none |
| U4 | Idempotency | 1 | `apps/api/src/middleware/idempotency.ts` | U6 |
| U5 | Payments interface and fake | 0 | `packages/payments/src/` | U3 |
| U6 | Users and sign-in schema | 1 | `database/migrations/` | U2 |
| U7 | Phone PIN sign-in and sessions | 1 | `apps/api/src/routes/auth.ts` | U6 |
| U8 | Account endpoints | 1 | `apps/api/src/routes/me.ts` | U7 |
| U9 | Google and Apple sign-in, linking | 1 | `apps/api/src/services/identity.ts` | U7 |
| U10 | Categories, offerings, jobs, applications schema | 2 | `database/migrations/` | U6 |
| U11 | Job endpoints | 2 | `apps/api/src/routes/jobs.ts` | U10 |
| U12 | Browse and filter jobs | 2 | `apps/api/src/services/jobSearch.ts` | U10 |
| U13 | Applications | 2 | `apps/api/src/routes/applications.ts` | U11 |
| U14 | Bookings and ledger schema | 3 | `database/migrations/` | U10 |
| U15 | Hire, applicants, booking read | 3 | `apps/api/src/services/hiring.ts` | U14, U5 |
| U16 | Payment webhook and unpaid expiry | 3 to 4 | `apps/api/src/routes/webhooks/payments.ts` | U15 |
| U17 | Completion, payout, auto-release | 4 | `apps/api/src/services/payouts.ts` | U16 |
| U18 | Offerings, media and public profile | 5 | `apps/api/src/routes/offerings.ts` | U10 |
| U19 | Rule-based matching | 5 | `apps/api/src/services/matching/score.ts` | U18 |
| U20 | Shortlist and reject | 6 | `apps/api/src/routes/applications.ts` | U15, U22 |
| U21 | Chat | 6 | `apps/api/src/routes/chats.ts` | U13 |
| U22 | Notifications and push | 6 | `apps/api/src/services/notify.ts` | U16, U21 |
| U23 | Cancellation and refunds | 7 | `apps/api/src/services/cancellation.ts` | U17 |
| U24 | Disputes and reviews | 7 | `apps/api/src/services/disputes.ts` | U17 |
| U25 | ID verification and certificates | 8 | `apps/api/src/routes/admin/verifications.ts` | U18 |
| U26 | Reports, blocks and audit log | 8 | `apps/api/src/routes/reports.ts` | U13, U15, U21 |
| U27 | Admin foundation | 8 | `apps/api/src/routes/admin/` | U26 |
| U28 | Admin operations | 9 | `apps/api/src/routes/admin/` | U27, U24 |
| U29 | Payout account, earnings, receipts, daily check | 9 | `apps/api/src/routes/tasks/reconcile.ts` | U17 |
| U30 | AI reasons, drafted note, suggest-only guard | 10 | `apps/api/src/adapters/llm/` | U19 |
| U31 | Documentation and decisions | 0 to 1 | `docs/api.md` | none |

### U1. API service skeleton

- **Goal:** `apps/api` starts, answers a health check, returns the one error shape, and builds to a single file in a container.
- **Requirements:** R10.
- **Sprint and issues:** Sprint 0. #43, #42.
- **Dependencies:** none.
- **Files:** `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/build.ts`, `apps/api/Dockerfile`, `apps/api/src/index.ts`, `apps/api/src/middleware/errors.ts`, `apps/api/src/lib/config.ts`, `apps/api/src/lib/logger.ts`, `apps/api/tests/routes/health.test.ts`, `.env.example`.
- **Approach:** Fastify (KTD1). Config is read once from the environment and validated, and a missing value stops the start. The logger writes ids and codes only, per `.claude/rules/api.md`. `.env.example` is missing today although `database/README.md` refers to it.
- **Patterns to follow:** the layout in `docs/file-structure.md`.
- **Test scenarios:**
  - `GET /health` returns 200.
  - An unknown route returns 404 with `error.code` `not_found` in the documented shape.
  - A thrown unexpected error returns 500 in the documented shape and logs no request body.
  - Starting with a required variable missing exits with a message naming the variable.
  - Starting with the environment set to production and a fake adapter selected exits with a message naming the adapter (KTD17).
- **Verification:** the bundled file runs in the container with no `node_modules` beside it and answers the health check.

### U2. Database access and request transaction

- **Goal:** Every request runs in one transaction with `app.user_id` set, and system routes run with `app.system` set.
- **Requirements:** R8.
- **Sprint and issues:** Sprint 0. #48, #49, #50.
- **Dependencies:** U1.
- **Files:** `apps/api/src/lib/db.ts`, `packages/shared/src/types/database.types.ts` (generated), `package.json` (`gen:types`), `apps/api/tests/lib/db.test.ts`.
- **Approach:** KTD2 and KTD5. The API connects as `jeeker_app`. `gen:types` currently exits 1 and is replaced by the generator.
- **Patterns to follow:** the `set_config` pattern in `docs/database-structure.md`.
- **Test scenarios:**
  - Inside a request transaction, `current_setting('app.user_id')` equals the caller's id.
  - After the request, a new transaction on the same connection sees no `app.user_id`.
  - A handler that throws leaves no rows behind.
  - Only the webhook route, the task routes, the auth middleware and the two sign-in services use the system helper, and a test fails if any other file imports it.
  - A query through the read-only helper refuses a write.
- **Verification:** `pnpm gen:types` writes the types file from a migrated local database.

### U3. Shared package: matrix, constants, errors

- **Goal:** One place holds the permission matrix, `can()`, the config constants, the error codes and cents arithmetic.
- **Requirements:** R7, R10, R16.
- **Sprint and issues:** Sprint 0 to 1. #63, #42.
- **Dependencies:** none.
- **Files:** `packages/shared/src/permissions/matrix.ts`, `packages/shared/src/permissions/can.ts`, `packages/shared/src/constants/fees.ts`, `packages/shared/src/constants/cancellationPolicy.ts`, `packages/shared/src/constants/limits.ts`, `packages/shared/src/errors.ts`, `packages/shared/src/money.ts`, `packages/shared/src/permissions/can.test.ts`, `packages/shared/src/money.test.ts`.
- **Approach:** `can()` follows the pseudocode in `docs/permissions.md`, with levels as data (KTD20). Money follows KTD12. Level 0 is a user whose `registered_at` is empty (KTD11).
- **Test scenarios:**
  - Each cell of the app matrix: a client at level 2 may `jobs.post` on their own job, and not on another client's.
  - An account that is both client and worker holds both sets.
  - A suspended user is refused every write and allowed to read their own data.
  - An admin is refused a decision on a record that involves them.
  - A super admin passes every admin permission, and a moderator is refused `admin.disputes.resolve`.
  - The fee on 100000 cents is 15000, and on 99999 cents rounds half up.
  - A cancellation split of 115000 at 75% returns three amounts that sum to 115000.
- **Verification:** the matrix in code matches both tables in `docs/permissions.md` cell for cell.

### U4. Idempotency

- **Goal:** A repeated `POST` with the same key returns the first response and runs nothing twice.
- **Requirements:** R9.
- **Sprint and issues:** Sprint 1, after U6 and before U7. #48.
- **Dependencies:** U6.
- **Files:** `database/migrations/<timestamp>_create_idempotency_keys.sql`, `apps/api/src/middleware/idempotency.ts`, `database/tests/idempotency_keys_access.test.sql`, `apps/api/tests/middleware/idempotency.test.ts`.
- **Approach:** KTD13 owns which routes it covers. Keys older than a limit in `limits.ts` are removed by the daily task in U29.
- **Test scenarios:**
  - The same key and body twice returns the same status and body, and one row is written.
  - The same key with a different body returns `409 idempotency_conflict`.
  - Two requests with the same key at the same moment produce one write.
  - A `POST` on a signed-in route without a key returns `422 validation_failed` naming the header.
  - A sign-in request writes no row to `idempotency_keys`.
  - A failed first request stores nothing, so a retry runs.
  - One user cannot read another user's stored response.
- **Verification:** every later signed-in `POST` route passes the repeat test without its own code.

### U5. Payments interface and fake

- **Goal:** API code can hold, release and refund money and verify a provider message through one interface, with a fake for tests.
- **Requirements:** R17, R18, R20.
- **Sprint and issues:** Sprint 0. #52.
- **Dependencies:** U3.
- **Files:** `packages/payments/package.json`, `packages/payments/src/provider.ts`, `packages/payments/src/fake.ts`, `packages/payments/src/verifyWebhook.ts`, `packages/payments/src/fake.test.ts`.
- **Approach:** The interface covers creating a checkout, releasing a payout, refunding, registering a payout account and verifying a message. The fake records calls and can emit signed test messages. The package is server-only, per `docs/repo-map.md`.
- **Test scenarios:**
  - The fake returns a checkout link and records the amount in cents and the currency.
  - A message signed by the fake verifies, and the same message with one byte changed does not.
  - A release for more than was held is refused by the fake.
- **Verification:** no file outside `packages/payments` imports a provider library.

### U6. Users and sign-in schema

- **Goal:** The database holds users, sign-in methods, sessions, PIN challenges and ID verifications, with policies and tests.
- **Requirements:** R1, R2, R3, R5, R8.
- **Sprint and issues:** Sprint 1. #61, #48.
- **Dependencies:** U2.
- **Files:** `database/migrations/<timestamp>_create_users.sql`, `database/tests/users_access.test.sql`, `database/tests/sessions_access.test.sql`, `database/seeds/dev/01_users.sql`, `docs/database.md`.
- **Approach:**
  1. `users` and `id_verifications` as in `docs/database.md`, with the four columns made nullable and `email` and `registered_at` added (KTD11).
  2. `auth_identities` with a unique provider and subject, and at most one identity per provider per user (KTD7).
  3. `sessions` and `auth_challenges` (KTD6, KTD8, KTD9). `auth_challenges` holds PIN challenges and sign-in nonces, told apart by `kind`. Both tables are read and written only by system paths (KTD5).
  4. A check that a registered user has a phone, first name, surname and date of birth.
- **Patterns to follow:** the bookings migration in `docs/database-structure.md`.
- **Test scenarios:**
  - A user updates only their own row, and a connection with no `app.user_id` reads no rows. Hiding surname and phone from other users is tested in the API projections of U8, U15 and U18 (KTD19).
  - `jeeker_app` under a user id cannot read `sessions` or `auth_challenges`.
  - Two identities with the same provider and subject are refused.
  - Setting `registered_at` on a user with no phone is refused.
  - `dbmate rollback` then `dbmate up` leaves the same schema.
- **Verification:** `pnpm test:db` passes and `database/schema/schema.sql` is regenerated.

### U7. Phone PIN sign-in and sessions

- **Goal:** A person signs in with a phone number and PIN, and every later request is tied to their user.
- **Requirements:** R1, R5.
- **Sprint and issues:** Sprint 1. #61.
- **Dependencies:** U6.
- **Files:** `apps/api/src/routes/auth.ts`, `apps/api/src/services/auth.ts`, `apps/api/src/middleware/auth.ts`, `apps/api/src/adapters/auth/sms.ts`, `apps/api/src/adapters/auth/fake.ts`, `packages/api-client/src/auth.ts`, `apps/api/tests/routes/auth.test.ts`.
- **Approach:** Endpoints `POST /v1/auth/otp/request`, `POST /v1/auth/otp/verify` and `POST /v1/auth/sign-out`. KTD6 and KTD8 own the mechanism. The request endpoint answers the same way whether or not the phone has an account. The auth middleware turns a session token into the user and answers `401 unauthenticated` otherwise.
- **Execution note:** Start with a failing test for the request and verify contract.
- **Test scenarios:**
  - A new phone number requests a PIN, verifies it and receives a session, and a user and phone identity exist.
  - The same phone signing in again reaches the same user.
  - A wrong PIN is refused, and after the attempt limit the challenge is dead even for the right PIN.
  - An expired PIN is refused.
  - A second request inside the resend wait returns `429 rate_limited` with when to retry.
  - A used PIN cannot be used again, and a repeated verify returns `401`, not a session.
  - The attempt count is still raised after a refused verify, including two wrong guesses sent at the same moment.
  - After sign-in, the rest of the request runs under `app.user_id`, not `app.system`.
  - A request with no token, an unknown token or an expired session returns `401 unauthenticated`.
  - After sign-out the token returns `401`.
  - The PIN and the session token never appear in logs.
- **Verification:** the fake SMS adapter records exactly one message per accepted request.

### U8. Account endpoints

- **Goal:** A signed-in person completes registration, picks roles and reads their own access.
- **Requirements:** R4, R6.
- **Sprint and issues:** Sprint 1. #62, #63, #64.
- **Dependencies:** U7.
- **Files:** `apps/api/src/routes/me.ts`, `apps/api/src/services/account.ts`, `packages/api-client/src/me.ts`, `apps/api/tests/routes/me.test.ts`.
- **Approach:** `GET /v1/me` and `POST /v1/me/roles` as in `docs/api.md`. New `PATCH /v1/me` saves basic details, and sets `registered_at` once a verified phone and all details are present. The minimum age comes from `limits.ts`.
- **Test scenarios:**
  - `GET /v1/me` for a verified client-and-worker returns the shape in `docs/api.md`.
  - A date of birth under the minimum age returns `422 validation_failed` and the user is not registered.
  - A user with details but no verified phone stays at level 0.
  - Adding the worker type shows worker permissions on the next `GET /v1/me`.
  - An admin account cannot add the client or worker type.
  - `PATCH /v1/me` cannot set `id_verified`, `admin_level` or `payout_recipient`.
- **Verification:** the permission list returned equals what `can()` allows for that user.

### U9. Google and Apple sign-in, linking

- **Goal:** A person signs in with Google or Apple and ends up in one account, joined to their phone.
- **Requirements:** R2, R3, R4. Covers AE1, AE2.
- **Sprint and issues:** Sprint 1. #162, #163, #164, #165.
- **Dependencies:** U7.
- **Files:** `apps/api/src/services/identity.ts`, `apps/api/src/adapters/auth/google.ts`, `apps/api/src/adapters/auth/apple.ts`, `apps/api/src/routes/auth.ts`, `apps/api/src/routes/me.ts`, `packages/api-client/src/auth.ts`, `apps/api/tests/services/identity.test.ts`, `apps/api/tests/routes/auth.social.test.ts`.
- **Approach:** Endpoints `POST /v1/auth/nonce`, `POST /v1/auth/google`, `POST /v1/auth/apple`, `GET /v1/me/identities` and `DELETE /v1/me/identities/{provider}`. KTD9 owns the token check and KTD10 the linking rule. The identity flowchart above is the decision table. Calling the PIN endpoints while signed in attaches the phone to the caller. A merge moves the caller's identities and sessions to the account that already holds the phone, in one transaction, before the empty user is deleted. It is refused with `409 invalid_state` when the caller's account is registered or when the surviving account already has an identity for the same provider.
- **Execution note:** Check KTD9 against Google's and Apple's current documentation before writing the adapters.
- **Test scenarios:**
  - Covers AE1. A Google user with no phone verifies a phone held by an existing account, and one account remains with both methods.
  - Covers AE2. Matching emails across two accounts cause no join.
  - A first Google sign-in creates a user with no phone and level 0.
  - A second sign-in with the same Google subject reaches the same user.
  - A token with the wrong audience, a wrong issuer, an expired token, a bad signature or a wrong nonce each return `401 unauthenticated`.
  - Apple's name, sent on the first sign-in, is saved, and a later sign-in without it keeps the saved name.
  - A signed-in registered user adds Google, then signs in with Google and reaches the same account.
  - Adding a Google identity that another account holds is refused.
  - Removing the only sign-in method, or the phone, is refused.
  - Adding or removing a sign-in method without a recent PIN on the account's phone is refused.
  - The same valid ID token presented twice returns `401 unauthenticated` the second time.
  - A merge into an account that already has a Google identity is refused, and both accounts are unchanged.
  - After a merge the caller's session still works and belongs to the surviving account.
  - A registered account verifying a phone held by another registered account is refused, with no merge.
- **Verification:** no pair of users shares a phone or an identity after any sequence in the tests.

### U10. Categories, offerings, jobs, applications schema

- **Goal:** The Sprint 2 tables exist with policies, tests, seeds and the distance search.
- **Requirements:** R8, R12, R13, R14.
- **Sprint and issues:** Sprint 2. #73, #75, #79.
- **Dependencies:** U6.
- **Files:** `database/migrations/<timestamp>_create_categories.sql`, `<timestamp>_seed_launch_categories.sql`, `<timestamp>_create_offerings.sql`, `<timestamp>_create_jobs_and_applications.sql`, `database/tests/jobs_access.test.sql`, `database/tests/applications_access.test.sql`, `database/seeds/dev/02_jobs_and_bookings.sql`.
- **Approach:** Four migrations in the order `docs/database-structure.md` gives, one per pull request. Category names stay placeholders until issue #59 settles the launch list.
- **Test scenarios:**
  - A worker reads open jobs, and reads a non-open job only if they applied or were hired.
  - An applicant and the job's client read an application, and a stranger does not.
  - A second application by the same worker to the same job is refused.
  - A job with a price of zero or less is refused.
  - The open-job distance index is used for a nearby search on seeded data.
- **Verification:** `pnpm test:db` passes after each migration and after rollback and re-apply.

### U11. Job endpoints

- **Goal:** A client posts, edits, cancels and lists their jobs.
- **Requirements:** R12, R11.
- **Sprint and issues:** Sprint 2. #73, #74, #81.
- **Dependencies:** U10.
- **Files:** `apps/api/src/routes/jobs.ts`, `apps/api/src/services/jobs.ts`, `packages/api-client/src/jobs.ts`, `apps/api/tests/routes/jobs.test.ts`.
- **Approach:** `POST /v1/jobs`, `PATCH /v1/jobs/{id}` and `POST /v1/jobs/{id}/cancel` as in `docs/api.md`, following `postJob` in `docs/pseudocode.md`. New `GET /v1/me/jobs` and `GET /v1/jobs/{id}`. The address leaves the API only for the client and the hired worker (KTD19).
- **Test scenarios:**
  - A verified client posts a job and it is `open`.
  - A post in a category with `needs_review` comes back `in_review`.
  - An unverified client gets `403 id_not_verified`, and a worker-only account gets `403 permission_denied`.
  - Editing another client's job returns `403 forbidden`.
  - Editing or cancelling a job with a funded booking returns `409 invalid_state`.
  - `GET /v1/jobs/{id}` for an applicant has no address field.
  - `GET /v1/me/jobs` pages 20 at a time by cursor.
- **Verification:** each endpoint has allow, wrong-level and other-owner tests.

### U12. Browse and filter jobs

- **Goal:** A worker lists open jobs nearest first and narrows them.
- **Requirements:** R13, R11.
- **Sprint and issues:** Sprint 2. #75, #76.
- **Dependencies:** U10.
- **Files:** `apps/api/src/services/jobSearch.ts`, `apps/api/src/routes/jobs.ts`, `packages/api-client/src/jobs.ts`, `apps/api/tests/services/jobSearch.test.ts`.
- **Approach:** New `GET /v1/jobs` taking a location, a distance and optional category, date range and pay range. Distance is computed in PostgreSQL. Blocked clients' jobs are left out once U26 lands.
- **Test scenarios:**
  - Jobs come back nearest first with a distance each.
  - Each filter alone narrows the result, and all four combine.
  - A job outside the distance is absent.
  - No result carries an address.
  - A client-only account gets `403 permission_denied`.
  - An empty area returns an empty list, not an error.
- **Verification:** the query plan on seeded data uses `jobs_open_location`.

### U13. Applications

- **Goal:** A worker applies once, withdraws, and lists their applications.
- **Requirements:** R14, R12.
- **Sprint and issues:** Sprint 2 and 7. #79, #80, #81.
- **Dependencies:** U11.
- **Files:** `apps/api/src/routes/applications.ts`, `apps/api/src/services/applications.ts`, `packages/api-client/src/applications.ts`, `apps/api/tests/routes/applications.test.ts`.
- **Approach:** `POST /v1/jobs/{id}/applications` and `POST /v1/applications/{id}/withdraw` as in `docs/api.md`, following `applyToJob`. New `GET /v1/me/applications`. The cap check and the insert run in one transaction with the job row locked.
- **Test scenarios:**
  - A verified worker with an offering in the category applies and gets 201.
  - A second application returns `409 already_applied`.
  - With a cap of 2, the third worker gets `409 applications_closed`, including when two apply at the same moment.
  - Applying to a filled or cancelled job returns `409 job_not_open`.
  - A worker with no offering in the category gets `422 requirement_missing`.
  - Withdrawing a hired application returns `409 invalid_state`.
  - A withdrawn application no longer appears for the client.
- **Verification:** the application count for a capped job never exceeds the cap under concurrent tests.

### U14. Bookings and ledger schema

- **Goal:** Bookings and the append-only ledger exist with policies and tests.
- **Requirements:** R8, R19.
- **Sprint and issues:** Sprint 3. #94.
- **Dependencies:** U10.
- **Files:** `database/migrations/<timestamp>_create_bookings_and_ledger.sql`, `database/tests/bookings_access.test.sql`, `database/tests/ledger_append_only.test.sql`.
- **Approach:** Tables as in `docs/database.md`, plus a nullable `payout_sent_at` on `bookings` that records when the provider accepted the transfer. KTD15 owns the ledger rule.
- **Test scenarios:**
  - Each party reads their booking and its ledger rows, and a stranger reads neither.
  - An update or a delete on a ledger row is refused for `jeeker_app`.
  - A second ledger row with the same `provider_event_id` is refused.
  - A second booking for the same application is refused.
- **Verification:** `db-reviewer` has reviewed the migration.

### U15. Hire, applicants, booking read

- **Goal:** A client sees applicants, hires one and gets a checkout link, and both parties can read the booking.
- **Requirements:** R15, R16, R11. Covers AE4.
- **Sprint and issues:** Sprint 3 to 4. #82, #91, #92, #97.
- **Dependencies:** U14, U5.
- **Files:** `apps/api/src/services/hiring.ts`, `apps/api/src/routes/applications.ts`, `apps/api/src/routes/bookings.ts`, `apps/api/src/lib/bookingTransitions.ts`, `packages/api-client/src/bookings.ts`, `apps/api/tests/services/hiring.test.ts`, `apps/api/tests/routes/bookings.test.ts`.
- **Approach:** `GET /v1/jobs/{id}/applicants`, `POST /v1/applications/{id}/hire` and `GET /v1/bookings/{id}` as in `docs/api.md`, following `hireWorker`. New `GET /v1/me/bookings`. KTD14 owns status changes. Contact details and the address are returned only when the booking is funded (KTD19).
- **Test scenarios:**
  - Covers AE4. Hiring on a 100000-cent job returns fee 15000 and total 115000.
  - The response has a checkout link and status `awaiting_payment`, and nothing marks the booking funded.
  - Hiring the same application twice with different keys returns `409 invalid_state`.
  - Hiring on another client's job returns `403 forbidden`.
  - `GET /v1/bookings/{id}` before funding has no address or phone, and after funding has both.
  - A stranger gets `404 not_found` for the booking.
  - The applicants list is refused to anyone but the job's client.
- **Verification:** `money-permissions-reviewer` has reviewed the unit.

### U16. Payment webhook and unpaid expiry

- **Goal:** A verified provider message funds a booking exactly once, and an unpaid booking lapses.
- **Requirements:** R17, R19. Covers AE3.
- **Sprint and issues:** Sprint 3 to 4. #93, #95.
- **Dependencies:** U15.
- **Files:** `apps/api/src/routes/webhooks/payments.ts`, `apps/api/src/routes/tasks/expire-unpaid.ts`, `apps/api/src/middleware/serviceAuth.ts`, `apps/api/src/lib/ledger.ts`, `apps/api/tests/routes/webhooks.payments.test.ts`, `apps/api/tests/routes/tasks.expire-unpaid.test.ts`.
- **Approach:** `POST /v1/webhooks/payments` and `POST /v1/tasks/expire-unpaid` as in `docs/api.md`, following `onPaymentMessage` and `expireUnpaidBookings`. KTD16 owns who may call them. Funding sets the booking funded, the job filled and the application hired in one transaction.
- **Test scenarios:**
  - Covers AE3. The same message twice funds once and writes one hold row.
  - A message with a bad signature returns 400 and changes nothing.
  - A message for an already cancelled booking does not fund it, and the case is logged for refund.
  - A message whose amount differs from the booking total does not fund it.
  - A user session on the task route returns `401`.
  - A booking past its payment window becomes `cancelled`, and one inside it is untouched.
  - A booking funded at the same moment the expiry task runs ends funded.
- **Verification:** no code path other than the webhook handler requests the funded transition.

### U17. Completion, payout, auto-release

- **Goal:** A funded job is marked done, confirmed and paid, or released on its own.
- **Requirements:** R18, R19.
- **Sprint and issues:** Sprint 4. #98, #99, #102.
- **Dependencies:** U16.
- **Files:** `apps/api/src/services/payouts.ts`, `apps/api/src/routes/bookings.ts`, `apps/api/src/routes/tasks/auto-release.ts`, `apps/api/tests/services/payouts.test.ts`, `apps/api/tests/routes/tasks.auto-release.test.ts`.
- **Approach:** `POST /v1/bookings/{id}/mark-done`, `POST /v1/bookings/{id}/confirm` and `POST /v1/tasks/auto-release` as in `docs/api.md`, following `markDone`, `confirmDone`, `releasePayout` and `autoRelease`. Confirm and auto-release set `completed` and write the release and fee rows in one transaction, as `releasePayout` does. The provider transfer runs after the commit with the reference `payout-<booking id>` and sets `payout_sent_at`. A worker below level 3, or a failed transfer, leaves `payout_sent_at` empty, and the auto-release task sends every completed booking where it is empty.
- **Test scenarios:**
  - Marking done sets `marked_done` and an `auto_release_at` from config.
  - Marking done before funding returns `409 invalid_state`.
  - Confirming releases the full price to the worker and writes release and fee rows.
  - For a completed booking the hold equals the release plus the fee.
  - A booking past `auto_release_at` is released by the task, and a disputed one is not.
  - Confirm and auto-release at the same moment release once.
  - A failed provider transfer leaves the booking completed with no `payout_sent_at`, and the next task run sends it once.
  - A worker at level 2 is confirmed, the booking is completed, and no transfer is sent.
- **Verification:** `money-permissions-reviewer` has reviewed the unit.

### U18. Offerings, media and public profile

- **Goal:** A worker builds a profile per category with media, and others see its public parts.
- **Requirements:** R23, R11.
- **Sprint and issues:** Sprint 5. #68, #69, #70.
- **Dependencies:** U10.
- **Files:** `database/migrations/<timestamp>_add_offering_media_and_certificates.sql`, `apps/api/src/routes/offerings.ts`, `apps/api/src/routes/profiles.ts`, `apps/api/src/adapters/storage/`, `packages/api-client/src/offerings.ts`, `database/tests/offering_media_access.test.sql`, `apps/api/tests/routes/offerings.test.ts`, `apps/api/tests/routes/profiles.test.ts`.
- **Approach:** New `GET /v1/categories`, `GET`, `POST` and `PATCH` under `/v1/me/offerings`, `POST /v1/uploads` returning a place to upload to, `POST` and `DELETE` under `/v1/me/offerings/{id}/media`, and `GET /v1/users/{id}/profile`. The storage adapter keeps public media and private documents in separate places (KTD17).
- **Test scenarios:**
  - A worker creates offerings in two categories with different rates.
  - A second offering in the same category is refused.
  - A client-only account is refused `offerings.manage`.
  - The public profile shows first name, photo, offerings, ratings and visible reviews, and no surname or phone.
  - Media attached to another worker's offering is refused.
  - A clip over the length limit in `limits.ts` is refused.
  - A worker cannot set `jobs_completed`, `rating_avg` or `cancellations`.
- **Verification:** a private document path never appears in a public profile response.

### U19. Rule-based matching

- **Goal:** Workers get recommended jobs and clients get ranked applicants from plain scoring.
- **Requirements:** R31.
- **Sprint and issues:** Sprint 5. #122, #125.
- **Dependencies:** U18.
- **Files:** `apps/api/src/services/matching/score.ts`, `apps/api/src/routes/recommendations.ts`, `apps/api/src/routes/applications.ts`, `apps/api/tests/services/matching.score.test.ts`.
- **Approach:** `GET /v1/recommendations/jobs` as in `docs/api.md`, and ranking added to `GET /v1/jobs/{id}/applicants`, following `scoreMatch`, `recommendJobs` and `rankApplicants`. Inputs are limited to the signals NFR-12 allows.
- **Test scenarios:**
  - A worker with two categories gets jobs from both, best score first.
  - The same data returns the same order every time.
  - A worker with no completed jobs is not ranked last by default.
  - Changing a worker's photo, name, gender or age does not change any score.
  - A worker with no offerings gets an empty list.
- **Verification:** the scoring function takes no field outside the allowed signals.

### U20. Shortlist and reject

- **Goal:** A client shortlists and rejects applicants.
- **Requirements:** R15, R32.
- **Sprint and issues:** Sprint 6. #83, #84.
- **Dependencies:** U15, U22.
- **Files:** `apps/api/src/routes/applications.ts`, `apps/api/src/services/applications.ts`, `apps/api/tests/routes/applications.review.test.ts`.
- **Approach:** `POST /v1/applications/{id}/shortlist` and `POST /v1/applications/{id}/reject` as in `docs/api.md`. The undo happens in the app before the call, so a reject is final here.
- **Test scenarios:**
  - Shortlisting sets the flag, and calling again clears it.
  - Rejecting sets `rejected` and creates one notification for the worker.
  - Rejecting a hired application returns `409 invalid_state`.
  - Another client's application returns `403 forbidden`.
- **Verification:** allow, wrong-level and other-owner tests exist for both endpoints.

### U21. Chat

- **Goal:** A client and an applicant exchange messages about one application.
- **Requirements:** R27, R11.
- **Sprint and issues:** Sprint 6. #112, #113.
- **Dependencies:** U13.
- **Files:** `database/migrations/<timestamp>_create_messages_and_device_tokens.sql`, `apps/api/src/routes/chats.ts`, `apps/api/src/adapters/realtime/`, `packages/api-client/src/chats.ts`, `database/tests/messages_access.test.sql`, `apps/api/tests/routes/chats.test.ts`.
- **Approach:** New `GET /v1/chats`, `GET /v1/applications/{id}/messages` and `POST /v1/applications/{id}/messages`. The message is stored first and delivered live through the realtime adapter after commit. The blocked-pair check is added by U26.
- **Test scenarios:**
  - The applicant and the client post and read messages in order.
  - A third user gets `404 not_found` for the thread.
  - A user below level 2 is refused `chat.use`.
  - No chat response contains a phone number field.
  - A failed live delivery still leaves the message stored and readable.
- **Verification:** the thread list labels each thread with its job.

### U22. Notifications and push

- **Goal:** Four events each produce one stored notification and one push.
- **Requirements:** R28.
- **Sprint and issues:** Sprint 6. #114, #115.
- **Dependencies:** U16, U21.
- **Files:** `database/migrations/<timestamp>_create_notifications.sql`, `apps/api/src/services/notify.ts`, `apps/api/src/routes/notifications.ts`, `apps/api/src/routes/me.ts`, `apps/api/src/adapters/push/`, `apps/api/src/services/applications.ts`, `apps/api/src/services/hiring.ts`, `apps/api/src/routes/webhooks/payments.ts`, `apps/api/src/routes/chats.ts`, `database/tests/notifications_access.test.sql`, `apps/api/tests/services/notify.test.ts`.
- **Approach:** New `PUT` and `DELETE` under `/v1/me/devices`, `GET /v1/notifications` and `POST /v1/notifications/{id}/read`. KTD18 owns the order of store and send. This unit adds the four calls to `notify` in the apply, hire, funded and message paths. `device_tokens` arrives in the U21 migration.
- **Test scenarios:**
  - A new applicant, a hire, a funded payment and a message each create one notification for the right user.
  - Each notification names the screen and record to open.
  - A push failure leaves the notification stored and the triggering request successful.
  - A user reads only their own notifications.
  - Registering the same device twice keeps one token.
  - A token the push adapter reports as dead is removed.
- **Verification:** replaying a funded message creates no second notification.

### U23. Cancellation and refunds

- **Goal:** Either party sees what cancelling would cost and cancels under the policy.
- **Requirements:** R20, R19. Covers AE5.
- **Sprint and issues:** Sprint 7. #103, #104.
- **Dependencies:** U17.
- **Files:** `apps/api/src/services/cancellation.ts`, `apps/api/src/routes/bookings.ts`, `apps/api/tests/services/cancellation.test.ts`.
- **Approach:** `GET /v1/bookings/{id}/cancellation-quote` and `POST /v1/bookings/{id}/cancel` as in `docs/api.md`, following `cancellationPolicy`, `cancelBooking` and `refund`. Percentages and time bands come from `cancellationPolicy.ts`. Notice is counted from `original_starts_at`. A policy cancellation ends in `refunded`, as `cancelBooking` sets it.
- **Test scenarios:**
  - Covers AE5. The 20-hour client quote returns 86250, 25000 and 3750.
  - More than 24 hours before the start refunds 100%.
  - Two hours or less refunds 50%.
  - Within 10 minutes of funding, the client is refunded in full.
  - A worker cancelling follows the worker rules in `docs/cancellation-policy.md`.
  - The three amounts sum to the amount paid at every band boundary.
  - A repeated cancel with the same key refunds once.
  - Cancelling a completed booking returns `409 invalid_state`.
- **Verification:** `money-permissions-reviewer` has reviewed the unit.

### U24. Disputes and reviews

- **Goal:** A dispute freezes the payout, and reviews appear together.
- **Requirements:** R21, R25.
- **Sprint and issues:** Sprint 7. #105, #107, #108.
- **Dependencies:** U17.
- **Files:** `database/migrations/<timestamp>_create_reviews_and_disputes.sql`, `apps/api/src/services/disputes.ts`, `apps/api/src/services/reviews.ts`, `apps/api/src/routes/bookings.ts`, `apps/api/src/routes/tasks/close-review-windows.ts`, `database/tests/reviews_access.test.sql`, `database/tests/disputes_access.test.sql`, `apps/api/tests/services/disputes.test.ts`, `apps/api/tests/services/reviews.test.ts`.
- **Approach:** `POST /v1/bookings/{id}/dispute`, `POST /v1/bookings/{id}/review` and `POST /v1/tasks/close-review-windows` as in `docs/api.md`, following `raiseDispute`, `submitReview`, `closeReviewWindows`, `publishReviews` and `recalculateStats`.
- **Test scenarios:**
  - Raising a dispute on a funded or marked-done booking sets `disputed`.
  - A disputed booking is skipped by auto-release.
  - A second dispute on the same booking is refused.
  - One review stays invisible to the other party, and both become visible when the second arrives.
  - A lone review becomes visible when the window closes.
  - A second review by the same author is refused.
  - Publishing recalculates `rating_avg` for that category only.
  - Reviewing a booking that is not completed returns `409 invalid_state`.
- **Verification:** an author always reads their own review, and others only once it is visible.

### U25. ID verification and certificates

- **Goal:** A user submits an ID document or a certificate, an admin decides, and the level and apply check follow.
- **Requirements:** R24, R23, R29.
- **Sprint and issues:** Sprint 8. #65, #66, #67, #71, #72.
- **Dependencies:** U18.
- **Files:** `apps/api/src/routes/me.ts`, `apps/api/src/routes/offerings.ts`, `apps/api/src/routes/admin/verifications.ts`, `apps/api/src/routes/admin/certificates.ts`, `apps/api/src/services/verification.ts`, `database/tests/id_verifications_access.test.sql`, `database/tests/certificates_access.test.sql`, `apps/api/tests/routes/admin.verifications.test.ts`.
- **Approach:** New `POST /v1/me/id-verification` and `POST /v1/me/offerings/{id}/certificates`. The two admin decision endpoints are in `docs/api.md`. Documents go to private storage and are never logged. KTD20 decides which permissions need level 2.
- **Test scenarios:**
  - Submitting an ID creates a pending verification.
  - A moderator's approval sets `id_verified`, and `GET /v1/me` shows level 2.
  - A support admin is refused the decision.
  - An admin deciding their own verification is refused.
  - An unverified user calling a level-2 endpoint gets `403 id_not_verified`.
  - A worker missing an approved certificate for the category gets `422 requirement_missing` on apply, and 201 after approval.
  - Each decision writes one audit row.
  - Only the owner and admins read a document path.
- **Verification:** no document path or content appears in logs during the tests.

### U26. Reports, blocks and audit log

- **Goal:** Users report and block, a blocked pair is refused, and the audit log exists.
- **Requirements:** R26, R29. Covers AE6.
- **Sprint and issues:** Sprint 8. #109, #110.
- **Dependencies:** U13, U15, U21.
- **Files:** `database/migrations/<timestamp>_create_blocks_reports_and_audit_log.sql`, `apps/api/src/routes/reports.ts`, `apps/api/src/routes/blocks.ts`, `apps/api/src/lib/audit.ts`, `packages/shared/src/permissions/can.ts`, `apps/api/src/services/applications.ts`, `apps/api/src/services/hiring.ts`, `apps/api/src/routes/chats.ts`, `apps/api/src/services/jobSearch.ts`, `database/tests/blocks_access.test.sql`, `database/tests/audit_log_access.test.sql`, `apps/api/tests/routes/blocks.test.ts`.
- **Approach:** `POST /v1/reports` as in `docs/api.md`. New `PUT` and `DELETE /v1/blocks/{userId}`. The blocked-pair rule is checked where `can()` is called for apply, hire and message. The audit log is insert-only for `jeeker_app`.
- **Test scenarios:**
  - Covers AE6. A blocked worker applying to the blocker's job gets `403 blocked`.
  - The block works in both directions for apply, hire and message.
  - Blocking oneself is refused.
  - A report is stored as open and readable only by admins.
  - An update or a delete on an audit row is refused.
  - Unblocking restores the actions.
- **Verification:** blocked clients' jobs are absent from U12's results.

### U27. Admin foundation

- **Goal:** Admin accounts reach admin endpoints, see queue counts and decide on held jobs.
- **Requirements:** R29.
- **Sprint and issues:** Sprint 8. #116, #117.
- **Dependencies:** U26.
- **Files:** `apps/api/src/routes/admin/overview.ts`, `apps/api/src/routes/admin/jobs.ts`, `apps/api/src/middleware/can.ts`, `database/seeds/dev/03_admins.sql`, `apps/api/tests/routes/admin.jobs.test.ts`.
- **Approach:** New `GET /v1/admin/overview` and list endpoints for each queue. `POST /v1/admin/jobs/{id}/decision` is in `docs/api.md`. Every admin route writes the audit log through one wrapper, so a new route cannot skip it.
- **Test scenarios:**
  - An app user calling any admin route gets `403 permission_denied`.
  - A moderator releases a held job and it becomes `open`.
  - A removed job is not visible to workers.
  - Overview counts match the rows in each queue.
  - Every admin call in the tests leaves exactly one audit row.
- **Verification:** an admin route registered without the audit wrapper fails a test.

### U28. Admin operations

- **Goal:** Admins manage users, categories, levels, reports and disputes, and read the audit log.
- **Requirements:** R29, R21.
- **Sprint and issues:** Sprint 9. #106, #111, #118, #119, #120.
- **Dependencies:** U27, U24.
- **Files:** `apps/api/src/routes/admin/users.ts`, `apps/api/src/routes/admin/categories.ts`, `apps/api/src/routes/admin/reports.ts`, `apps/api/src/routes/admin/disputes.ts`, `apps/api/src/routes/admin/audit-log.ts`, `apps/api/src/services/disputes.ts`, `apps/api/tests/routes/admin.disputes.test.ts`, `apps/api/tests/routes/admin.users.test.ts`.
- **Approach:** The eight endpoints are in `docs/api.md`. Resolving follows `resolveDispute`. Suspending deletes the user's sessions (KTD6).
- **Test scenarios:**
  - Release pays the worker in full, refund returns the total to the client, and a split moves both amounts, each balancing the ledger.
  - A split whose two amounts exceed the hold is refused.
  - A moderator is refused dispute resolution, and finance is allowed.
  - An admin who is party to the dispute is refused.
  - A suspended user's existing session returns `403 account_suspended` on a write.
  - Only a super admin changes an admin level or reads the audit log.
  - A new category appears in `GET /v1/categories`.
  - A report moves to actioned or dismissed.
- **Verification:** `money-permissions-reviewer` has reviewed the dispute resolution.

### U29. Payout account, earnings, receipts, daily check

- **Goal:** Workers register a payout account and see earnings, clients see charges, and the ledger is checked daily.
- **Requirements:** R22, R30.
- **Sprint and issues:** Sprint 9. #96, #100, #101, #121.
- **Dependencies:** U17.
- **Files:** `apps/api/src/routes/me.ts`, `apps/api/src/routes/tasks/reconcile.ts`, `apps/api/src/services/reconcile.ts`, `apps/api/tests/routes/me.payout-account.test.ts`, `apps/api/tests/services/reconcile.test.ts`.
- **Approach:** `POST /v1/me/payout-account` and `POST /v1/tasks/reconcile` as in `docs/api.md`. New `GET /v1/me/earnings` and `GET /v1/me/payments`. Bank details pass to the provider and are never stored or logged. Registering an account sends the transfer for every completed booking of that worker with an empty `payout_sent_at`. The daily check counts such bookings as owed, not as a mismatch. The same daily task removes idempotency keys older than the limit in `limits.ts`.
- **Test scenarios:**
  - After registering, `users.payout_recipient` holds a token, and no table or log holds bank details.
  - A worker at level 2 with a confirmed booking is paid once they register.
  - Earnings totals equal the worker's release rows, and held amounts equal funded bookings not yet released.
  - A client's payments list equals their hold and refund rows.
  - A deliberate mismatch between ledger and provider records raises an alert, and a match raises none.
  - The task refuses a user session.
  - An idempotency key past the limit is removed, and a newer one is kept.
  - A completed booking with no transfer sent yet raises no alert.
- **Verification:** the alert appears in `GET /v1/admin/overview`.

### U30. AI reasons, drafted note, suggest-only guard

- **Goal:** Recommendations and applicants carry a one-line reason, a worker can ask for a drafted note, and the AI can write nothing.
- **Requirements:** R31, R32.
- **Sprint and issues:** Sprint 10. #123, #124, #126, #127.
- **Dependencies:** U19.
- **Files:** `apps/api/src/adapters/llm/`, `apps/api/src/services/matching/explain.ts`, `apps/api/src/services/matching/draftNote.ts`, `apps/api/src/routes/jobs.ts`, `apps/api/tests/services/matching.explain.test.ts`, `apps/api/tests/services/matching.suggestOnly.test.ts`.
- **Approach:** `POST /v1/jobs/{id}/draft-note` as in `docs/api.md`, following `explain` and `draftNote`. The order always comes from U19's rules, and the AI supplies only text. The adapter has a time limit, after which the rule-based reason is used. The matching services query through the read-only helper (KTD5), while the request's own transaction still holds the idempotency write.
- **Test scenarios:**
  - With the fake AI answering, each item has an AI reason.
  - With the adapter failing or exceeding its time limit, each item has a rule-based reason and the order is unchanged.
  - Drafting a note creates no application.
  - The data sent to the adapter contains no photo, name, gender or age.
  - A write attempted from a matching service is refused by the database.
- **Verification:** turning the AI adapter off changes no response's order or status.

### U31. Documentation and decisions

- **Goal:** The docs describe the backend this plan builds.
- **Requirements:** R33, R2.
- **Sprint and issues:** Sprint 0 to 1. #57, #162.
- **Dependencies:** none.
- **Files:** `docs/api.md`, `docs/database.md`, `docs/requirements.md`, `docs/features.md`, `docs/decisions.md`, `docs/architecture.md`, `docs/screens.md`, `docs/database-structure.md`, `docs/pseudocode.md`, `CHANGELOG.md`.
- **Approach:**
  1. `docs/api.md`: replace the Supabase token and the "Straight to Supabase" section with the session token and the new endpoints in this plan's units, each with its permission.
  2. `docs/database.md`: add the five tables and the relaxed `users` columns.
  3. `docs/requirements.md` and `docs/features.md`: add FR-28.
  4. `docs/decisions.md`: record FR-28, KTD1, KTD2 and KTD6, each with date and reason.
  5. `docs/architecture.md`: replace Supabase Auth and Supabase hosting, which conflict with `docs/decisions.md`.
  6. `docs/screens.md`: S-02 gains the Google and Apple buttons.
  7. `docs/database-structure.md`: add sign-in as the third path that may set `app.system` (KTD5).
  8. `docs/pseudocode.md`: `releasePayout` sends the transfer after the commit and records when it was sent (U17).
- **Test scenarios:** Test expectation: none. Documentation only.
- **Verification:** a search of `docs/api.md` for "Supabase" finds nothing, and the Sprint 0 and 1 endpoints are in its access table.

---

## Verification Contract

| Check | Command or gate | Applies to |
| --- | --- | --- |
| Unit and route tests | `pnpm test <path to test file>` while iterating, `pnpm test` once at the end | every unit except U31 |
| Database tests | `pnpm test:db` | U4, U6, U10, U14, U18, U21, U22, U24, U25, U26 |
| Migration reversal | `dbmate rollback` then `dbmate up` leaves `database/schema/schema.sql` unchanged | every unit with a migration |
| Types | `pnpm typecheck`, after `pnpm gen:types` when the schema changed | every unit |
| Lint | `pnpm lint` | every unit |
| Money and permission review | `money-permissions-reviewer` | U3, U15, U16, U17, U23, U24, U28, U29 |
| Migration review | `db-reviewer` | every unit with a migration |
| Money paths | run against the provider's test mode once a real adapter exists | U15 to U17, U23, U28, U29 |

## Definition of Done

- Every requirement R1 to R33 is covered by a passing test or, for R33, by the U31 check.
- Every endpoint has a test for allowed, refused by type or level, and someone else's record.
- Every policy has a pgTAP test.
- For every completed booking in the tests, the hold equals the release plus the fee plus any refund.
- No secret, PIN, session token, bank detail or document path appears in logs or test output.
- `docs/api.md` and `docs/database.md` match the code in the same pull request as each change, and every route file has its endpoints in the access table of `docs/api.md`.
- New decisions are in `docs/decisions.md` with date and reason.
- Each unit's sprint issues are closed or updated.
- Code from abandoned attempts is removed from the diff.

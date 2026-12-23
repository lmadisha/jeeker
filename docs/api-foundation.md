# Jeeker API reference

> **Superseded where it disagrees with `docs/api.md`.** Kept from PR #1. It assumes the client pays after completion and the stack uses Supabase. Current rules: escrow at hire, plain PostgreSQL (see `docs/decisions.md`).

**Draft contract · v1 · 10 November 2026**

This document specifies the shared HTTP API for Jeeker's responsive website, iOS app, Android app and admin workspace. It covers the [product requirements](archive/product-requirements.md), the [architecture](archive/architecture.md) and the two existing [database migrations](../database/README.md). It is a development specification. **No HTTP routes described here are implemented or deployed yet.**

The database already enforces several capacity, financial and support rules. It does not yet supply all the authorised server commands, projections or supporting records below. Endpoint tables distinguish their storage readiness:

| Mark | Meaning |
| --- | --- |
| **B** | Core records exist in migrations 001/002. An authenticated HTTP handler, scoped command and integration tests are still required. |
| **E** | Additional records, columns or access interfaces are required as well as the HTTP handler. These are proposed first-release or pilot contracts. |
| **L** | Later feature, currently R23 rehire. Keep disabled until that stage is approved. |

An endpoint marked B can still require command receipts, audit records and the cross-cutting changes in section 13. Marks do not indicate that an endpoint is ready to use. Policy choices remain subject to the [cancellation and refund review](archive/cancellations-and-refunds.md).

Jump to [permissions](#2-roles-and-access-rules), [account/profile routes](#4-accounts-profiles-and-media-endpoints), [job routes](#5-postings-and-discovery-endpoints), [applications/hiring](#6-applications-review-and-hiring-endpoints), [bookings/payments](#7-bookings-completion-and-payments), [support/admin](#8-support-reports-and-admin-endpoints), [AI/pilot routes](#9-ai-availability-evidence-and-pilot-extensions), [examples/errors](#11-errors-and-response-examples) or [implementation gaps](#13-database-mapping-and-work-still-required).

## 1. Transport and conventions

The logical base path is `/v1`. The deployment supplies the host and any gateway prefix as `JEEKER_API_BASE_URL`. Local, staging and production use separate configuration, databases, storage and provider credentials. No production hostname has been selected.

| Concern | Contract |
| --- | --- |
| Transport | HTTPS outside local development. JSON requests and responses use UTF-8 and `application/json`. Errors use `application/problem+json`. |
| Authentication | `Authorization: Bearer <Supabase access token>` on all member and admin routes. The provider webhook is the explicit exception. |
| Identity | Derive the account from the verified token subject. Never accept `actor_id`, `client_id`, `worker_id`, `author_id`, `from_admin` or roles as authority from a request body. A target worker ID is allowed only where explicitly listed. |
| Naming | `snake_case` JSON properties. `posting` means published terms, `occurrence` means one dated shift, `booking` means one hired worker on that date. |
| IDs | UUID strings for account and marketplace records. Database bigint identifiers such as category, transition and reply IDs are decimal **strings** in JSON to avoid precision loss. |
| Time | RFC 3339 timestamps with explicit offset in requests, UTC `Z` timestamps in responses. Return the posting's IANA `time_zone` for local display. Server time decides eligibility and deadlines. |
| Money | Integer minor units, never floating point rand. `100000` is R1,000. Currency is `ZAR` at launch. Server fee is `1500` basis points, or 15%, paid by the client. |
| Success | Single resource: `{ "data": { ... } }`. Collection: `{ "data": [], "page": { "next_cursor": null } }`. A `204` response has no body. |
| Created resources | `201` plus `Location` identifying the canonical resource, unless the table defines an asynchronous operation. |
| Correlation | Return an opaque `X-Request-ID` on every response and in problem details. Treat a caller-supplied correlation value as untrusted. |
| Strict input | Reject unknown body properties. Required fields cannot be null. Optional fields, null handling and limits are specified below. Never mass-assign request bodies to database rows. |
| Private data | Default `Cache-Control: no-store` for authenticated responses. Keep intentional offline feed caching in the app's account-scoped store, label stale records and clear it on sign-out. |

Verify the JWT signature, expiry, issuer and intended audience using the configured Auth integration. Decoding a token is not verification. Check current database role membership and ownership on every operation, including reads and retries. Supabase documents verified claims and bearer authentication in its [JWT guide](https://supabase.com/docs/guides/auth/jwts) and [function authentication guide](https://supabase.com/docs/guides/functions/auth).

Registration, sign-in, token refresh, recovery and sign-out use Supabase Auth's SDK and configured authentication flows. They are not duplicate Jeeker password endpoints. The pilot sign-in method is still an open product decision. After obtaining a verified session, call `PUT /me` to initialise the Jeeker account.

### Pagination and filters

Every list accepts `limit` (default 20, maximum 100) and an opaque `cursor`. AI comparison accepts a smaller explicit batch described below. Invalid limits, unsupported filters and malformed cursors return `422`. A cursor is bound to the caller's authorised scope, filters and sort, and never grants access by itself. Apply authorisation and filters **before** the limit.

The [open-jobs feed](api.md#browsing-open-jobs) at `GET /v1/jobs/open` orders urgent jobs first, then nearest within each group, with job ID ascending as the tie-breaker. Applications use `(submitted_at DESC, id DESC)`, bookings `(booked_at DESC, id DESC)`, queries `(opened_at DESC, id DESC)`, and messages/replies `(sent_at ASC, id ASC)`. Other lists use a documented stable ID tie-breaker. `next_cursor: null` means the end. Pagination reflects current records, so clients deduplicate by ID as live data changes. The API does not promise snapshot pagination or an exact total count.

### Idempotency and concurrent actions

Every state-changing POST, PUT, PATCH or DELETE requires `Idempotency-Key: <UUID>`. Read-only POST operations (`/postings/preview` and `/ai/*`) do not. Webhooks use the provider event identifier instead.

Scope the key to the authenticated account, HTTP method and operation family, such as `hire-application`. Include the canonical target path, validated body and relevant preconditions in the fingerprint. The same key and request returns the original resource identifier without repeating side effects. Return its current authorised representation with `200` on replay, or `202` while the original asynchronous operation is pending. Preserve `204` for a repeated deletion. Include `Idempotency-Replayed: true` on a replay. Never replay private content after the caller loses access.

A changed body or target under an already claimed operation/key returns `409 IDEMPOTENCY_CONFLICT`. A concurrent unfinished request returns `409 REQUEST_IN_PROGRESS` with `Retry-After`. Persist the command receipt and local changes in one transaction. Retention must cover the entire retry/reconciliation period and be decided before production. Do not expire money-operation keys while an external outcome is unresolved.

After a timeout, reuse the key and refresh the resource. Create a new payment attempt only after the provider definitively confirms failure of the prior attempt. A successful database commit and an external provider call cannot be one transaction: use a durable pending operation and reconciliation. The current `command_receipts` table stores a UUID resource reference only; it needs an extension or companion record for bigint reply IDs, pending operations, deletion results and response metadata.

## 2. Roles and access rules

| Capability | Client | Worker | Admin |
| --- | --- | --- | --- |
| Manage account | Own account | Own account | Own account |
| View member-visible profiles | Yes | Yes | Yes |
| Publish and close intake | Own postings/dates | Requires client role | Requires client role and ownership |
| Discover and apply for work | Requires worker role | Own applications | Requires worker role |
| View applicants, shortlist, pass and hire | Own posting's applicants | Own application only, without client review decision | Cross-account read through admin routes, no ordinary hiring override |
| Read a booking and its timeline | Own booking as posting client | Own assigned booking | Operational projection through admin routes |
| Request completion | No | Assigned worker | No marketplace override |
| Confirm completion and start checkout | Posting client | No | No marketplace override |
| Cancel before the start | Own booking | Own assigned booking | Separate issue decision workflow |
| Read/reply to support | Own reported threads | Own reported threads | All threads |
| Resolve support, moderate, approve remedies | No | No | Current provisioned admin, audited commands |
| View operational data across accounts | No | No | Explicit admin projections |
| Grant/revoke admin membership | No | No | Trusted provisioning operation outside this API |

One account may hold both client and worker memberships. A UI role switch never changes server authority. An admin who is also a client must own the posting to use a client command. The API rejects self-application and self-hiring even when both roles are enabled.

`Member` below means an account with a client or worker role. `Session` means a verified identity, including during account setup. `Participant` means the posting client or that booking's assigned worker. Admin-only membership does not automatically enable member write actions.

Use `401` for an absent/invalid session and `403` for a missing required role on a known operation. Use `404` for a private resource that does not exist **or is outside the caller's scope**, to avoid revealing other users' records. Do not return a private resource before checking ownership. The HTTP status semantics follow [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html).

### Field visibility

| Projection | Included | Excluded |
| --- | --- | --- |
| Worker profile | Display name, city, introduction, skills, categories, visible samples, declared/checked evidence, opted-in completed title and month | Payout references, bank/card details, exact address, reports, private availability, client review decisions |
| Discovery date | Title, description, area/city, times, category, skills, per-worker pay, client identity, capacity and intake status | Exact meeting address/instructions, applicants, messages, reports |
| Application for worker | Own statement, chosen evidence, application state and own booking ID if selected | Client shortlist/pass decision, competitors, AI comparison |
| Application for posting owner | Applicant profile/evidence, statement, application state and review decision | Worker's private support, travel cost, payout account or unrelated applications |
| Booking for participants | Agreed terms, relevant lifecycle events, amounts and payment progress | Other workers' bookings/messages, raw provider events, private support narratives |
| Support thread | Reporter, their messages, admin replies and resolution | Other threads and private staff notes, if staff notes are added later |
| Admin operations | Explicit account/role, job, application, booking, collection and refund summaries | Passwords, tokens, payment credentials, raw provider secrets and unrestricted address/media access |

Exact meeting details are a separate endpoint: the posting owner can read them, and a worker can read them only through their active `booked`, `awaiting_confirmation` or `under_review` booking. A cancelled or completed worker booking loses this access. An unrelated application, accepted invitation or admin dashboard does not grant it. Already disclosed information cannot be recalled from someone's memory or screenshots.

## 3. Shared resource shapes and validation

All fields below are response fields unless named in an endpoint's input column. Fields marked optional may be omitted in input. Output nullable fields use JSON null. Private fields are omitted entirely when not authorised.

| Resource | Main response fields |
| --- | --- |
| Account | `id`, `display_name`, `roles[]` containing `client`, `worker`, `admin`, `worker_profile` or null |
| Profile | `account_id`, `display_name`, `introduction`, `country_code`, `city`, `skills[]`, `category_ids[]`, visible `portfolio_items[]`, opted-in `work_history[]` |
| Posting | `id`, `client_id`, `category_id`, `title`, `description`, `country_code`, `city`, `area`, `time_zone`, `cadence`, `skill_tags[]`, `worker_pay_minor`, `client_fee_bps`, `client_fee_minor`, `client_total_minor`, `max_workers`, `maximum_date_total_minor`, `currency`, `policy_version` |
| Occurrence | `id`, `posting_id`, `starts_at`, `ends_at`, `intake_status`, `max_workers`, `occupied`, `available_places`, posting summary |
| Application | `id`, `occurrence_id`, `worker_id`, `statement`, `state`, `submitted_at`, chosen `evidence_ids[]` (E), `booking_id` or null, plus `review_decision` only for the posting owner/admin projection |
| Booking | `id`, `occurrence_id`, `application_id`, participant IDs, `state`, `booked_at`, immutable money and policy snapshot, own worker's `show_on_profile`, `allowed_actions[]` |
| Payment summary | `booking_id`, `collection_state`, `earned_minor`, `fee_minor`, `total_minor`, `currency`, `collected_at`, `payout_state`, `paid_out_at`, refundable work/fee balances |
| Query | `id`, `kind`, `reason`, `booking_id` or null, `profile_id` or null, `reporter_id`, `opened_at`, derived `status`, `resolved_at`, `resolution` |
| Refund | `id`, `booking_id`, `issue_id`, `work_minor`, `fee_minor`, `total_minor`, `currency`, `state`, `created_at` |

`allowed_actions` helps render controls but is never an authorisation token. Recheck every action on the server. An admin lookup has its own projection and must not accidentally reuse a more permissive participant serializer.

Proposed API limits: display name 1–80 characters, title 1–160, introduction/statement/caption 0–2,000, job description/query/reply/message/reason 1–5,000 where required, at most 50 skills of 1–80 characters each and 20 categories. Trim outer whitespace. A worker must have a nonblank introduction, city, display name, at least one skill and one category before applying. Media and prior work are optional. These limits require implementation and product review.

Validate `country_code = ZA`, `currency = ZAR`, known category IDs and an IANA time zone. Accept every South African city, normalise spelling and never restrict discovery to a few launch metros. `worker_pay_minor` must be an integer from 1 to 999999999999, matching the existing schema. `max_workers` is a positive integer and all computed totals must remain within the JSON safe-integer range. Operational caps on worker count and unusually large amounts remain a decision before launch.

Compute per-worker fee as `floor((worker_pay_minor * 1500 + 5000) / 10000)` using exact integer arithmetic. Compute maximum date total as `max_workers * client_total_minor`. Never round a multi-worker aggregate in place of rounding each booking. Fee rate, computed totals, occupied count, policy snapshot and payment outcome cannot be supplied as authoritative write fields.

## 4. Accounts, profiles and media endpoints

Paths in all tables are relative to `/v1`. Unless shown otherwise, successful GET/PATCH/PUT operations return `200`, creation POSTs return `201`, and deletes return `204`. `—` means no body. Error codes supplement the common errors in section 11.

| Method and endpoint | Permission | Input → response | Guard or notable error | Data |
| --- | --- | --- | --- | --- |
| `PUT /me` | Session, self | `display_name` → Account; `201` on first setup | Create account against token subject, cannot set roles here | B |
| `GET /me` | Session, self | — → Account | `ACCOUNT_NOT_INITIALISED` if setup absent | B |
| `PATCH /me` | Session, self | `display_name` → Account | Explicit allowlist | B |
| `PUT /me/roles/client` | Session, self | `{}` → Account | Adds membership, never removes worker role | B |
| `PUT /me/roles/worker` | Session, self | `introduction`, `country_code`, `city`, `skills[]`, `category_ids[]` → Account | Validate initial profile, adds membership | B |
| `GET /categories` | Session | Pagination → category IDs and names | Read-only managed taxonomy | B |
| `GET /workers/{worker_id}` | Member or admin | — → member-visible Profile | No private fields | B |
| `PATCH /me/worker-profile` | Worker, self | Any of `introduction`, `country_code`, `city`, `skills[]`, `category_ids[]` → own Profile | Arrays replace that owned field, existing applications retained | B |
| `POST /me/portfolio/upload-intents` | Worker, self | `content_type`, `size_bytes` → `upload_id`, signed `upload_url`, required headers, `expires_at`; `201` | Proposed JPEG/PNG/WebP, max 10 MiB, owner-bound object | E |
| `POST /me/portfolio` | Worker, self | `upload_id`, `caption`, `sort_order`, `visible`, optional `category_ids[]` → PortfolioItem | Validate uploaded object/scan and ownership, never accept arbitrary storage key | E |
| `PATCH /me/portfolio/{item_id}` | Worker, owner | `caption`, `sort_order`, `visible`, optional `category_ids[]` → PortfolioItem | Cannot clear moderation flag | B/E for categories |
| `DELETE /me/portfolio/{item_id}` | Worker, owner | — → `204` | Hide immediately, defer physical deletion according to retention | E |
| `GET /portfolio/{item_id}/access` | Authorised viewer | — → signed `url`, `expires_at` | Recheck visibility/moderation and referenced evidence scope | E |
| `PATCH /bookings/{booking_id}/profile-visibility` | Assigned worker | `show_on_profile: boolean` → Booking | Only a completed booking may become visible | B |
| `GET /me/payout-account` | Worker, self | — → `status: not_started/pending/ready/action_required`, safe onboarding guidance | Never return beneficiary/bank references | B/E for provider mapping |
| `POST /me/payout-account/onboarding-sessions` | Worker, self | `return_surface: web/ios/android` → hosted `url`, `expires_at`; `200` or `202` if pending | Server-approved redirects, provider determines readiness | E |

Account and role setup operations return the existing account unchanged when it is already initialised. Use the PATCH operations to edit existing fields. Enabling a role never replaces or removes another role. Removing a marketplace role with active obligations is not part of this initial contract.

Private media stays in a private bucket. The upload intent fixes the object path, owner, MIME type and size, and expires after a proposed 10 minutes. Verify actual content before publishing. Download URLs expire after a proposed 60 seconds and are excluded from logs. Hiding media prevents new URLs; an already issued URL may work until expiry. Historical evidence access and deletion require the retention design in section 13. No general profile search or public unauthenticated profile API is promised for the first release.

## 5. Postings and discovery endpoints

| Method and endpoint | Permission | Input → response | Guard or notable error | Data |
| --- | --- | --- | --- | --- |
| `POST /postings/preview` | Client | PostingInput → resolved occurrences, per-worker and per-date totals, `terms_fingerprint`, current `policy_version`, `expires_at`; `200` | Read-only. Recompute using server fee and local schedule | E |
| `POST /postings` | Client | PostingInput plus `terms_fingerprint`, `accepted_policy_version` → Posting and occurrences | Atomic publication, `TERMS_CHANGED` if preview differs/expired | B/E for acceptance record |
| `GET /me/postings` | Client, owner | Pagination → own postings | Includes dates with closed intake | B |
| `GET /postings/{posting_id}` | Member or admin | — → member-visible Posting | No exact location or applicant details | B |
| `GET /postings/{posting_id}/occurrences` | Member or admin | Pagination → Occurrence list | No cross-date booking data | B |
| `GET /postings/{posting_id}/meeting-details` | Posting owner | — → `address`, `instructions` | Private owner read | B |
| `GET /jobs/open` | Worker | `lat`, `lng`, optional `q` and pagination → open future jobs | Urgent first, then nearest. See [the implemented API contract](api.md#browsing-open-jobs) | B |
| `GET /occurrences` | Worker | `city`, `category_id`, `starts_from`, `starts_before`, repeated `skill`, pagination → open future dates | Open capacity, safe approximate area only | B |
| `GET /occurrences/{occurrence_id}` | Member or admin | — → Occurrence | Availability recomputed at read time | B |
| `POST /occurrences/{occurrence_id}/close-intake` | Posting owner | `reason` → Occurrence; `200` | Close submitted applications, preserve existing bookings | B |
| `GET /bookings/{booking_id}/meeting-details` | Assigned worker with active booking, or posting owner | — → `address`, `instructions` | No access after worker booking cancelled/completed | B |

`PostingInput` contains `category_id`, `title`, `description`, `country_code`, `city`, `area`, `time_zone`, `skill_tags[]`, `worker_pay_minor`, `currency`, `max_workers`, `meeting_details: { address, instructions? }` and `schedule`. It does not contain client ID, fee rate, calculated totals or occurrence occupancy.

`schedule` has `cadence: once|weekly`, `starts_at`, `ends_at`, and `repeat_until` (local date, required only for weekly). Expand a weekly schedule in the named time zone while preserving local wall-clock times. Reject inconsistent offsets or ambiguous/nonexistent local times instead of guessing. Preview and publication validate 1–12 future occurrences, each with start before end. A once schedule has exactly one date and no `repeat_until`. Each date has its own cap, applicants, bookings and payment obligations.

The preview fingerprint covers resolved dates, location, pay, capacity, fee and policy version. Store the preview against its creator and a proposed 15-minute expiry, so an unbound hash cannot substitute for an issued preview. Publication recomputes it, verifies authenticated acceptance and saves acceptance evidence. Later application/hire acceptance must match the posting's immutable `policy_version`; publishing a newer policy does not silently replace an existing agreement. A client cannot change published material terms with PATCH. Publish replacement terms and manage each affected booking explicitly. Closing intake maps to the current `occurrences.cancelled` flag but does **not** cancel booked workers, other dates or trigger refunds. Reopening a deliberately closed date is not part of v1.

Derived `intake_status` is `closed` if explicitly closed, then `started` if the start has passed, then `full` if no places remain, otherwise `open`. Cancellation of one booking can reopen capacity only if the date remains open and future. `occupied` includes completed bookings and excludes cancelled bookings.

## 6. Applications, review and hiring endpoints

| Method and endpoint | Permission | Input → response | Guard or notable error | Data |
| --- | --- | --- | --- | --- |
| `POST /occurrences/{occurrence_id}/applications` | Worker, self | Optional `statement`, ordered `evidence_ids[]` (E), `accepted_policy_version` → Application | Complete profile, future open date, not own posting | B/E for evidence and consent |
| `GET /me/applications` | Worker, self | Optional `state`, pagination → own applications | Omits client review decision | B |
| `GET /applications/{application_id}` | Applicant or posting owner | — → role-specific Application | Ownership enforced before serialization | B |
| `POST /applications/{application_id}/withdraw` | Applicant | `{}` → Application; `200` | Submitted only, locks occurrence before application | B |
| `GET /occurrences/{occurrence_id}/applications` | Posting owner | `state`, `review_decision`, pagination → applicant cards | Includes unranked list, selected/closed filters supported | B |
| `PUT /applications/{application_id}/review-decision` | Posting owner | `decision`, `expected_decision` → Application | Values `unreviewed/shortlisted/passed`; conditional update | B |
| `POST /applications/{application_id}/hire` | Posting owner | `accepted_policy_version` → Booking | Atomic cap check, payout-ready worker, `OCCURRENCE_FULL` | B/E for acceptance record |

Application uniqueness is per worker and occurrence. A retry or new request for the same worker/date returns the existing application with `200`; it never overwrites the submitted statement/evidence. A withdrawn application remains withdrawn and cannot be silently resubmitted in v1. A selected application remains selected even if its booking is later cancelled. Rebooking the same application is outside v1 and must not bypass the unique booking constraint.

`expected_decision` prevents one device's undo from silently replacing a different current decision. A mismatch returns `409 REVIEW_CHANGED`. Shortlist/pass changes no capacity and sends no hire confirmation. Undo is an explicit PUT to the prior decision. Review decisions are editable only while the application is submitted. Hiring is a separate command and can select any otherwise eligible submitted applicant after explicit confirmation.

The hire command locks the occurrence first, reloads the application, checks ownership, start time, intake, capacity, payout readiness and current policy acceptance, then inserts the booking and audit transition in one transaction. Return an existing booking for the same application on retry, including its cancelled state if it was subsequently cancelled. Notifications are emitted after commit through a durable outbox. Other submitted applicants stay eligible until intake is closed, work starts or they withdraw. Filling a date blocks new hires without destroying the remaining shortlist.

## 7. Bookings, completion and payments

| Method and endpoint | Permission | Input → response | Guard or notable error | Data |
| --- | --- | --- | --- | --- |
| `GET /me/bookings` | Client/worker, self | Required `as_role: client/worker`, optional `state`, pagination → own bookings | Requested role must be held | B |
| `GET /bookings/{booking_id}` | Participant | — → Booking | Other workers on the date excluded | B |
| `GET /bookings/{booking_id}/timeline` | Participant | Pagination → safe lifecycle entries | State/money events only, no private report narrative | B/E for full event history |
| `POST /bookings/{booking_id}/completion-request` | Assigned worker | `{}` → Booking; `200` | `booked`, at or after scheduled end | B |
| `POST /bookings/{booking_id}/completion-confirmation` | Posting client | `{}` → Booking; `200` | `awaiting_confirmation`, no unresolved blocking issue | B |
| `POST /bookings/{booking_id}/cancellation` | Participant | `reason` → Booking; `200` | `booked`, strictly before start, zero charge under draft policy | B |
| `GET /bookings/{booking_id}/payment` | Participant | — → Payment summary | Derive status even when no payment row exists | B |
| `POST /bookings/{booking_id}/checkout-sessions` | Posting client | `return_surface: web/ios/android` → CheckoutResult; `200` or `202` | Completed, no blocking issue, authoritative amounts only | E |
| `GET /bookings/{booking_id}/receipt` | Posting client | — → itemised collection/refund receipt | `RECEIPT_NOT_READY` until verified collection | E |
| `GET /bookings/{booking_id}/refunds` | Participant | Pagination → Refund list | No private report text or provider secrets | B |

`CheckoutResult` contains `booking_id`, `status: checkout_ready|processing|collected`, `checkout_url` and `expires_at` (nullable), and `payment`. The return URL is selected from server-approved destinations for the requested surface. Never accept an arbitrary redirect URL. The URL or mobile callback cannot mark a payment collected. The app refreshes the payment endpoint after return.

When checkout is ready return `200`. When a provider operation is accepted but unresolved return `202` and `Retry-After`; the payment GET is the polling resource. An existing verified collection returns `200` with `status: collected` and no checkout URL. A timeout leaves the attempt pending and triggers reconciliation. Reject attempts to supply `amount`, `fee`, `beneficiary_ref`, `payout_state` or a payment success flag.

### State transitions

| Current booking state | Command and authorised actor | Next state |
| --- | --- | --- |
| `booked` | Assigned worker requests completion after end | `awaiting_confirmation` |
| `booked` | Participant cancels before start | `cancelled` |
| `booked` or `awaiting_confirmation` | Participant files a cancellation/safety/quality issue requiring work review | `under_review` |
| `awaiting_confirmation` | Posting client confirms completion | `completed` |
| `under_review` | Admin records a reasoned issue outcome | Restore recorded prior active state, or `completed` or `cancelled` as justified |
| `completed` or `cancelled` | Ordinary lifecycle command | No further lifecycle transition |

Persist every transition with actor, reason and server timestamp. Never expose a generic `PATCH {state: ...}` endpoint. Cancelling releases exactly one place. Completion preserves occupancy. At/after start, cancellation is a support issue rather than the pre-start cancellation command. Existing migrations do not permit `completed → under_review`. Post-completion quality, nonpayment and refund reports remain separate issue records and financial workflow gates; they do not rewrite booking history.

`collection_state` is an API projection: `not_due`, `due`, `pending`, `failed`, `collected`. An unresolved blocking issue is represented separately as `blocked_by_issue: true`. Payout uses the database values `waiting`, `pending`, `confirmed`, `failed`, and cannot advance before collection. A failed payout never changes a verified collection to failed. Refund state is independently `pending`, `confirmed` or `failed`.

Before a payment record exists, show the booked or approved settlement amounts as the expected amounts, null collection/payout timestamps, `payout_state: waiting` and zero refundable balances. `collection_state` is `due` only for a completed booking and `not_due` otherwise. Once a record exists, derive pending/failed/collected from the logical payment and its attempts. A blocked issue gates checkout separately. Return remaining refundable amounts after subtracting both pending and confirmed refund reservations.

This contract follows the agreed post-completion collection model. It does not introduce deposits, escrow or a worker payment guarantee. Partial settlement requires a resolved issue and the approval evidence described below. Preserve the booked amount and record the settled earned amount separately. Provider costs and VAT/invoice treatment are open decisions, so no extra client deduction or tax field is silently assumed.

## 8. Support, reports and admin endpoints

| Method and endpoint | Permission | Input → response | Guard or notable error | Data |
| --- | --- | --- | --- | --- |
| `POST /queries` | Member | `kind`, `reason`, optional single target `booking_id` or `profile_id` → Query | General has no target; other kinds require exactly one | B |
| `GET /me/queries` | Reporter | `status: open/resolved`, `kind`, pagination → own queries | Even an admin uses this route for their own threads | B |
| `GET /queries/{query_id}` | Reporter or admin | — → Query | Booking participation alone grants no thread access | B |
| `GET /queries/{query_id}/replies` | Reporter or admin | Pagination → replies | Historical replies remain readable after resolution | B |
| `POST /queries/{query_id}/replies` | Reporter or admin | `body` → Reply | Open thread only, derive author/from_admin | B/E for receipt/returned reply |
| `GET /admin/queries` | Admin | `status`, `kind`, optional booking/reporter IDs, pagination → all matching queries | Recheck membership on every page | B |
| `POST /admin/queries/{query_id}/resolution` | Admin | `resolution` → Query; `200` | Open only; does not itself move money or bookings | B |
| `GET /admin/members` | Admin | `account_id`, `role`, `city`, pagination → safe account/role summaries | Excludes auth credentials | B |
| `GET /admin/occurrences` | Admin | `posting_id`, `city`, `intake_status`, pagination → operational job/date rows | Based on `jeeker_support.jobs` | B |
| `GET /admin/applications` | Admin | `occurrence_id`, `worker_id`, `state`, pagination → operational application rows | Explicit projection | B |
| `GET /admin/bookings` | Admin | `booking_id`, `state`, pagination → booking/payment summaries | Based on `booking_payments` | B |
| `GET /admin/refunds` | Admin | `booking_id`, `state`, pagination → refund summaries | Explicit projection | B |
| `POST /admin/bookings/{booking_id}/issue-decisions` | Admin | `issue_id`, `outcome: restore/complete/cancel`, `reason` → Booking; `200` | `under_review` only, linked resolved issue, audit | E |
| `PUT /admin/bookings/{booking_id}/settlement` | Admin | `issue_id`, `earned_minor`, `approval_evidence_ids[]`, `reason` → Settlement | Under review or completed, resolved linked issue, positive amount ≤ booked pay, before payment creation | E |
| `POST /admin/bookings/{booking_id}/refunds` | Admin | `issue_id`, `work_minor`, `reason` → Refund; `202` | Verified collection, resolved linked issue, reserve balances atomically | B/E for durable provider operation |
| `POST /admin/portfolio/{item_id}/moderation-actions` | Admin | `action: hide/restore`, `issue_id`, `reason` → ModerationAction | Linked content report, append audit | E |
| `GET /admin/payment-delays` | Admin | `stage`, pagination → oldest waiting stage first | Derived stage/age, no duplicate reminder actions | E |

Allowed query kinds are `general`, `cancellation`, `refund`, `safety`, `quality`, `nonpayment`, `content`. Target validation is stricter than the current generic database constraint: cancellation/refund/quality/nonpayment require a booking belonging to the reporter; content requires a member-visible profile; safety permits either the reporter's booking or a visible profile. General questions have neither target. Reject inappropriate target combinations with `422`.

Opening a booking review issue and moving an active booking to `under_review` must be atomic. Preserve the prior state. A nonpayment escalation must not move a completed booking backwards. Ordinary questions do not freeze unrelated work or money. An issue opened during an in-flight checkout cannot erase or cancel an uncertain provider operation; reconcile first and, if already collected, follow the refund process. Track the blocking issue and its release explicitly before enabling real checkout.

Nonpayment escalation alone must not block the client's ability to pay. Before restoring/completing a booking or releasing a checkout hold, check every linked blocking issue rather than only the issue named in the request. A settlement becomes locked as soon as a payment record/attempt is created; return `409 SETTLEMENT_LOCKED` rather than editing an amount that might already be in flight.

The reporter and admins can read a query. To hear the other booking party's account, create a separately scoped response/evidence workflow or another query and link it internally; never grant access to the original private complaint by inference. The parties receive a sanitised booking/remedy outcome through their timeline. This evidence workflow is a prerequisite for partial settlement and contested refunds.

Admin resolution stores resolver, time and reason. A resolved query cannot receive more replies or a second resolution under the current schema. A member can open a new general query quoting the previous reference to request another review. An existing resolution remains attributable if the admin is later revoked.

For a refund, the server calculates the fee portion proportionally to the collected work/fee amounts, caps both components by remaining refundable balances and returns any remaining fee cents with the final work refund. For R1,000 work plus R150 fee, a R200 work refund returns R30 fee, total R230. The admin cannot independently type an arbitrary fee refund. Refund-only billing corrections and duplicate provider collections require a separate adjustment design because the current one-collection-per-booking model cannot fully represent them.

Pending and confirmed refunds reserve balances. A definitive failed refund releases its reservation; an uncertain response does not. The response means the request was accepted, not that the client received funds. Any post-payout recovery is separately reconciled without changing the historical payout confirmation.

## 9. AI, availability, evidence and pilot extensions

These routes are planned extensions to support R19–R22. Their limits and payloads are proposals to make the next implementation slices concrete.

| Method and endpoint | Permission | Input → response | Guard or notable error | Data |
| --- | --- | --- | --- | --- |
| `GET /me/work-preferences` | Worker, self | — → availability and travel-area preferences | Private to worker and scoped matching service | E |
| `PUT /me/work-preferences` | Worker, self | `time_zone`, `available_windows[]`, `travel_areas[]` → Preferences | Windows have explicit start/end; areas are approximate city/area pairs | E |
| `GET /occurrences/{occurrence_id}/schedule-fit` | Worker, self | — → `overlaps_booking`, `within_availability`, `within_travel_area`, own conflicting booking IDs | Preferences missing → unknown, never fabricate availability | E |
| `POST /me/credentials` | Worker, self | `category_ids[]`, `title`, `issuer`, optional `expires_on` → Credential | Initially self-declared, worker cannot mark independently checked | E |
| `GET /me/credentials` | Worker, self | Pagination → own credentials/check status | Include expiry separately from verification | E |
| `PATCH /me/credentials/{credential_id}` | Worker, owner | Declared fields above → Credential | Material edits invalidate prior independent check | E |
| `POST /admin/credentials/{credential_id}/checks` | Admin assigned to verification | `outcome`, `issuer_evidence_ref`, `reason` → Check record | Verification process/permissions must be decided first | E |
| `POST /ai/job-matches` | Worker, self | Optional city/category/date filters, `limit` ≤ 20 → eligible occurrences and grounded reasons; `200` | Read-only, eligibility filtered before model | E |
| `POST /ai/application-draft` | Worker, self | `occurrence_id`, optional owned `evidence_ids[]` → editable `statement`, `facts_used[]`, `missing_information[]`; `200` | Does not submit an application | E |
| `POST /ai/applicant-comparisons` | Posting owner | `occurrence_id`, `application_ids[]` (1–20) → evidence comparisons; `200` | All IDs must belong to owner's date | E |
| `GET /bookings/{booking_id}/messages` | Participant | Pagination → own booking conversation | No other hired worker can read it | E |
| `POST /bookings/{booking_id}/messages` | Participant | `body` → Message | Confirmed active booking only; closed conversations read-only | E |
| `POST /occurrences/{occurrence_id}/replacement-invitations` | Posting owner | `application_ids[]`, `cancelled_booking_id` → Invitation list | Interested submitted shortlist on this date, a vacant place | E |
| `GET /me/invitations` | Invited worker or inviting client | Required `as_role`, optional status, pagination → Invitations | Explicit role and ownership scope | E |
| `POST /invitations/{invitation_id}/response` | Invited worker | `response: accepted/declined` → Invitation; `200` | Open, unexpired, terms current, no booking yet | E |
| `POST /invitations/{invitation_id}/confirmation` | Inviting client | `accepted_policy_version` → Booking | Accepted invite, ordinary hire transaction and cap checks | E |
| `GET /me/notifications` | Member, self | Optional `read`, pagination → safe notification list | Sensitive details fetched through authorised resources | E |
| `PUT /me/notifications/{notification_id}/read` | Recipient | `{}` → Notification | Idempotent read marker | E |
| `POST /me/push-subscriptions` | Member, self | `platform: ios/android/web`, `token`, `installation_id` → subscription ID | Device ownership, encrypted token storage | E |
| `DELETE /me/push-subscriptions/{subscription_id}` | Owner | — → `204` | Revoke own installation only | E |
| `POST /occurrences/{occurrence_id}/rehire-invitations` | Posting owner | `worker_ids[]`, `source_booking_ids[]` → Invitation list | Prior completed work with this client, independent new date | L |

Travel cost stays on the worker's device. No endpoint accepts an estimated fare, and it is excluded from logs, AI inputs, analytics and client projections. A schedule overlap is initially a warning for the worker, not an automatic employment decision. A future hard overlap restriction needs an explicit product decision and transactional enforcement.

An application's evidence order is durable. Preserve the submitted version or a safe reference with provenance so later edits cannot falsely appear to have been submitted earlier. Credentials distinguish self-declaration, independent check and expiry on the shift date. A model cannot verify a credential. Empty evidence must not prevent a qualified first-time worker from applying.

AI returns suggestions with source fact references and unknowns. It receives no photos as ranking inputs, protected attributes, exact addresses, payment/dispute histories or command credentials. Treat profile text as untrusted input. The user submits the normal application/hire command after review. A model timeout returns `503 AI_UNAVAILABLE`; manual discovery, applying and the complete unranked applicant list remain available. Generated outputs are ephemeral, with only user-approved application text stored. Model/vendor/retention decisions remain open.

Each message belongs to exactly one booking. An accepted invitation does not unlock an address or conversation. Invitation acceptance reserves no capacity. Client confirmation uses the same occurrence lock and booking constraints as an ordinary hire. For a cancelled slot, confirm at most one replacement for that slot and mark its remaining invitations `filled`. If the date fills, close all remaining invitations and notify invitees after commit. Expiry, withdrawal, closure and lost eligibility are rechecked at confirmation. Invitation statuses are proposed as `pending`, `accepted`, `declined`, `confirmed`, `expired`, `filled`, `cancelled`.

Reminder delivery runs as an internal scheduled operation, deduplicated by booking, stage and scheduled reminder time. Skip active blocking disputes and completed stages. Show `waiting_since` and `stage` in the admin delay queue. Worker escalation uses `POST /queries` with `kind: nonpayment`, linked to the booking, and reuses an existing open escalation where applicable. No client endpoint can claim that a reminder was delivered or advance a money status.

## 10. Privacy requests and provider webhook

| Method and endpoint | Permission | Input → response | Guard or notable error | Data |
| --- | --- | --- | --- | --- |
| `POST /me/deletion-requests` | Session, self, recent reauthentication | Optional `reason` → own deletion request; `202` | Record request, define retention and outstanding-booking handling before execution | E |
| `GET /me/deletion-requests/{request_id}` | Requester | — → request status and safe explanation | No promise of immediate erasure | E |
| `POST /me/blocks` | Member | `target_account_id` → Block | Cannot block self; suppress new contact/invitations after commit | E |
| `GET /me/blocks` | Member, self | Pagination → own blocks | Do not disclose who blocked the caller | E |
| `DELETE /me/blocks/{block_id}` | Owner | — → `204` | Does not restore cancelled work | E |
| `POST /webhooks/payments/{provider}` | Configured provider signature, no member JWT | Provider-native raw body → acknowledgement | Environment, signature, event identity and binding checks | E |

Blocking is a roadmap safety requirement. It must not cancel an existing booking, erase an obligation or hide required completion/payment/support controls. Restrict new messages and route necessary communication through support. Define discovery/hiring effects and record retention before enabling the feature. Deletion must have an in-app and web request entry point; a linked process must remain accessible if the account can no longer sign in. Actual erasure/anonymisation, legal retention and response times need the approved policy and schema design.

The webhook accepts only configured provider names for the deployment. Verify signatures using the **raw bytes** and the provider's replay/timestamp rules before parsing into trusted business data. The signature header and acknowledgement status/body are provider-specific and cannot be finalised until selection. Configure only this machine route to bypass member JWT authentication; it still requires verified provider authentication.

Deduplicate by `(provider, environment, event_ref)`. Durably retain enough authenticated event data or a retrievable provider reference to recover after a crash before acknowledging with the provider-required 2xx response. The current `provider_events` table records event identity and timing only. Add a durable inbox payload/reference and processing status before relying on asynchronous processing. A duplicate valid event receives the same successful acknowledgement. A persistence failure returns a retryable 5xx; an invalid signature is rejected without any money mutation.

Processing loads authoritative provider state and validates attempt reference, booking, amount, currency, beneficiary and environment. Unmatched events remain pending for reconciliation. Confirm collection, payout and refund separately. Older events cannot regress confirmed outcomes. A mismatched amount raises an operational issue and suppresses receipt/payout success. Internal reconciliation uses service identity and narrow database permissions; it is not a member-accessible `/admin/mark-paid` route.

## 11. Errors and response examples

Error bodies use [RFC 9457 Problem Details](https://www.rfc-editor.org/rfc/rfc9457.html), with Jeeker extensions `code`, `request_id` and optional field `errors`. A machine-readable code is stable within v1. Human text can be localised. Do not expose SQL statements, stack traces, tokens or private record existence.

```json
{
  "type": "about:blank",
  "title": "Conflict",
  "status": 409,
  "detail": "The last available place has already been filled.",
  "code": "OCCURRENCE_FULL",
  "request_id": "req_8c9f25"
}
```

| HTTP | Example stable codes | Client behaviour |
| --- | --- | --- |
| `400` | `INVALID_JSON`, `IDEMPOTENCY_KEY_REQUIRED` | Correct request syntax/header |
| `401` | `UNAUTHENTICATED`, `TOKEN_EXPIRED` | Refresh session once, then require sign-in if still invalid |
| `403` | `ROLE_REQUIRED`, `ADMIN_REQUIRED` | Show capability restriction, never retry as another actor |
| `404` | `RESOURCE_NOT_FOUND`, `ACCOUNT_NOT_INITIALISED` | Resource unavailable or account setup needed |
| `409` | `OCCURRENCE_FULL`, `INTAKE_CLOSED`, `DATE_STARTED`, `APPLICATION_NOT_SUBMITTED`, `INVALID_TRANSITION`, `REVIEW_CHANGED`, `PAYOUT_NOT_READY`, `BOOKING_NOT_COMPLETE`, `RECEIPT_NOT_READY`, `ISSUE_BLOCKS_ACTION`, `QUERY_RESOLVED`, `TERMS_CHANGED`, `SETTLEMENT_LOCKED`, `REFUND_EXCEEDS_BALANCE`, `IDEMPOTENCY_CONFLICT`, `REQUEST_IN_PROGRESS` | Refresh state and explain next eligible action |
| `413` | `PAYLOAD_TOO_LARGE` | Reduce request/upload size |
| `415` | `UNSUPPORTED_MEDIA_TYPE` | Use an allowed content type |
| `422` | `VALIDATION_FAILED`, `PROFILE_INCOMPLETE`, `INVALID_SCHEDULE`, `INVALID_TARGET`, `INVALID_CURSOR`, `SELF_APPLICATION` | Highlight field errors; do not retry unchanged |
| `429` | `RATE_LIMITED` | Respect `Retry-After`, retain edits and key |
| `500` | `INTERNAL_ERROR` | Show reference, preserve key, check state before retry |
| `503` | `AI_UNAVAILABLE`, `PROVIDER_UNAVAILABLE`, `SERVICE_UNAVAILABLE` | Bounded retry with jitter; retain unresolved payment attempts |

A `422` response may add `errors: [{ "field": "schedule.ends_at", "code": "MUST_FOLLOW_START", "message": "End must follow start." }]`. Use the standard HTTP status title with `type: about:blank`. A payment provider timeout after dispatch normally yields the pending `202` result rather than an invitation to create a new charge.

### Publish a one-time job

First call `POST /v1/postings/preview` with the posting fields below, excluding `terms_fingerprint` and `accepted_policy_version`. Review the returned dates and totals, then publish with the exact reviewed input and returned values. IDs and tokens in examples are illustrative.

```http
POST /v1/postings
Authorization: Bearer <access-token>
Content-Type: application/json
Idempotency-Key: 95a7663c-2f87-4b96-805f-2e59b8948734
```

```json
{
  "category_id": "3",
  "title": "DJ for a Saturday birthday party",
  "description": "Play a four-hour set. Please describe your equipment.",
  "country_code": "ZA",
  "city": "Johannesburg",
  "area": "Rosebank",
  "time_zone": "Africa/Johannesburg",
  "skill_tags": ["DJ", "sound setup"],
  "worker_pay_minor": 100000,
  "currency": "ZAR",
  "max_workers": 2,
  "meeting_details": {
    "address": "Example private venue address",
    "instructions": "Use the side entrance."
  },
  "schedule": {
    "cadence": "once",
    "starts_at": "2026-12-12T17:00:00+02:00",
    "ends_at": "2026-12-12T21:00:00+02:00"
  },
  "terms_fingerprint": "<value-returned-by-preview>",
  "accepted_policy_version": "<version-returned-by-preview>"
}
```

The response includes the new posting and its occurrence IDs. Its computed fields are `client_fee_bps: 1500`, `client_fee_minor: 15000`, `client_total_minor: 115000`, and `maximum_date_total_minor: 230000`. Each of the two hires is paid and completed independently. The private meeting details are not echoed in the discovery projection.

### Apply, review and hire

Worker input to `POST /v1/occurrences/{occurrence_id}/applications`:

```json
{
  "statement": "I can bring a controller and speakers. My profile includes event samples.",
  "evidence_ids": ["e26367d0-0bb9-4892-abd6-52db1b7b0f34"],
  "accepted_policy_version": "<policy-version-from-occurrence>"
}
```

`evidence_ids` requires the planned R20 records. Before that slice is enabled, clients omit it and the API rejects it rather than pretending to save evidence. Swipe and compact list both call `PUT /v1/applications/{application_id}/review-decision` with:

```json
{ "decision": "shortlisted", "expected_decision": "unreviewed" }
```

After explicit confirmation, the client calls `POST /v1/applications/{application_id}/hire` with the accepted policy version. The `201` response contains the Booking and its immutable R1,000/R150/R1,150 snapshot. No payment is collected at hiring. If another request used the last place first, return the `409` example above without inserting another booking.

### Payment progress

Illustrative `GET /v1/bookings/{booking_id}/payment` after verified collection and before payout:

```json
{
  "data": {
    "booking_id": "11506b4a-9406-40ee-981d-b278428c60e4",
    "collection_state": "collected",
    "blocked_by_issue": false,
    "earned_minor": 100000,
    "fee_minor": 15000,
    "total_minor": 115000,
    "currency": "ZAR",
    "collected_at": "2026-12-12T19:20:00Z",
    "payout_state": "pending",
    "paid_out_at": null,
    "refundable_work_minor": 100000,
    "refundable_fee_minor": 15000
  }
}
```

### General support query

Member input to `POST /v1/queries`:

```json
{ "kind": "general", "reason": "How can I add cleaning and DJ work to the same profile?" }
```

Return `201` with the query reference. A different client or worker receives `404` on that reference. An admin can reply with `{ "body": "You can add both categories to your worker profile." }`, then resolve with `{ "resolution": "Explained how to update profile categories." }`. Resolution stores the real session actor and does not grant access to the reporter's payout account.

## 12. Operational requirements

Apply configurable per-account and per-IP quotas with separate buckets for reads, writes, media, messages and AI. Return `429` and `Retry-After` without discarding submitted edits. Set exact thresholds from load and abuse tests before public launch. Bound AI batch sizes, text lengths, upload size, total request bytes, query execution and provider call timeouts. Rate limiting must not convert a pending money operation into a failed one.

Use server-side allowlisted database projections and narrow commands. The migration owner and Supabase secret/service credentials never ship in the app. Scope support SQL calls to the **verified** caller so `auth.uid()` represents the real identity, and do not execute them as an unrestricted service user without an explicit identity boundary. Current SQL views returning zero rows for a non-admin do not replace the HTTP admin role check.

Allowlist web origins and handle OPTIONS at the gateway. CORS is not authorisation. Bearer-token clients still need secure token storage; if cookie sessions are introduced, specify CSRF protection before enabling them. Restrict sensitive redirects and deep links to configured destinations. Admin money/moderation actions and sensitive data reads need attributable audit records and an agreed reauthentication policy.

Log route, request ID, redacted actor/resource identifiers, timing and outcome. Exclude token values, raw application/profile text, messages, exact addresses, upload/download URLs, provider secrets and travel estimates. Metrics should count success/failure and lifecycle duration without copying personal payloads. Publish notifications only from committed durable events and include minimal lock-screen text.

Maintain v1 compatibility across deployed mobile versions. Add optional response fields without renaming existing ones. Clients tolerate unknown optional fields and display unknown future statuses safely without enabling unsafe actions. Breaking semantics require a new API version or an explicitly coordinated migration. A release record must state which E/L features are enabled; disabled routes return `404` and are absent from navigation. Preserve existing booking and payment processing during pauses on new hires.

## 13. Database mapping and work still required

| API area | Existing implementation to reuse | Missing before that contract can ship |
| --- | --- | --- |
| Account/profile | `accounts`, `clients`, `workers`, category links, `portfolio_items` | Identity-bound account/role commands, field projections, profile validation, media intent/scanning and retention |
| Publish/discover | `postings`, `meeting_details`, `occurrences`, immutable-posting trigger | Preview/acceptance evidence, time-zone expansion, feed query/index validation and private-address commands |
| Apply/review/hire | `applications`, `bookings`, reserve/cap triggers, `booking_transitions` | Ownership commands, atomic transition/audit writes, conditional review update, client/worker policy acceptance |
| Idempotency | `command_receipts(actor_id, operation, request_key, fingerprint, resource_id)` | Target binding, pending state, bigint/non-resource results, timestamps/retention and safe replay metadata |
| Support | `jeeker_support.queries/replies`, `open_query`, `reply`, `resolve` | HTTP auth forwarding, targeted report command, DTO shaping, idempotent wrappers; reply function must return inserted ID safely |
| Admin reads | `members`, `jobs`, `applicants`, `booking_payments`, `refunds` views | Route filters/pagination, explicit projections, lookup coverage and read auditing |
| Work issues | `issue_reports`, transitions, booking state guard | Blocking-issue association/prior-state recovery, separately scoped response evidence, decision command, settlement approval records |
| Collection/refunds | `payout_accounts`, `payments`, `payment_attempts`, `refunds`, reserve triggers | Provider selection/adapters, onboarding/checkout sessions, inbox/outbox/reconciliation, receipt details and secure polling |
| Financial exceptions | Core amount and state constraints | Chargeback/duplicate-charge adjustments, zero-earned outcomes after completion, uncertain-attempt settlement changes, post-payout recovery/funding design |
| R19–R20 | Profile, portfolio, booking and application records | Private availability/travel preferences, evidence/category associations, versioned chosen evidence, credential/check records |
| R21–R23 | Date capacity and booking participants | Booking messages, invitation slots/response/expiry, durable delivery and later rehire links |
| R22 | Transition and current payment timestamps | Full safe payment-event timeline, stage wait derivation, deduplicated reminders, notification/device records |
| Privacy/moderation | Portfolio moderation flag, report ownership | Moderation audit, blocking semantics, deletion requests, access/retention and redaction rules |

Financial exceptions listed above are unresolved design work, not automatic authority for admins to edit balances. Before enabling real money, specify their records, actor permissions, provider behaviour and recovery tests. Zero earned work is not represented by the current positive `payments.earned_minor` constraint; do not create a fake R0.01 payment or retroactively erase a completed booking to work around it.

Build the first slice in the [development roadmap](archive/development-roadmap.md) order: session/account and support, publication/discovery, apply/review/hire, completion and simulated money, then pilot extensions and verified provider integration. Produce an OpenAPI document and shared request/response validators alongside each implemented slice. This Markdown reference is the current human-readable contract; it is not yet an OpenAPI specification or generated SDK.

## 14. API acceptance checks

These are implementation acceptance cases, not claims of executed HTTP tests. Existing [database verification](../database/verify.sh) tests a different layer.

| Area | Required evidence |
| --- | --- |
| Identity and roles | Missing/expired/forged token fails; caller-supplied actor is rejected; enabling worker does not grant admin; revocation removes admin access with the same token. |
| Object/field access | Another member cannot enumerate applications, private addresses, support threads or booking messages. One of three hired workers sees only their booking conversation. Worker application never exposes shortlist/pass. |
| Publication | Preview and publish resolve the same weekly dates and totals; changed/expired terms are rejected; invalid country/currency/end time fail; posting, address and dates commit together. |
| Retries | Lost response after publish/apply/hire/reply/refund yields one operation on replay. Changed payload under the same key returns conflict. Another caller cannot reuse a key to read its result. |
| Capacity | Two concurrent hires for the last place create one booking. Cancel/withdraw/hire races preserve cap and application state. One cancellation releases one place, without cancelling other dates/workers. |
| Review | Swipe/list share decisions. Stale undo returns conflict. Shortlisting never books or charges. Existing cancelled booking is not silently recreated on hire retry. |
| Completion | Early worker request fails. Wrong worker/client cannot transition. Issue review and state change commit together. Completed issues do not attempt the forbidden state regression. |
| Money | R1,000 yields R150 fee and R1,150 total. Success redirect alone changes nothing. Duplicate/out-of-order webhook and timeout cannot double-collect, double-payout or regress success. |
| Refunds | Concurrent pending refunds cannot exceed either remaining component. Only definitive failure releases reservation. Final work refund returns remaining rounded fee cents. |
| Support/admin | Owner sees own thread, admin sees queue, resolved thread cannot receive replies, resolution moves no money by itself, and staff actions preserve attribution. |
| AI/evidence | Model cannot invent qualifications or submit/hire. Photo/private data excluded, first-time applicant supported, unavailable AI preserves manual path, evidence changes do not falsify original submission. |
| Pilot features | Accepted invitation reveals no address or booking until confirmation. Competing replacement confirmations fill at most one cancelled slot. Reminders deduplicate and stop after the stage advances. |
| Privacy/recovery | Hidden media yields no new access URL, logs omit sensitive data, blocks preserve existing obligations, deletion requests remain traceable, process crash after provider dispatch reconciles safely. |

The implementation is ready for an endpoint only when its request/response validation, role and ownership checks, transactional rules, failure recovery and relevant acceptance cases pass together. Record local SQL, HTTP integration, browser/device and live provider evidence separately.

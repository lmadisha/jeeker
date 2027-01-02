# Jeeker: API contract

Only the API connects to PostgreSQL. Web and mobile use API endpoints for database access and use provider adapters for external services. See [decisions.md](decisions.md) for the architecture.

## Service health

`GET /health` is an unauthenticated liveness probe outside `/v1`. It returns
HTTP 200 with `Content-Type: application/json` and the body `{"status":"ok"}`.
It checks that the HTTP server can answer requests without contacting the
database or external services.

## Conventions

Product API requests carry the session token returned by sign-in, and requests that create something or move money carry a retry key.

| Topic          | Rule                                                                                                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base path      | `/v1`, JSON over HTTPS except the raw image upload                                                                                                                                                       |
| Who is calling | `Authorization: Bearer <session token>`. The API reads the user id from the token and never from the request body                                                                                        |
| Safe retries   | `Idempotency-Key: <uuid>` on every `POST` except the [payment webhook](#payment-webhook). The same key returns the first response again, so a retry on a weak connection cannot apply, hire or pay twice |
| Money          | Whole cents plus a currency code, as in the database                                                                                                                                                     |
| Time           | ISO 8601 in UTC                                                                                                                                                                                          |
| Paging         | `?cursor=` and `?limit=`, 20 by default and 100 at most                                                                                                                                                  |
| Errors         | An HTTP status plus one JSON shape, shown below                                                                                                                                                          |

```json
{
  "error": {
    "code": "applications_closed",
    "message": "This job is no longer taking applications.",
    "details": { "job_id": "b6f1..." }
  }
}
```

The app decides what to do from `code` and shows the matching text from `packages/i18n`, keyed by `code`. `message` is an English fallback for developers and logs; the API does not import the language files (`docs/repo-map.md`).

### Changes per account

An account can send 120 requests a minute that change something (`ACCOUNT_WRITES_PER_MINUTE`, #382). Every authenticated `POST`, `PUT`, `PATCH` and `DELETE` counts, also one that is then refused or that repeats an earlier key. The window is a fixed minute that starts with the first counted request. The count is in PostgreSQL, so all API processes share it and it lasts through a restart. Without the counter's settings each process counts for itself (`docs/environments.md`). A request that gets `403 account_suspended` is not counted. Over the limit the answer is `429 rate_limited` with `details.reason` `too_many_requests`, `Retry-After` and `details.retry_after_seconds`, and nothing else happens: send the same request with the same key after the wait.

This limit does not cover `GET` requests, `GET /health`, the [payment webhook](#payment-webhook), `/v1/tasks/*` or `/v1/auth/*`, which has [its own limits](#sign-in).

Shared in-process response replays expire 24 hours after completion and can
be evicted sooner when a store reaches 10,000 entries. Answers of the sign-in,
phone and email code endpoints expire after 10 minutes, the life of a code (#288).
The oldest completed entries are evicted first. In-flight requests keep their
replay entries until they finish. After eviction, a retry runs through the
endpoint's normal checks, including any durable idempotency or state checks.

### Photos and clips

Before the API stores an upload, it removes the place, the device, the recording time and everything else that is not needed to show the file (#419). A photo keeps its orientation and colour profile, a clip its picture and sound, and nothing is encoded again. A file that the API cannot read to the end gets `415 unsupported_media_type`, even when its first bytes match the `Content-Type`. The size limits count the file as it was sent.

## Sign-in

Visitors sign in with a phone number or email address (FR-01, S-02, S-03).
The routes check `auth.sign_in` for the public visitor. Jeeker issues the code and sends it to the chosen channel.

| Endpoint | Request | Success |
| --- | --- | --- |
| `POST /v1/auth/pin` | Exactly one of `{ "phone": "+27821234567", "channel": "sms" }` or `{ "email": "fixture@example.net" }` | `202` with an empty body. The response is identical for new and existing email addresses |
| `POST /v1/auth/session` | A phone or email identifier plus `"pin": "123456"` | `200 { "token": "..." }`. Sign-in by email matches a verified address or creates a verified, phone-less account. New accounts start with no type |

- **Validation.** The phone must be E.164 (`+`, then 8 to 15 digits), email must be one bare ASCII mailbox and the PIN must be a six-digit string. Invalid identifiers and PIN formats return `422 validation_failed`.
- **Phone delivery channel.** For a phone PIN request, `channel` accepts `"sms"` (default) or `"whatsapp"`. Any other value returns `400 validation_failed` with `details.field: "channel"`. The email form ignores `channel`. Both phone channels share the resend wait and wrong-code cap.
- **Retries.** Both accept `Idempotency-Key`. On the same API instance, the same key and body replays the first successful response with `Idempotency-Replayed: true`. The same key with a different body is `409 idempotency_conflict`.
- **Resend wait.** Another PIN request for the same identifier inside `PIN_RESEND_WAIT_SECONDS` returns `429 rate_limited`, with `details.retry_after_seconds` and a `Retry-After` header. The wait starts before delivery and applies even if delivery fails, including when linking a phone or saving an account email.
- **Code limits** (#323, 2026-12-22). One internet connection (an IPv4 address or IPv6 /64) can request `CODES_PER_VISITOR` (10) codes per fixed hour across SMS, WhatsApp and email, including adding a phone and saving an account email. All visitors together can request `SMS_CODES_TOTAL` (200) SMS codes per fixed hour; WhatsApp and email continue when that is reached. A refusal is `429 rate_limited` with `details.reason` `too_many_codes` or `sms_paused`, and `Retry-After` / `details.retry_after_seconds` give the seconds left in the hour. No code is sent, no resend wait starts and neither count increases. A request counts even if delivery then fails. Resend-wait refusals and replays do not count. PIN checks are not limited by these.
- **Wrong PIN.** A wrong PIN returns `401 invalid_pin`. After `MAX_PIN_ATTEMPTS` wrong attempts, verification returns `429 rate_limited` with `details.reason` set to `new_pin_required`. `details.retry_after_seconds` and `Retry-After` then give the time until a new PIN can be requested: the end of the 10-minute window of the clock, or the resend wait if that ends later. A request for a new PIN before that gets the same answer and sends nothing (#353). The wait and attempt cap are shared by API instances through `sign_in_attempts`. Attempt keys are HMACs. Error responses and logs omit identifiers, codes and session tokens.
- **Code lifetime.** Verification requires a requested code. A code is valid for 10 minutes from sending. A new code replaces the old one. Each code can be accepted once. A retry with the same `Idempotency-Key` and code succeeds on any API instance until the code would have expired, so a lost reply can be recovered. A second verification of a consumed challenge with a different retry key returns `429 rate_limited`. Resends keep the wrong-code count for the send’s 10-minute window.
- **Unavailable delivery.** An unconfigured delivery channel returns `503 sign_in_unavailable` and leaves the resend wait unchanged. A delivery failure also returns `503 sign_in_unavailable` and keeps the wait.
- Use `Authorization: Bearer <token>` and call `GET /v1/me` to read the signed-in account.

### Sign in with Google

A person signs in with Google on the website or on a phone (FR-28, #163, #165)
and keeps one account. No app calls the phone's endpoints yet. For the website
the API talks to Google (authorization code with PKCE and nonce) and asks only
for `openid`. On a phone Google's own dialog gives the app an ID token, which the
API checks. Either way the API stores only Google's number for the account, and
the browser or app gets an encrypted ticket. A known Google account turns it into
a session. For an unknown one, the person signs in with a code as
[above](#sign-in) and then adds Google. It stays one account as long as they use
the phone number or the verified email address of the account.
`POST /v1/auth/session` does not change.

| Endpoint | Request | Answer |
| --- | --- | --- |
| `GET /v1/auth/social` | none | `{ "providers": ["google"] }` or `{ "providers": [] }` |
| `POST /v1/auth/social/google/start` | `{ "challenge" }`, `Idempotency-Key` | `200 { "url" }`, Google's page |
| `GET /v1/auth/social/google/callback` | From Google | `303` to `<WEB_ORIGIN>/oauth-return#ticket=…`, `#error=cancelled` or `#error=failed` |
| `GET /v1/auth/social/google/nonce` | none | `200 { "client_id", "nonce", "state", "verifier" }`, new on every call |
| `POST /v1/auth/social/google/token` | `{ "id_token", "state" }`, `Idempotency-Key` | `200 { "ticket" }` |
| `POST /v1/auth/social/session` | `{ "ticket", "verifier" }`, `Idempotency-Key` | `200 { "token" }` or `200 { "code_required": true }` |
| `POST /v1/me/social` | Signed in, `{ "ticket", "verifier" }`, `Idempotency-Key` | `204` |
| `DELETE /v1/me/social/google` | Signed in, `Idempotency-Key` | `204`, also when Google is not on the account or is switched off |

- `challenge` is the base64url SHA-256 of a `verifier` (43 to 128 characters of
  that alphabet) that only this browser keeps. The ticket counts only with it.
- A sign-in may stay on Google's page for 10 minutes. The ticket lives 15 minutes.
- A ticket opens one session. The same request with the same key gets one again,
  also from another instance, while the same account still has this Google
  account. `code_required` does not use the ticket up. Once Google is added, it
  opens no session.
- `POST /v1/me/social` adds Google to the account of the session, only within 15
  minutes after a sign-in with a code, and never to a suspended or staff account
  or to one that has another Google account.
- The ticket says when Google answered. Adding needs a session that is newer than
  that answer, so a code is entered after Google and an open session alone adds
  nothing. The code may have been sent before: any code that still works proves
  the same. A repeat with the same code and key returns the same session, or from
  another instance a new one, which counts as a new sign-in. Signing in needs an
  answer that is newer than the moment when Google was added, so a ticket from
  before a removal stays dead.
- `DELETE /v1/me/social/google` removes Google from the account of the session.
  It needs no code. Other sessions that Google opened end; the one that asks and
  those from a code stay, and count as old, so adding Google again takes a new
  code. No stored answer is replayed: a repeat removes again, also a Google
  account that was added in between.
- Adding and removing send one email to the confirmed address of the account
  (`google_added`, `google_removed`), also at a first sign-in with Google.
- Start, callback, nonce, token and session share one limit: 60 requests a
  minute for each connection. Over it the callback goes back with `failed`.
- All answers are `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.

On a phone:

- The app asks for `nonce`, gives `client_id` (the website's client, as Google
  asks) and `nonce` to Google's dialog, and sends the ID token back with `state`.
  It keeps the `verifier` in memory only: the ticket counts only with it.
- The `state` lives 10 minutes. The website's callback does not take it, and
  `token` does not take the website's.
- Google's answer also holds the email address, name and picture. The API reads
  only the number.
- The ID token must be for our client alone. `azp` is not compared, because
  Google puts the Android client there.
- Google's clock may be off, so its time only shows that the answer is fresh. The
  rules above count our own times. Signing in counts the start of the attempt,
  when the app asked for the `nonce`: Google cannot have answered before. Adding
  counts the moment when the API took the answer: Google cannot have answered
  later.
- The ticket ends 15 minutes after the start of the attempt. The same answer with
  the same key gets the same ticket again. With another key, or from another
  instance, it gets a new one that counts as the same and ends with it. So one
  answer of Google opens one session.

| Status | Code | When |
| --- | --- | --- |
| 401 | `unauthenticated` | `token`: the ID token or the `state` is missing, wrong or expired. `session`: the ticket is expired, forged, used or from another browser. `me/social`: not signed in |
| 403 | `permission_denied`, `account_suspended` | `me/social`, also the `DELETE`: an admin-only or suspended account |
| 409 | `invalid_state` | `me/social`: not possible for this account or this Google account |
| 409 | `idempotency_conflict` | The key was used with a different request |
| 422 | `validation_failed` | `details.field` is `challenge`, `idempotency_key` or `ticket` (expired, forged or from another browser) |
| 429 | `rate_limited` | Too many requests |
| 503 | `sign_in_unavailable` | Google sign-in is not set up ([environments](environments.md#google-sign-in)). The callback answers it too |

## Jobs and applying

These endpoints cover job discovery, posting and applications.

| Endpoint                               | Who                | What it does                                                                                                                                                                          | Requirement  |
| -------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `GET /v1/categories`                   | Any signed-in user | Lists the active categories (`id`, `name`, `needs_review`, `requirements`) for step 1 of C-02, W-10 and W-11. `requirements` holds the names of the certificates the category asks for, by name, or `[]`                                                                                                         | FR-05        |
| `POST /v1/jobs`                        | Client             | Posts a job with category, description, time, place, price, workers needed and an optional applicant cap. A risky post comes back as `in_review`. See [posting a job](#posting-a-job) | FR-05, FR-09 |
| `GET /v1/jobs`                         | Client             | Lists the client's own jobs, newest first                                                                                                                                             | FR-05        |
| `GET /v1/jobs/open`                    | Worker             | Lists and filters open jobs by urgency and distance. See [browsing open jobs](#browsing-open-jobs)                                                                                    | FR-06        |
| `GET /v1/jobs/open/{id}`               | Worker             | Returns [public job details](#viewing-an-open-job)                                                                                                                                    | FR-06        |
| `GET /v1/jobs/{id}`                    | Client             | Gets the client's job, including its applicant count                                                                                                                                  | FR-05        |
| `PATCH /v1/jobs/{id}`                  | Client             | Edits an open job or a job in review without a live booking                                                                                                                           | FR-05        |
| `POST /v1/jobs/{id}/cancel`            | Client             | Cancels an open job without a live booking                                                                                                                                            | FR-05, FR-17 |
| `POST /v1/jobs/{id}/applications`      | Worker             | [Applies](#applying-for-a-job) with the worker's offering for that category and an optional note                                                                                      | FR-08        |
| `POST /v1/jobs/{id}/draft-note`        | Worker             | [Drafts a note](#drafting-an-application-note) for the worker to edit. Reads only                                                                                                      | FR-25        |
| `GET /v1/applications/mine` | Worker | [Lists](#my-applications) the worker’s own application history | FR-08 |
| `POST /v1/applications/{id}/withdraw` | Worker | [Withdraws](#my-applications) the worker’s pending application | FR-08 |
| `GET /v1/workers/{id}/profile`         | Any signed-in user | Returns a worker's [public profile](#viewing-a-worker-profile) for S-10 and W-09                                                                                                      | FR-03        |
| `GET /v1/jobs/{id}/applicants`         | Client             | [Lists applicants](#listing-applicants) in the compact layout. Ordered by fit ([ranking](#listing-applicants)), each with a one-line `reason` (FR-26)                                                                     | FR-10, FR-26 |
| `POST /v1/applications/{id}/shortlist` | Client             | Sets or clears the shortlist flag on a pending application                                                                                                          | FR-10        |
| `POST /v1/applications/{id}/reject`    | Client             | [Rejects an applicant](#rejecting-an-applicant) after the client’s undo window                                                                                                     | FR-10, FR-27 |
| `GET /v1/me/offerings`                 | Worker             | Lists the worker's own offerings, active and paused. See [offerings](#offerings)                                                                                                      | FR-03        |
| `PUT /v1/me/offerings/{categoryId}`    | Worker             | Creates or replaces the worker's offering in a category. See [offerings](#offerings)                                                                                                  | FR-03        |
| `POST /v1/me/offerings/{categoryId}/media` | Worker | Uploads a photo or short clip to the worker's offering. See [offering media](#offering-media) | FR-03 |
| `DELETE /v1/me/offerings/{categoryId}/media/{mediaId}` | Worker | Removes media from the worker's offering. See [offering media](#offering-media) | FR-03 |
| `GET /v1/me/certificates` | Worker | Lists certificate requirements and the worker's latest status. See [certificates](#certificates-fr-04-w-12) | FR-04 |
| `PUT /v1/me/certificates/{requirementId}` | Worker | Uploads a certificate for a requirement in the worker's categories | FR-04 |

A swipe left is a real rejection that the worker is told about, so the app should ask for confirmation or offer an undo.

### Posting a job

`POST /v1/jobs` (C-02, FR-05, FR-09).

```json
POST /v1/jobs
Idempotency-Key: 0b9d6c1e-...

{
  "category_id": "d4fa...",
  "title": "Set out tables",
  "description": "Twenty tables for a school event.",
  "starts_at": "2026-12-20T08:00:00Z",
  "location": { "lat": -33.92, "lng": 18.42 },
  "address": "1 Fictional Road, Cape Town",
  "area": "Gardens",
  "price_cents": 25000,
  "currency": "ZAR",
  "workers_needed": 2,
  "applicant_cap": 20
}

201 Created
{ "id": "7c2e...", "status": "open", "created_at": "...", ...the same fields }
```

- **Order of checks:** sign-in (`401`), `can(user, 'jobs.post')` (`403 permission_denied` unless the user is a client at level 2), then the retry key, then the fields (`422`), then the category.
- **Fields:** `starts_at` is an ISO 8601 instant with a zone, after now. `price_cents` is a whole number from 1 to `MAX_JOB_PRICE_CENTS`. `currency` is `ZAR`. `workers_needed` is a whole number of at least 1. Text is trimmed, and limited by `MAX_JOB_TITLE_LENGTH`, `MAX_JOB_DESCRIPTION_LENGTH` and `MAX_JOB_ADDRESS_LENGTH` (`packages/shared`).
- **Area:** optional suburb or neighbourhood text. The API trims it, stores a blank value as null and returns 422 with `details.field: area` for text longer than 80 characters or a non-string value. Omitting it on create stores null.
- **Applicant limit:** `applicant_cap` is a whole number of at least `workers_needed`, or null for no limit. Leaving it out means null. When that many people have applied, withdrawn applications left out, the job takes no more (#81).
- **Private address:** when the title, description or area repeats the address, the answer is `422 validation_failed` with that field in `details.field` and `details.reason: address_in_text` (#285).
- **`422 validation_failed`** names the first bad field in `details.field`, and never echoes the value. An unknown or inactive category is `details.field: category_id`.
- **Status:** `in_review` when the category has `needs_review`, else `open`. A flagged-word check is not decided (`decisions.md`).
- **Fee:** the response does not carry the fee. The apps show it from `feeCents(price_cents)`, which is 15% in whole cents (`FEE_RATE_BPS`), halves rounded up.
- **Retries:** the same `Idempotency-Key` and body returns the first `201` again with `Idempotency-Replayed: true`. The same key with a different body is `409 idempotency_conflict`. Keys are per user.
- **Privacy:** the response is the client's own job and includes the address. The API never logs the address or description.
- **No job repository** (production until the database is wired) returns `503 jobs_unavailable`.

### Browsing open jobs

`GET /v1/jobs/open?lat=&lng=&q=&cursor=&limit=` serves W-02 and W-03 and requires `jobs.browse`. Sign-in and permission checks run before query validation. This read requires no idempotency key.

- `lat` and `lng` are required finite numbers in −90 to 90 and −180 to 180, respectively. `q` is optional and matches a case-insensitive literal substring in the title or description. The API trims it, allows up to 100 characters and treats a blank query as no search.
- `limit` is a whole number from 1 to 100 and defaults to 20. Invalid inputs return `422 validation_failed` with the field name in `details.field`. The API does not echo the value.
- Optional filters combine with the search and with one another. `category_id` is a UUID. `max_distance_km` is a whole number from 1 to 100 km and is compared with the distance in whole kilometres from the job's public point, so it says no more than the response. `min_price_cents` is a whole number from 0 to 2,147,483,647 cents, inclusive.
- `starts_after` is inclusive and `starts_before` is exclusive. Supply ISO 8601 timestamps with a zone. When both are present, the later bound must follow the earlier one. An invalid range reports `starts_before`. The device chooses local day boundaries.
- Only future open jobs from other clients appear, and none from a suspended client, except a job on which the caller has a booking awaiting payment (#351). Jobs starting within 24 hours come first. Each group is ordered by distance in metres, then by job ID. Omitting the distance filter leaves the radius unrestricted. A job that has reached its applicant limit is left out (#81).
- The response is `{ jobs: [...], next_cursor: string | null }`. Each job includes `id`, `category_id`, `category_name`, `title`, `description`, `starts_at`, `price_cents`, `currency`, `workers_needed`, `urgent`, nullable `area` and `distance_m`, whole kilometres in metres, measured from the job's public point (a grid of 0.01 degrees, about 1 km). Only the API talks to the database. Its projection leaves out the address, coordinates and client ID.
- The apps request `view=card` for list rows. This returns `id`, `title`, `category_name`, `starts_at`, `price_cents`, `currency`, `distance_m`, `urgent` and nullable `area` with the same sort order, page size and cursor. The detail route supplies the description and worker count on selection. Job records have no image or clip attachments.
- Send `next_cursor` unchanged with the same location, search and filters to fetch another page. A null cursor means the end. The cursor is opaque; it carries only the distance in whole kilometres from the public point, never the exact one. A job that crosses the 24-hour threshold between requests may appear twice or be skipped.

### Viewing an open job

`GET /v1/jobs/open/{id}?lat=&lng=` serves W-04. The same sign-in, `jobs.browse` and coordinate checks apply as on the list. A malformed ID or a missing, non-open, already started or caller-owned job returns `404 not_found`. So does a job of a suspended client, with the same exception as on the list.

The response is `{ job: { ...openJob, client_rating, applied, applications_closed, my_offering } }`. The job includes the same public fields as the list, with these detail-only additions:

- `client_rating` is the mean star rating from published reviews of the client in their client role, or null if there are none.
- `applied` indicates that the signed-in worker has an application for the job, including a withdrawn one. The detail includes `application_id` when the worker has applied, so they can open the conversation.
- `applications_closed` is true when the job has reached its applicant limit or has paused applications. The limit and the number of applicants are not sent.
- `my_offering` is the worker's active offering in the job category, or null. It contains `rate_cents` (integer cents, or null when the worker has not set a rate), `currency`, `jobs_completed`, `rating_avg` (number or null) and `media`.

The exact address, coordinates and client ID remain private.

### Applying for a job

`POST /v1/jobs/{id}/applications` serves W-05. The caller must be a signed-in worker with `applications.create` (level 2 or higher) and a verified email. Send a JSON object `{ "note": "I can help." }` or `{}`. A missing, malformed or oversized body returns `422 validation_failed` with field `body`. The optional note must be a string. The API trims whitespace, accepts up to 500 characters and saves omitted or blank notes as null. An `Idempotency-Key` is required. Send the same key and body to replay a successful request.

```json
{
  "application": {
    "id": "6afd8c8c-d96d-42c0-a77b-de1b19f07e79",
    "job_id": "16f13c23-025a-4657-ba32-6212f0a8df46",
    "status": "pending",
    "note": "I can help.",
    "created_at": "2026-12-09T08:15:00.000Z"
  }
}
```

The response is `201 Created`. It omits the worker and offering IDs.

| Status | Code                                    | When                                                                                                                                                 |
| ------ | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401    | `unauthenticated`                       | The session is missing or invalid                                                                                                                    |
| 403    | `permission_denied`                     | The caller cannot apply. Details include `permission: applications.create` and `level_required: 2`                                                   |
| 403 | `email_unverified` | The worker has no verified email |
| 403 | `phone_required` | The worker has no phone on their account |
| 404    | `not_found`                             | The ID is malformed, missing, owned by the caller or hidden by the jobs access policy. The policy normally hides non-open jobs from ordinary workers |
| 405    | `method_not_allowed`                    | The request method is other than POST                                                                                                                |
| 409    | `job_not_open`                          | A visible job has closed or its start time has passed                                                                                                |
| 409    | `applications_closed`                   | The job has reached its applicant limit, or has paused applications                                                                                  |
| 409    | `already_applied`                       | An application already exists for this worker and job, including a withdrawn application                                                             |
| 409    | `offering_missing`                      | The worker has no active offering in the job's category                                                                                              |
| 409    | `requirement_missing`                   | The category has an active requirement the worker has no approved certificate for. `details.requirements` lists the names, and is empty if the requirement was removed or met at that moment. Checked before the application is saved, and again by the database when it is saved |
| 409    | `idempotency_conflict`                  | The same idempotency key was used for another valid request                                                                                          |
| 422    | `validation_failed`                     | `details.field` names the invalid note, unknown field or invalid body                                                                                |
| 500    | `internal_error`                        | The request failed unexpectedly                                                                                                                      |
| 503    | `users_unavailable`, `jobs_unavailable` | The account or job store is unavailable                                                                                                              |

See [Block a user](#block-a-user-fr-20-110) for block enforcement.

### Drafting an application note

`POST /v1/jobs/{id}/draft-note` serves the Draft a note button on W-05 (FR-25). It has no body. The caller needs `applications.create` (level 2 or higher), checked before anything else. It runs the same eligibility checks as applying, up to the offering, and returns `200 { "note": "...", "source": "ai" | "template" }`.

The endpoint writes no application, notification, booking or ledger rows and takes no `Idempotency-Key`. The worker edits the note and sends it with `POST /v1/jobs/{id}/applications`. Nothing is sent on the worker's behalf (rule 12).

Each authenticated worker can request 10 drafts per fixed one-hour window, counted for all API processes. The window starts with the first eligible request. Requests that fail authentication, permission or eligibility checks do not use the allowance. Further eligible requests return `429 rate_limited` with `Retry-After` in whole seconds, rounded up, and skip the AI call.

The AI sees only the job's category and title and the worker's own completed jobs and rating in that category. No name, phone, address, photo, ID data or client details. Its reply is untrusted: it is trimmed and must be non-empty and at most 500 characters within 2 seconds. When the AI is off, fails, is slow or returns anything else, the response is a template note from `packages/i18n` with `source: "template"`.

| Status | Code                                    | When                                                                                         |
| ------ | --------------------------------------- | -------------------------------------------------------------------------------------------- |
| 401    | `unauthenticated`                       | The session is missing or invalid                                                            |
| 403    | `permission_denied`, `id_not_verified`  | The caller cannot apply. Details include `permission: applications.create` and `level_required: 2` |
| 404    | `not_found`                             | The ID is malformed, missing, or the caller's own job                                         |
| 405    | `method_not_allowed`                    | The request method is other than POST                                                        |
| 409    | `job_not_open`, `applications_closed`, `already_applied`, `offering_missing`, `blocked` | Same meaning as when applying |
| 429    | `rate_limited`                          | The worker used the draft allowance. `Retry-After` gives the wait in seconds                 |
| 503    | `users_unavailable`, `jobs_unavailable` | The account or job store is unavailable                                                      |

### My applications

`GET /v1/applications/mine` uses `applications.view` in read mode and
returns `200 { applications: [{ id, status, created_at, note, job: { id, title, starts_at, area } }] }`.
It returns up to 100 of the worker’s applications, newest first, with ID
descending for ties. The job summary remains available after the job closes.
`status` is `pending`, `hired`, `rejected`, `withdrawn` or `closed`. A pending
application becomes `closed` when its job is cancelled, by the client or by staff.
Hired rows include `booking_id` when there is a funded booking for that
application. Job addresses and other workers’ applications are private.

`POST /v1/applications/{id}/withdraw` requires the verified worker to own the
application. Send an empty body or `{}` and an `Idempotency-Key`. A pending
application becomes withdrawn and returns `200 { application }`, with the same
application fields as Apply. The client’s applicant list and count omit it.
The conversation remains readable, and a repeat application to the same job
returns `409 already_applied`.

- Malformed, missing and other workers’ IDs return `404 not_found`.
- Hired applications return `409 already_hired`. Rejected, withdrawn or closed applications return `409 not_pending`. An application with a booking awaiting payment returns `409 booking_pending`, so a late payment never lands on a withdrawn application.
- Missing or invalid keys return `422 validation_failed` with field `idempotency_key`. Other bodies return that error with field `body`.
- A successful retry with the same key in the same API instance replays the saved response. Using a key from a successful withdrawal for a different application returns `409 idempotency_conflict`.

### Managing your jobs

- `GET /v1/jobs` returns `{ jobs: [...] }`, ordered by creation time descending, without pagination. Rows include `id`, `title`, `starts_at`, `price_cents`, `currency`, `status` and nullable `area`.
- `GET /v1/jobs/{id}` returns the job including nullable `area`, nullable `applicant_cap`, `category_name`, `has_booking` (true while the job has a live booking) and an integer `applicant_count` that counts all applications except withdrawn ones.
- All three routes with a job ID return `404 not_found` for malformed IDs, missing jobs and jobs owned by another user. For an owned job, the same `jobs.post` check as posting applies. Failure returns `403 permission_denied`.
- `PATCH` accepts any non-empty subset of `title`, `description`, `starts_at`, `address`, `area`, `location`, `price_cents`, `workers_needed` and `applicant_cap`. The posting validation rules apply to submitted fields. A null `applicant_cap` removes the limit. More `workers_needed` than the limit answers `422` on `applicant_cap`. A limit below the present number of applications only stops new ones. The address check applies to the job as it would be after the change, so changing only the address can name the title. Send an empty area to clear it or omit it to keep the current value. Other fields, including `category_id`, `status`, `currency` and `client_id`, receive `422 validation_failed` with `details.field`. An empty patch uses `details.field = "body"`.
- Edits require `open` or `in_review` status. Cancellation takes no body and changes `open` to `cancelled`. Neither is possible while the job has a live booking, which is one that is not `cancelled` or `refunded` (#352). If these checks fail, the answer is `409 job_not_open`. An edit leaves the applications as they are. A cancellation changes the pending ones to `closed` and clears their shortlist flag.
- Both mutations return the updated job with `200`. Retrying a successful operation with the same `Idempotency-Key` and body replays that response. Reusing a key for a different request returns `409 idempotency_conflict`. A cancellation with a new key after cancellation returns `409 job_not_open`.

### Offerings

A worker holds one offering per category, each with its own rate. FR-03.

- `GET /v1/me/offerings` returns `{ offerings: [...] }`, the caller's own offerings, active and paused, ordered by category name. Each row has `id`, `category_id`, `category_name`, `rate_cents` (integer or null), `currency`, `base_location` (`{ lat, lng }`), `max_distance_km`, `availability` (`{ days }`), `is_active`, `jobs_completed` and `rating_avg` (number or null).
- `PUT /v1/me/offerings/{categoryId}` creates or replaces the offering and returns `201 { offering }` on create and `200 { offering }` on update, in the same row shape without `media`. It requires an `Idempotency-Key`. A retry with the same key and body replays the first response. Statistics (`jobs_completed`, `rating_avg`, cancellations) are never written by this endpoint.
- Body, with unknown fields rejected:

| Field             | Rule                                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `rate_cents`      | Integer from 1 to `OFFERING_MAX_RATE_CENTS` (100000000), or `null` for no rate yet                                           |
| `currency`        | Must equal `JOB_CURRENCY` (`ZAR`)                                                                                            |
| `base_location`   | `{ lat, lng }`, latitude within 90 and longitude within 180                                                                  |
| `max_distance_km` | Integer from 1 to `OFFERING_MAX_DISTANCE_KM` (100)                                                                           |
| `availability`    | `{ "days": [...] }`, at least one of `mon tue wed thu fri sat sun`. Duplicates are dropped and days are stored in week order |
| `is_active`       | Optional boolean. Defaults to true on create and is unchanged on update when omitted                                         |

| Status | Code                    | When                                                                                    |
| ------ | ----------------------- | --------------------------------------------------------------------------------------- |
| 401    | `unauthenticated`       | No valid session                                                                        |
| 403    | `permission_denied`     | The caller is not a worker (`offerings.manage`)                                         |
| 404    | `not_found`             | The category ID is malformed, unknown or inactive                                       |
| 409    | `idempotency_conflict`  | The key was used for a different request                                                |
| 422    | `validation_failed`     | `details.field` names the bad field, an unknown field or `idempotency_key` when missing |
| 503    | `offerings_unavailable` | The offering store is unavailable                                                       |

### Offering media

- `POST /v1/me/offerings/{categoryId}/media` takes a raw JPEG, PNG, WebP, MP4 or QuickTime file and its matching `Content-Type`. It returns `201 { media: { id, kind, url } }`. Photos have a 4 MiB limit and clips have a 12 MiB limit. The apps check the 30-second clip limit before upload. The API reads the uploaded movie and track presentation durations before saving. Clips must have readable durations in a self-contained, non-fragmented file. Each offering holds up to eight items.
- `DELETE /v1/me/offerings/{categoryId}/media/{mediaId}` returns `204` after removing the row. The object stays in storage.
- Both writes require `offerings.manage` and an `Idempotency-Key`. Successful writes replay within the handling API process. Upload replays sign a fresh URL.
- The offering list and public profile include `media: [{ id, kind, url }]` per category, oldest first, with read links valid for 10 minutes. The link of a clip answers with the type `video/mp4`, also for a QuickTime file, so that Chrome on Android plays it (#452). A signing failure omits that item.

| Status | Code | When |
| ------ | ---- | ---- |
| 404 | `not_found` | The caller has no offering in that category or the item is outside that offering |
| 409 | `media_limit_reached` | The offering already holds eight items |
| 413 | `payload_too_large` | The file exceeds its byte limit |
| 415 | `unsupported_media_type` | The file format differs from Content-Type, is unsupported or unreadable, or has no readable clip duration |
| 422 | `validation_failed` | The clip exceeds 30 seconds (`details.field: "clip_duration"`) or the idempotency key is invalid |
| 503 | `storage_unavailable` | Upload storage is unavailable |

### Certificates (FR-04, W-12)

Both routes check `certificates.submit` on the worker's own records and return `Cache-Control: no-store`.

- `GET /v1/me/certificates` returns `200 { requirements: [...] }`. Each active requirement for a category the worker offers (including paused offerings) has `id`, `name`, `categoryName` and `certificate`. The certificate is null before the first submission, or `{ status, submittedAt, rejectionReason }` for the latest submission. `status` is `pending`, `approved` or `rejected`. `submittedAt` is a UTC timestamp. The reason is null until rejection.
- `PUT /v1/me/certificates/{requirementId}` takes raw JPEG, PNG or WebP bytes with a matching `Content-Type`, up to 4 MiB. It requires an `Idempotency-Key` of at most 255 characters and returns `201 { certificate }` with pending status. Within the same API process, retry the same image and requirement with the same key to replay the success. Reusing the key for a different image or requirement returns `409 idempotency_conflict`.
- Upload errors include `404 not_found` for an unknown or inactive requirement or a category the worker does not offer, `409 certificate_pending`, `409 certificate_approved`, `413 payload_too_large`, `415 unsupported_media_type` and `422 validation_failed` for an invalid key. Missing dependencies return `503 certificates_unavailable` or `503 storage_unavailable`. Responses contain only status metadata and never include storage paths or links.

### Listing applicants

`GET /v1/jobs/{id}/applicants` serves C-04 and C-05. The caller needs `applicants.review` and must be a verified client (level 2 or higher) who owns the job. The API validates the UUID, checks the session and permission, then looks up the caller's job.

The response is `200 OK` with `{ "applicants": [] }` when no applications are visible. It includes pending, hired, rejected and closed applications. Withdrawn applications are excluded. The order is fixed for the same data (FR-26, no language model):

1. Pending applications first, by fit score high to low. Ties break by creation time ascending, then application ID. The score is plain arithmetic: `0.35*closeness + 0.30*rating + 0.20*experience + 0.15*reliability`, and 0 when the offering is in another category, is farther than its own max distance, or is not available on the job's weekday (Africa/Johannesburg). The weights and the default rating are in `packages/shared/src/constants.ts`. Name, photo, gender and age are never used. The distance runs from the worker's public point (a grid of 0.01 degrees, about 1 km) to the client's own exact job.
2. If a pending applicant has no completed jobs and none sits in the first five pending, the best-scored one moves to position five.
3. Then hired, then rejected, then closed, each by creation time ascending and then application ID.

Each card includes the stored `shortlisted` boolean and a `reason`, one line saying why the applicant is where they are. The response carries no score. The reason never changes the order.

- `{ "source": "ai", "text": "..." }`: written by the AI adapter for the first `AI_REASON_APPLICANTS` (10) pending applicants. The text is untrusted: it must be one trimmed line of at most `AI_REASON_MAX_CHARS` (120) characters, or it is dropped. The call is abandoned after `AI_REASON_TIMEOUT_MS` (2 s).
- `{ "source": "rules", "code", "params" }`: used for everyone else, and for every card when the AI is off, slow, failing, returns junk or the caller has used the [AI reasons allowance](#ai-reasons-allowance). The code comes from the strongest weighted score component: `new_worker` (no completed jobs, `{}`), `close_by` (`distance_m`), `well_rated` (`rating`, only from `REASON_WELL_RATED` up) or `experienced` (`count`). The client turns it into text from `packages/i18n`.

The AI sees only an opaque application ID, the job's category name, distance in whole kilometres from the worker's public point, rating (or null), completed jobs and cancellations. Never a name, photo, gender, age, phone, note or ID data (NFR-12). The offering is the one attached to the application.

```json
{
  "applicants": [
    {
      "application_id": "6afd8c8c-d96d-42c0-a77b-de1b19f07e79",
      "status": "pending",
      "shortlisted": false,
      "note": "I can help.",
      "applied_at": "2026-12-09T08:15:00.000Z",
      "worker": {
        "id": "8d433913-cc24-4fb7-98df-4ed8d14138c8",
        "first_name": "Sam",
        "id_verified": true,
        "photo_url": null
      },
      "offering": {
        "rate_cents": 20000,
        "currency": "ZAR",
        "jobs_completed": 0,
        "rating_avg": 4.5
      }
    }
  ]
}
```

`note` and `first_name` may be null. `rate_cents` is an integer in whole cents or null when unset. `rating_avg` is a number or null. The response omits surname, phone, photo path, date of birth, payout details, worker location and offering ID.

`worker.photo_url` is a signed read URL valid for 10 minutes. It is null when the worker has no photo, storage is unavailable, or signing fails for that worker. The response uses `Cache-Control: no-store`.

| Status | Code                                    | When                                                                                                         |
| ------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 401    | `unauthenticated`                       | The session is missing or invalid                                                                            |
| 403    | `permission_denied`                     | The caller cannot review applicants. Details contain `permission: applicants.review` and `level_required: 2` |
| 404    | `not_found`                             | The ID is malformed, the job does not exist or the job belongs to another client                             |
| 405    | `method_not_allowed`                    | The request method is other than GET. The response includes `Allow: GET`                                     |
| 500    | `internal_error`                        | The request failed unexpectedly                                                                              |
| 503    | `users_unavailable`, `jobs_unavailable` | The account or job store is unavailable                                                                      |

### Updating the shortlist

`POST /v1/applications/{id}/shortlist` requires a verified client with `applicants.review` on the application’s job and an `Idempotency-Key` header. Send exactly `{ "shortlisted": true }` to add or `{ "shortlisted": false }` to remove. The API changes only pending applications and returns `200 { "application": { "id": "<application UUID>", "shortlisted": true } }`, with the saved boolean. Sending the current value also succeeds on a pending application.

Malformed IDs, missing applications and applications on another client’s job return `404 not_found`. A non-pending application returns `409 application_not_pending`. An invalid body or missing or invalid key returns `422 validation_failed`. A successful request replayed with the same key returns the original result. Reusing the key with a different application or body returns `409 idempotency_conflict`. Session and verification errors follow the applicant list.

### Rejecting an applicant

`POST /v1/applications/{id}/reject` uses the same verified-client, ownership and retry-key checks as [shortlist](#updating-the-shortlist). Send an empty body or `{}`. Other bodies return `422 validation_failed` with field `body`. A valid request sets a pending application to `rejected` and clears its shortlist flag. An already rejected application also succeeds. Hired, withdrawn and closed applications return `409 application_not_pending`.

The response is `200 { "application": { "id": "<application UUID>", "status": "rejected" } }`. C-04 sends the request when the client-side undo ends or is flushed. The worker gets no notice, push or email: My applications shows the new status.

### Viewing a worker profile

`GET /v1/workers/{id}/profile` serves S-10 (any user opening a worker) and W-09 (a worker opening their own profile with their own ID from `GET /v1/me`). The caller needs `profiles.view`. The API checks the session and permission first, then validates the UUID and looks up the worker.

The response is `200 OK` with the worker's public fields only:

```json
{
  "profile": {
    "id": "8d433913-cc24-4fb7-98df-4ed8d14138c8",
    "first_name": "Sam",
    "photo_url": null,
    "badges": { "id_verified": true },
    "new_worker": true,
    "offerings": [
      {
        "category_id": "0b6c1c5e-2a41-4d0e-9a0d-6a1f3f6c2c11",
        "category_name": "Gardening",
        "rate_cents": 15000,
        "currency": "ZAR",
        "jobs_completed": 0,
        "rating_avg": null,
        "recent_reviews": [],
        "media": []
      }
    ]
  }
}
```

- `offerings` holds active offerings only, ordered by `jobs_completed` descending and then category name. `rate_cents` is whole cents or null until the worker sets a rate. `new_worker` is true when no offering has `jobs_completed` above 0.
- Each offering includes its [photos and clips](#offering-media).
- `recent_reviews` contains up to three published reviews of the worker in this category, newest first, as `{ stars, comment, author_first_name, created_at }`. `rating_avg` is the mean of all published reviews in the category. A lone review appears after its booking's review window ends.
- `photo_url` is a signed read URL valid for 10 minutes, null when there is no photo or signing fails. The response uses `Cache-Control: no-store`.
- The response omits surname, phone, date of birth, base location, availability, distance, cancellations, admin level and payout data.

| Status | Code                    | When                                                                                       |
| ------ | ----------------------- | ------------------------------------------------------------------------------------------ |
| 401    | `unauthenticated`       | The session is missing or invalid                                                          |
| 403    | `permission_denied`     | The caller cannot view profiles (a suspended user, or a user with no type yet)             |
| 404    | `not_found`             | The ID is malformed or unknown, the user is not a worker, or the worker is suspended       |
| 405    | `method_not_allowed`    | The request method is other than GET. The response includes `Allow: GET`                   |
| 503    | `profiles_unavailable`  | The profile store is unavailable                                                           |

## Hiring, payment and completion

These endpoints read bookings and move them through their states. Only a verified payment provider message funds a booking.

| Endpoint                                   | Who              | What it does                                                                                         | Requirement  |
| ------------------------------------------ | ---------------- | ---------------------------------------------------------------------------------------------------- | ------------ |
| `POST /v1/applications/{id}/hire`          | Client           | Creates a booking that awaits payment and returns the amounts and a checkout link                    | FR-14        |
| `POST /v1/bookings/{id}/checkout`           | Client           | Returns the checkout link during the client’s payment window                                 | FR-14        |
| `GET /v1/bookings`                         | Client or worker | Lists the caller's bookings in descending job start order                                           | FR-15        |
| `GET /v1/me/earnings` | Worker | Totals and a row per booking of money sent, on its way and still held, from the ledger | FR-15 |
| `GET /v1/bookings/{id}`                    | Client or worker | Returns one booking, its job and the other party's first name                                       | FR-14, FR-15 |
| `GET /v1/bookings/{id}/cancellation-quote` | Client or worker | Shows what cancelling right now would refund and pay, before anyone commits                          | FR-17        |
| `POST /v1/bookings/{id}/cancel`            | Client or worker | Cancels a funded booking and applies the policy                                                      | FR-17        |
| `POST /v1/bookings/{id}/proof-photos`     | Worker           | Adds an optional proof photo to a funded booking                                                     | FR-15        |
| `POST /v1/bookings/{id}/mark-done`         | Worker           | Marks the job done and records the release deadline                               | FR-15        |
| `POST /v1/bookings/{id}/confirm`           | Client           | Confirms the job and queues the payout                                                             | FR-15        |
| `POST /v1/bookings/{id}/dispute`           | Client or worker | Raises a dispute with a reason and evidence, which freezes the payout                                | FR-18        |
| `POST /v1/bookings/{id}/dispute-photos` | Client or worker | Uploads one optional evidence photo and returns its private storage key | FR-18 |
| `POST /v1/bookings/{id}/review`            | Client or worker | Submits stars and a comment, hidden until both sides have reviewed                                   | FR-19        |

**Confirming completion**

`POST /v1/bookings/{id}/confirm` takes no body and requires an
`Idempotency-Key`. The API checks `bookings.confirm` for a verified client
before reading the booking under the caller's database permissions. Then it
checks that the caller is the booking client and that the booking is
`marked_done`. A successful confirmation returns `200 { "booking": ... }`
using the S-11 response with `status: "completed"`. It rereads the booking
on same-process replays. PostgreSQL prevents duplicate settlement across API
processes. A new request for a completed booking returns `invalid_state`.

| Status | Code | When |
| --- | --- | --- |
| 401 | `unauthenticated` | The session is missing or invalid |
| 403 | `permission_denied` | The caller lacks `bookings.confirm` at level 2 |
| 403 | `forbidden` | The caller can see the booking and is not its client |
| 404 | `not_found` | The booking ID is malformed, missing or hidden |
| 409 | `invalid_state` | The booking is no longer marked done |
| 409 | `idempotency_conflict` | The key already identifies a different confirm request |
| 422 | `validation_failed` | The key is invalid. `details.field` is `idempotency_key` |
| 503 | `bookings_unavailable` | Booking storage or the system pool is unavailable |

A completed booking can have a payout in progress. The assigned worker's S-11
response includes `payout_status` when a payout exists. It is `pending`,
`sent` or `failed`. The API omits the field for the client and omits provider
references and payout errors for both parties. PostgreSQL runs auto-release
every minute through pg_cron. [Deployment requirements](environments.md#scheduled-booking-release)

**Hiring on a R1,000 job.** The client pays R1,150 and the worker will receive R1,000.

```json
POST /v1/applications/7c2e.../hire
Idempotency-Key: 0b9d6c1e-...

201 Created
{
  "booking": {
    "id": "e41a...",
    "job_id": "b84e...",
    "status": "awaiting_payment",
    "price_cents": 100000,
    "fee_cents": 15000,
    "total_cents": 115000,
    "currency": "ZAR",
    "expires_at": "2026-12-10T10:30:00.000Z",
    "funded_at": null
  },
  "checkout_url": "https://..."
}
```

The client and applicant both need verified emails. The request requires an `Idempotency-Key`. The optional JSON body `{ "return_to": "app" | "web" }` picks where checkout returns (default `web`); see [Checkout return URL](#checkout-return-url). The application stays
pending. The booking is committed as `awaiting_payment` and PostgreSQL sets
`expires_at` from the configured 30-minute window. The API creates checkout with
`checkout:<booking id>` and the booking deadline, then returns the URL.
On the same API process, the same request and key replay a `201` only while the
original booking remains payable. Otherwise the API returns `409 payment_window_closed`
without a checkout URL. A cached `502` still replays. After expiry cancels the
booking, a fresh key can hire the same pending application.

| Status | Code                           | When                                                                                         |
| ------ | ------------------------------ | -------------------------------------------------------------------------------------------- |
| 401    | `unauthenticated`              | The session is missing or invalid                                                            |
| 403    | `permission_denied`            | The caller lacks `bookings.hire` at level 2                                                  |
| 403 | `email_unverified` | The client or applicant has no verified email. `details.party` is `worker` for the applicant |
| 403 | `phone_required` | The client or applicant has no phone. `details.party` is `worker` for the applicant |
| 403    | `forbidden`                    | The caller can see the application and another client owns the job                           |
| 404    | `not_found`                    | The application ID is malformed, missing or hidden by the access policy                      |
| 409    | `invalid_state`                | The job is closed, the application is no longer pending or a booking conflicts with the hire |
| 409    | `idempotency_conflict`         | The key was already used for a different hire request                                        |
| 409    | `payment_window_closed`       | The key refers to a successful hire whose booking is no longer payable                        |
| 422    | `validation_failed`            | The key is missing or empty (`idempotency_key`), or `return_to` is invalid (`return_to`)                  |
| 502    | `payment_provider_unavailable` | Checkout creation failed. The booking stays awaiting payment                                 |
| 503    | `bookings_unavailable`         | The booking store or payment provider is unavailable                                         |

#### Checkout return URL

`return_to` is a fixed choice, never a URL. The API builds the return URL itself:

- `web` (default, also when the body or field is missing): `{WEB_ORIGIN}/bookings/{booking id}/payment`. With no `WEB_ORIGIN` the provider receives no return URL.
- `app`: `{APP_RETURN_URL}bookings/{booking id}/payment`. `APP_RETURN_URL` defaults to `jeeker://` (the `scheme` in `apps/mobile/app.config.ts`). It must be a `scheme://` link, not `javascript:`, `data:`, `file:`, `blob:` or a non-local `http(s):` URL, or the API fails at startup. It must match what the app build opens (`Linking.createURL`), or the in-app browser will not close itself. A missing trailing `/` is added. In local Expo Go use `exp://127.0.0.1:8081/--/`. It works without `WEB_ORIGIN`. The dev checkout also redirects to URLs under this base.

Any other value or type returns `422 validation_failed` with `details.field` `return_to`. The body is part of the idempotency fingerprint, so one key with a different `return_to` returns `409 idempotency_conflict`.

Known limit: the provider key stays `checkout:<booking id>` and the provider remembers the return URL it first saw. Resuming a booking from the other platform than the one that hired it (for example hired on web, resumed in the app) returns `502 payment_provider_unavailable` with the fake provider. Per-target keys would create two provider sessions for one booking, so they are not used.

### Resume checkout

A client without a verified email receives `403 email_unverified`. Both
booking parties must have a phone. A missing phone returns `403 phone_required`
with `details.party` set to `worker` when the worker is missing their phone.

`POST /v1/bookings/{id}/checkout` requires a signed-in verified client with a verified email and
an `Idempotency-Key` header. The optional body `{ "return_to": "app" | "web" }` works as for hire. On success
the API returns `200 { "checkout_url": "https://..." }` with
`Cache-Control: no-store`. It reads the booking under the caller's row-level
security context and uses the stored amount, currency and deadline, the chosen return URL,
and the same provider key (`checkout:<booking id>`). The booking status and
ledger stay unchanged. While the booking is payable, the same key replays a
success on the same API process. Provider failures stay retryable.

| Status | Code | When |
| --- | --- | --- |
| 422 | `validation_failed` | The key is missing or empty (`details.field` is `idempotency_key`), or `return_to` is not `app` or `web` (`details.field` is `return_to`). |
| 401 | `unauthenticated` | The session is missing or invalid. |
| 403 | `permission_denied` | The caller lacks `bookings.hire` at level 2. |
| 403 | `forbidden` | The caller has `bookings.hire` and is the worker on this booking. |
| 404 | `not_found` | The ID is malformed or the booking is missing or hidden from the caller. |
| 405 | `method_not_allowed` | The request uses a method other than POST. |
| 409 | `payment_window_closed` | The unpaid booking has reached its deadline, either before or after automatic cancellation. |
| 409 | `invalid_state` | The booking has left `awaiting_payment` for another reason. |
| 409 | `idempotency_conflict` | The caller already used the key for a different booking mutation. |
| 500 | `internal_error` | Checkout failed unexpectedly. |
| 502 | `payment_provider_unavailable` | The payment provider could not return the checkout session. |
| 503 | `bookings_unavailable`, `users_unavailable` | The booking store, provider or account store is unavailable. |

### Read a booking

`GET /v1/bookings/{id}` returns `200 { booking }` with the
hire booking fields, the latest stored status, and these additional fields.
Client bookings include `fee_cents` and `total_cents`. Worker bookings include
`price_cents` and omit both client amounts. Expired unpaid cancellations
remain visible to the client and are omitted from worker booking reads and lists.

| Field | Shape |
| --- | --- |
| `role` | `client` or `worker`, the caller's side of this booking |
| `application_id` | Booking application ID, used to open its chat thread |
| `original_starts_at` | Original start in ISO 8601, used for cancellation eligibility. |
| `review` | `{ mine, theirs, window_ends_at }`. Either review can be null. `theirs` contains only a published review. `window_ends_at` is an ISO timestamp or null. |
| `job` | `{ title, starts_at, area, address }`. `area` uses the same nullable value as `GET /v1/jobs`. `starts_at` is the start that this booking was made for. It stays when the client moves the job after the booking has ended (#352). |
| `other_party` | `{ id, first_name }`, with a nullable first name. |
| `contact` | The other party's `{ first_name, phone }`, with a nullable first name, or null. |

When `funded_at` is set, the client and hired worker can read the address in
`funded`, `marked_done` or `disputed` bookings. For a `completed` booking, only
the client can still read the address. Other booking statuses return a null
address. Contact details are available to both parties when `funded_at` is set
and the status is `funded`, `marked_done`, `completed` or `disputed`. Row-level
security still applies to each field's source row. Profiles, applicants, jobs and booking lists omit phone numbers.
If the job is hidden by row-level security, `title` and `area` are null and `starts_at` is the
original start recorded on the booking. `starts_at` is an ISO timestamp.
`funded_at`, `expires_at`, `marked_done_at` and `auto_release_at` are ISO
timestamps or null. `proof_photos` contains `{ id, url }` entries for either
booking party. URLs are freshly signed for ten minutes. The list is empty
when there are no photos or storage is unavailable.

`dispute` is null or `{ reason, raised_by, created_at, status }` for either
booking party. `created_at` is an ISO timestamp and `status` is `open` or
`resolved`. The read omits evidence keys.
### Leave a review

`POST /v1/bookings/{id}/review` requires `Idempotency-Key` and
`{ stars, comment? }`. Stars is an integer from 1 to 5. The optional plain-text
comment accepts up to 500 characters. Blank comments are stored as null.
Returns `201 { review: { id, stars, comment, visible, created_at } }`. The booking
detail uses the same review shape. A same-key, same-body replay on the same API
process returns the original response.

| Status | Code | When |
| --- | --- | --- |
| 401 | `unauthenticated` | The session is missing or invalid |
| 403 | `permission_denied` | A party lacks `reviews.create` |
| 404 | `not_found` | The booking is missing, malformed or belongs to someone else |
| 409 | `not_reviewable` | The booking is incomplete or the review deadline has passed |
| 409 | `already_reviewed` | The caller already submitted a review |
| 409 | `idempotency_conflict` | The key was used for a different review request |
| 422 | `validation_failed` | The key, stars or comment are invalid |

The first review is private to its author until the second party submits.
Both become public in the same transaction. If only one party reviews, a
database job that runs every hour publishes that review after the window
closes (#108).

### Mark a booking done

`POST /v1/bookings/{id}/mark-done` takes an empty body and requires an
`Idempotency-Key`. The verified worker on the booking can mark it done
from `funded` once the job has started. Returns `200 { booking }` in the
same shape as the detail read. PostgreSQL sets the deadline from its own
transaction timestamp and the configured 48-hour window. A successful
request can be replayed on the same API process. Replay reads the booking
again and returns its current state with `200`.

| Status | Code | When |
| --- | --- | --- |
| 401 | `unauthenticated` | The session is missing or invalid |
| 403 | `permission_denied` | The account lacks `bookings.mark_done` at level 2 |
| 403 | `forbidden` | A visible booking belongs to another worker |
| 404 | `not_found` | The ID is invalid, missing or hidden |
| 405 | `method_not_allowed` | The method is other than POST |
| 409 | `invalid_state` | The booking is no longer funded, or the job has not started (`details.reason: "not_started"`) |
| 409 | `idempotency_conflict` | The key is in use for a different mark-done request |
| 422 | `validation_failed` | The key is missing or invalid (`details.field: "idempotency_key"`) |
| 500 | `internal_error` | An unexpected error occurred |
| 503 | `bookings_unavailable`, `users_unavailable` | The booking or account store is unavailable |

### Upload a booking proof photo

`POST /v1/bookings/{id}/proof-photos` takes one raw JPEG, PNG or WebP image
with the matching `Content-Type`. Send an `Idempotency-Key` for each image and
reuse it when retrying the same bytes. A verified worker may add up to five
photos to their funded booking. Returns `201 { id, url }` with a ten-minute
signed read URL. Same-process replay returns the existing photo ID and signs
a fresh URL. For new uploads, the API checks the worker, funded status and
photo count before reading the image. The database verifies those conditions
again on insert. Both completion endpoints send `Cache-Control: no-store`.

| Status | Code | When |
| --- | --- | --- |
| 401 | `unauthenticated` | The session is missing or invalid |
| 403 | `permission_denied` | The account lacks `bookings.mark_done` at level 2 |
| 403 | `forbidden` | A visible booking belongs to another worker |
| 404 | `not_found` | The ID is invalid, missing or hidden |
| 405 | `method_not_allowed` | The method is other than POST |
| 409 | `invalid_state` | The booking is no longer funded, or it has five photos (`details.reason: "photo_limit"`) |
| 409 | `idempotency_conflict` | The key was used for a different booking or different image bytes |
| 413 | `payload_too_large` | The body exceeds 4 MiB |
| 415 | `unsupported_media_type` | The file is unreadable, or its signature and declared type do not match an accepted format |
| 422 | `validation_failed` | The key is missing or invalid (`details.field: "idempotency_key"`) |
| 500 | `internal_error` | An unexpected error occurred |
| 503 | `storage_unavailable`, `bookings_unavailable`, `users_unavailable` | The storage adapter or the booking or account store is unavailable |

### Raise a booking dispute

`POST /v1/bookings/{id}/dispute` takes `{ reason, photos?: string[] }` and a
required `Idempotency-Key`. Either verified party can raise a dispute while the
booking is funded or marked done. The trimmed reason is 10 to 1,000 characters.
`photos` holds up to five distinct storage keys uploaded by the caller for this
booking. Returns `201 { dispute: { id, booking_id, raised_by, reason, photos,
status, created_at } }`. The booking changes to `disputed` in the same
transaction as the insert.

`POST /v1/bookings/{id}/dispute-photos` takes one raw JPEG, PNG or WebP
up to 4 MiB with its matching `Content-Type` and a separate `Idempotency-Key`.
It returns `201 { key }` from private storage. Uploads do not change the
booking status. A photo uploaded before an abandoned or failed submission
remains in private storage. Both endpoints send `Cache-Control: no-store`. Retry an
identical request with its original key.

| Status | Code | When |
| --- | --- | --- |
| 403 | `permission_denied` | A party lacks `disputes.raise` |
| 404 | `not_found` | The booking ID is malformed, missing or belongs to other parties |
| 409 | `not_disputable` | The booking has no dispute and is outside the eligible statuses |
| 409 | `already_disputed` | The booking has a dispute and this is a new request |
| 409 | `idempotency_conflict` | A replay key was reused for different input |
| 413 / 415 | `payload_too_large` / `unsupported_media_type` | The photo exceeds the limit, is unreadable, or has an unsupported or mismatched format |
| 422 | `validation_failed` | The key, reason or photos are invalid |
| 503 | `storage_unavailable` | Storage is unavailable for a photo upload or attachment |

### List bookings

`GET /v1/bookings` returns `200 { bookings: [...] }` for
bookings where the caller is the client or worker, ordered by `job.starts_at`
descending. The list is unpaginated and can be empty. Each row contains `id`,
`role`, `status`, `price_cents`, `currency`, `job: { title, starts_at }` and
`other_party: { first_name }`. Only rows with `role: "client"` include
`fee_cents` and `total_cents`.

Both reads require `bookings.view` at level 2 and use the signed-in caller's
PostgreSQL context under `jeeker_app`. Both send `Cache-Control: no-store`.

| Status | Code | When |
| --- | --- | --- |
| 401 | `unauthenticated` | The session is missing or invalid |
| 403 | `permission_denied` | The caller lacks `bookings.view`. For detail, the caller must first be a party to the booking. |
| 404 | `not_found` | For detail, the ID is malformed, the booking is missing, or the caller is outside the booking |
| 405 | `method_not_allowed` | The request uses a method other than GET |
| 500 | `internal_error` | The read failed unexpectedly |
| 503 | `bookings_unavailable` | The booking store is unconfigured |

For local checkout testing, run the dev API with the application and system
database connections. The fake checkout is served on `localhost` and submits a
signed event to the webhook. **Pay** is refused at and after the checkout deadline.
**Decline** leaves the booking awaiting payment
until the unpaid-expiry sweep cancels it.

### Earnings (FR-15, W-13)

`GET /v1/me/earnings` returns `200 { currency, paid_cents, on_its_way_cents, held_cents, bookings: [...] }` for bookings where the caller is the worker and the ledger has at least one row. It needs `bookings.view` (worker level 2 or 3, own records), is read-only so it takes no `Idempotency-Key`, reads as the caller under `jeeker_app` with row-level security, and sends `Cache-Control: no-store`. Each row has `booking_id`, `job_title`, `client_first_name`, `status`, `paid_cents`, `on_its_way_cents`, `held_cents` and `updated_at` (the newest ledger row), newest first. Amounts are whole cents.

- What was released to the worker (the booking's `release` ledger rows) stands in `paid_cents` once its payout is sent. Until then it stands in `on_its_way_cents`, also when the payout failed or none is known. `booking_payout_status()` gives the state of the payout (#266).
- `held_cents` is the `hold` minus `release`, `fee` and `refund` rows still in the hold, less the booking's fee while no `fee` row exists, so the worker sees only their own share. It is 0 once the booking is settled.
- `status`: released money gives `paid` (shown as Sent), `on_its_way` or `payout_failed`, also on a cancelled or refunded booking. With nothing released it is `disputed`, `refunded` (a refunded or cancelled booking) or `held`.
- The top-level totals are the sums of the rows. Only `ZAR` exists; a booking in another currency is skipped and left out of the totals.

Errors: `401 unauthenticated`, `403 permission_denied`, `405 method_not_allowed`, `500 internal_error`, `503 earnings_unavailable` when the store is unconfigured.

A `403` includes `error.details.permission` (`bookings.view`) and `error.details.level_required` (`2`), including when the caller lacks the worker type.

### Payments and receipts (FR-14, C-10)

`GET /v1/me/payments` returns `200 { payments: [...] }`, newest first, for the bookings where
the caller is the client. A `hold` ledger row is a `charge` and a `refund` row is a `refund`. Each
row has `id` (the ledger entry id), `kind`, `bookingId`, `jobTitle`, `workerFirstName`,
`amountCents`, `currency` and `createdAt`. The list is unpaginated and can be empty.

`GET /v1/me/payments/{id}/receipt` returns `200 { receipt }` with `receiptNumber` (`JK-` and the
first eight hex characters of the ledger id, upper case), `kind`, `date`, `jobTitle`,
`workerFirstName`, `bookingId`, `amountCents`, `currency` and, for a charge only, `serviceFeeCents`.
It never carries a provider id or card detail. A malformed id, an unknown id, a worker's entry and
another client's entry all return `404 not_found`.

Both require the client type and check `bookings.view` (level 2, own record), read the ledger under `jeeker_app` as the caller
and send `Cache-Control: no-store`. Statuses: 401 `unauthenticated`, 403 `permission_denied`,
404 `not_found`, 405 `method_not_allowed`, 503 `payments_unavailable` when the store is unconfigured.
A `403` includes `error.details.permission` (`bookings.view`) and `error.details.level_required` (`2`), including when the caller lacks the client type.

### Cancellation quote

`GET /v1/bookings/{id}/cancellation-quote` requires sign-in and
`bookings.cancel` at level 2. The server derives the cancelling side from the
stored parties and returns a read-only quote with `Cache-Control: no-store`.
The quote is available while the booking is funded and the server time is
strictly before `original_starts_at`. See the [cancellation policy](cancellation-policy.md).

For a client cancelling outside the grace period and 20 hours before the
original start, with a R1,000 job and a R150 fee, the response is `200 OK`:

```json
{
  "quote": {
    "band": "partial",
    "refund_cents": 86250,
    "worker_cents": 25000,
    "platform_cents": 3750,
    "currency": "ZAR",
    "quoted_at": "2026-12-12T10:00:00.000Z"
  }
}
```

`band` is `worker`, `grace`, `full`, `partial` or `late`. The three amounts
sum to the amount paid. `quoted_at` is the UTC server timestamp used in the
calculation.

| Status | Code | When |
| --- | --- | --- |
| 401 | `unauthenticated` | A valid session is required |
| 403 | `permission_denied` | The booking party lacks `bookings.cancel` |
| 404 | `not_found` | The ID is malformed, the booking is missing, or the caller is not a party |
| 409 | `not_cancellable` | The booking is unfunded, is no longer funded, or has reached its original start |
| 503 | `bookings_unavailable`, `users_unavailable` | Booking or account storage is unconfigured |

### Cancel a booking

`POST /v1/bookings/{id}/cancel` confirms a cancellation (FR-17). It requires
sign-in, `bookings.cancel` at level 2 and an `Idempotency-Key`. The body is
`{ "refund_cents": 86250 }`, the refund the user was shown. Only a party to the
booking may cancel. The response has `Cache-Control: no-store`.

The server recomputes the quote at its own clock with the booking locked. If
`refund_cents` differs it changes nothing and returns `409 quote_changed`, with
the current quote in `error.details.quote`. A funded booking before its
original start is settled in one transaction: the ledger records the refund,
the worker's share and Jeeker's share (the three add up to what was paid), the
booking becomes `refunded`, and a refund and, if the worker's share is above
zero, a payout are queued. The API then sends them to the provider with the
stored keys. A worker cancelling reopens the job and withdraws their
application. A client cancelling ends the job. The other party gets a
`cancellation` notification.

```json
200 OK
{
  "booking": { "id": "e41a...", "status": "refunded" },
  "cancellation": {
    "refund_cents": 86250, "worker_cents": 25000, "platform_cents": 3750,
    "currency": "ZAR", "cancelled_by": "client"
  }
}
```

`booking` is the full booking detail, as from `GET /v1/bookings/{id}`. Within
the same API process, repeating the same key and body replays the `200` with
`Idempotency-Replayed: true` and refunds nothing again. A new key after success
returns `409 not_cancellable`, and the same key with another body returns
`409 idempotency_conflict`.

| Status | Code | When |
| --- | --- | --- |
| 401 | `unauthenticated` | A valid session is required |
| 403 | `permission_denied` | The caller lacks `bookings.cancel` |
| 404 | `not_found` | The ID is malformed, the booking is missing, or the caller is not a party |
| 409 | `not_cancellable` | The booking is not funded or has reached its original start |
| 409 | `quote_changed` | `refund_cents` is no longer the refund. `error.details.quote` holds the new quote |
| 422 | `validation_failed` | `Idempotency-Key` is missing, or `refund_cents` is not a positive integer |
| 503 | `bookings_unavailable` | Booking storage or the system database is unconfigured |

## Chat (FR-21)

All routes check `chat.use` at level 2 and scope reads and writes to the client
and applicant on the thread. The application ID identifies the thread.
Responses are private (`Cache-Control: no-store`). Booking contact details
are available through the funded booking flow.

- `GET /v1/threads` returns `200 { threads: [...] }`, capped at 50, newest activity first. Each row is
  `{ application_id, job: { id, title }, other: { id, first_name, photo_url }, last_message, writable }`.
  The name and signed photo URL can be null. `last_message` is
  `{ body, sender_id, created_at }` or null. The list includes threads with a
  message and the client's pending or hired applications, so a client can
  start a conversation. For a row without messages, activity is the application date.
- `GET /v1/threads/{applicationId}/messages?after=...` returns
  `200 { messages: [{ id, sender_id, body, created_at }], writable, other_id }`. The other participant’s ID is
  available even when the thread has no messages.
  Reading the thread also marks the caller's unread message notification for that thread as read.
  Pages contain up to 100 messages, oldest first. Omit `after` to start at
  the beginning. Pass the last message ID to continue without skipping
  messages that share a timestamp, or an ISO timestamp for strictly newer messages.
- `POST /v1/threads/{applicationId}/messages` takes `{ "body": "..." }` and
  requires an `Idempotency-Key`. It returns `201 { message }` with the same
  message fields as the read. The body is trimmed plain text of 1–2,000 characters.
  A retry with the same key and message returns the stored message.

Malformed and inaccessible thread IDs return `404 not_found`. Sending to a
rejected, withdrawn or closed application returns `409 thread_closed`. Reusing a
key for a different send returns `409 idempotency_conflict`. Invalid body,
cursor or key returns `422 validation_failed`. An unavailable chat repository
returns `503 chat_unavailable`.

## Account, AI matching and reports

These endpoints cover what a user needs outside a job. The two AI endpoints only suggest, and neither applies, hires or rejects.

| Endpoint                        | Who      | What it does                                                                                   | Requirement  |
| ------------------------------- | -------- | ---------------------------------------------------------------------------------------------- | ------------ |
| `POST /v1/me/payout-account`    | Worker   | Sends bank details to the payment provider and stores only the token it returns                | FR-15        |
| `GET /v1/me/payout-account`     | Worker   | Says whether a payout account is saved. Never returns the token                                 | FR-15        |
| `GET /v1/recommendations/jobs`  | Worker   | Lists open jobs in the worker's active categories, ranked by fit, each with a [reason](#recommended-jobs-fr-24) | FR-24        |
| `POST /v1/jobs/{id}/draft-note` | Worker   | [Returns a suggested note](#drafting-an-application-note) for an application. Nothing is sent until the worker applies | FR-25, FR-27 |
| `POST /v1/reports`              | Any user | Reports a user or a job to the admins                                                          | FR-20        |
| `POST /v1/support-requests`     | Any user | [Sends a support request](#support-requests-fr-20-s-17-161) stored for staff                   | FR-20        |
| `GET /v1/support-requests/mine` | Any user | Lists the caller's own support requests, newest first                                          | FR-20        |

Bank details pass through the API on their way to the provider and are never written to the database or the logs.

### Payout account (FR-15, W-14, #100)

`POST /v1/me/payout-account` checks `payout_account.manage` (worker at level 2 or 3, own record) and requires `Idempotency-Key`. Send `accountHolder` (2 to 100 characters), `bankCode` (3 to 10 digits), `accountNumber` (6 to 16 digits) and `accountType` (`cheque` or `savings`). The API passes them to `PaymentProvider.registerPayoutAccount` and upserts only the token the provider returns into `payout_accounts`. The response is `{ "saved": true, "updatedAt" }`. A validation error is `422 validation_failed` with `details.field`, and never echoes the value. A provider failure is `502 provider_unavailable` and stores nothing. The replay store holds the response and a keyed hash of the request, never the details. Where no payment provider is configured the endpoint is `503 payout_account_unavailable`.

`GET /v1/me/payout-account` checks the same permission and returns `{ "exists": boolean, "updatedAt": string | null }`. It never returns the token. `no-store`.

The payout dispatcher does not read the token yet, so payouts still wait as pending. Wiring the token into the dispatcher, and counting a saved account towards level 3, are follow-ups.

### Report a user or job (FR-20, #109)

`POST /v1/reports` checks `reports.create` for any active signed-in
account and requires `Idempotency-Key`. Send
`{ "targetType": "user" | "job", "targetId": "<uuid>", "reason": "<reason>", "details"?: "<text>" }`.
Reasons are `harassment`, `scam_or_fraud`, `unsafe`, `inappropriate_content`,
`no_show` and `other`. Details may have up to 500 characters and must contain
non-whitespace text for `other`. Invalid values and unknown fields return
`422 validation_failed` with `details.field`.

A new report returns `201 { "report": { "id": "<uuid>", "status": "open" } }`.
A separate submission with an existing open report by that reporter for the
same target returns the original report with `200`. The same key and body on
the same API process replay the original response. Changing the body for a
cached key returns `409 idempotency_conflict`. Missing targets return
`404 not_found`. Reporting yourself or a job you posted returns
`422 cannot_report_self`.

### Support requests (FR-20, S-17, #161)

No support channel is chosen, so a request is stored and shown to staff in the admin console. Nothing is emailed or sent to another service.

`POST /v1/support-requests` checks `support.requests.create` for any active signed-in account, including an unverified one or one with no type yet, and requires `Idempotency-Key`. Send `{ "category": "account" | "payment" | "booking" | "safety" | "other", "message": "<text>", "bookingId"?: "<uuid>" }`. The message is trimmed and must be 1 to 2000 characters (`SUPPORT_MESSAGE_MAX_LENGTH`). A `bookingId` must belong to a booking the caller is a party to, else `404 not_found`. Invalid values and unknown fields return `422 validation_failed` with `details.field`. A new request returns `201 { "request": { "id", "userId", "category", "message", "bookingId", "status", "createdAt", "closedAt", "closedBy" } }`. A retry with the same key and body returns the original request with `Idempotency-Replayed: true`; the same key with a different body is `409 idempotency_conflict`. The message is never logged.

`GET /v1/support-requests/mine` checks `support.requests.read` and returns `{ "requests": [...] }` for the caller only, newest first. `no-store`.

`GET /v1/admin/support-requests` checks `support.requests.manage` (support, moderator and super admin) and returns every request, open first, then oldest first. `POST /v1/admin/support-requests/{id}/close` with an empty body and an `Idempotency-Key` calls `public.close_support_request()`, which sets `closed`, `closed_at` and `closed_by` and writes a `support_request.close` audit row. It returns `200 { "request" }`. Closing an already closed request returns it unchanged, and the same key replays with `Idempotency-Replayed: true`. A staff member cannot close a request they sent (`403 forbidden`). An unknown id is `404 not_found`.

### Block a user (FR-20, #110)

`GET /v1/blocks/{userId}` returns `200 { "blocked": boolean }` for a block
owned by the caller. `PUT` turns the block on and `DELETE` turns it off.
All three methods check `users.block`. Writes require an `Idempotency-Key`
and accept an empty body or `{}`. A successful write returns the same
response shape as GET with the saved value. Repeating the same write sets
the same state, and a cached key replays its first successful response.
A different method or target on a cached key returns `409 idempotency_conflict`.
An unknown user returns `404 not_found` and a self-target returns
`422 cannot_block_self`.

A block in either direction causes new application, chat message, shortlist
and hire requests between the two people to return `409 blocked`. Chat history
and existing bookings remain accessible under their existing permissions.

### Recommended jobs (FR-24)

`GET /v1/recommendations/jobs` requires a signed-in worker with `recommendations.view`. It returns `200 { "jobs": [] }` when there are no matches. Each job uses the same public `OpenJob` fields as browse, plus `reason` and `requirements`. The apps request `view=card` to get the same compact fields as browsing plus those two. `requirements` lists the category's certificates with the worker's status, `approved`, `pending` or `needed`, as on the job's own page, and is `[]` when the category needs none (#356). The `distance_m` is measured from the matching offering’s base to the job's public point, in whole kilometres.

The feed covers future open jobs accepting applications in categories where the worker has an active offering. A job that has reached its applicant limit is left out (#81). It excludes the worker’s own jobs, all jobs they have already applied to, jobs of a client with a block in either direction, and jobs with a zero fit score. The API returns up to 20 jobs. Those the worker can apply for now come first, then those with a certificate that is not approved. Both groups are ordered by descending score, then by earliest start time and job ID. Scores and exact locations are private.

Each job also has a one-line `reason`: `{ "source": "ai", "text": "..." }` or `{ "source": "rules", "code": "near_you", "params": { "distance_m": 1000 } }` (`near_you` when `distance_m` is 5000 or less, otherwise `{ "code": "matches_category", "params": { "category": "Event setup" } }`). The text of a rules reason comes from `packages/i18n`. The API asks the AI adapter for reasons for the top 5 jobs only, waits at most 2 seconds, and accepts a reply only if it is one trimmed line of at most 120 characters. When the adapter is off, errors, times out or returns anything else, that job gets a rules reason, and the request still succeeds. The AI never changes the order, and receives only each job's category, title, pay, distance (whole kilometres from the job's public point) and the worker's offering categories. No names, contact details, addresses, photos or ID data.

Errors are `401 unauthenticated`, `403 permission_denied` (with `permission` and `level_required`), and `503 jobs_unavailable`.

#### AI reasons allowance

Recommendations and applicant lists share an allowance of 60 AI calls per authenticated user per API instance in a fixed one-hour window. The window starts with the first AI call. Requests above the allowance skip the AI and still return 200 with rules reasons.

## Admin and system

The admin routes require a signed-in account with the relevant admin permission. The webhook and the reconcile task are called by machines.

| Endpoint                                     | Who                        | What it does                                                                                    | Requirement |
| -------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------- | ----------- |
| `GET /v1/admin/overview` | Active admin | Returns queue counts, the finance payment alert and the number of failed payments | FR-23, NFR-06 |
| `GET /v1/admin/reconciliation/latest` | Finance, super admin | Lists differences in the latest daily payment check | NFR-06 |
| `GET /v1/admin/failed-payments` | Finance, super admin | Lists refunds and payouts that could not be sent, oldest first | FR-23, NFR-06 |
| `POST /v1/admin/failed-payments/{kind}/{id}/retry` | Finance, super admin | Puts one of them back in the queue | FR-23, NFR-06 |
| `GET /v1/admin/verifications` | Moderator, super admin | Lists pending ID documents, oldest first | FR-02 |
| `GET /v1/admin/verifications/{id}/image` | Moderator, super admin | Returns a short-lived signed link to the image | FR-02 |
| `POST /v1/admin/verifications/{id}/decision` | Admin                      | Approves or rejects an ID document                                                              | FR-02       |
| `POST /v1/admin/certificates/{id}/decision`  | Admin                      | Approves or rejects a certificate                                                               | FR-04       |
| `GET /v1/admin/jobs/in-review` | Moderator, super admin | Lists jobs held for review, oldest first | FR-23 |
| `GET /v1/admin/jobs/{id}` | Moderator, super admin | Shows one job in any status to staff who may decide it | FR-23 |
| `POST /v1/admin/jobs/{id}/decision`          | Admin                      | Releases a held job or removes a held or open job                                                       | FR-23       |
| `GET /v1/admin/disputes` | Finance, super admin | Lists open disputes, oldest first | FR-18 |
| `GET /v1/admin/disputes/{id}` | Finance, super admin | Reads the booking, evidence, chat and money trail | FR-18 |
| `POST /v1/admin/disputes/{id}/resolve`       | Finance, super admin                      | Releases the payout, refunds the client or splits the amount                                    | FR-18       |
| `POST /v1/admin/users/{id}/suspend`          | Admin                      | Suspends or restores an account                                                                 | FR-23       |
| `PUT /v1/admin/categories/{id}`              | Admin                      | Creates or edits a category and its requirements                                                | FR-23       |
| `POST /v1/webhooks/payments`                 | Payment provider           | Verifies a signed provider message and applies funding. See [payment webhook](#payment-webhook) | FR-14       |
| `POST /v1/tasks/reconcile`                   | Scheduler, daily           | Compares the ledger with the provider's records and alerts on any difference                    | NFR-06      |

The reconcile task endpoint accepts only the scheduler's service identity. The admin audit log is specified in [Permissions](permissions.md). The #116 overview ships before that audit log is available. PostgreSQL runs unpaid expiry every minute through pg_cron. There is no close-review-windows endpoint: the pg_cron job `close-review-windows` runs `close_review_windows()` hourly at minute 17 and publishes lone reviews once their review window has ended (FR-19). [Deployment requirements](environments.md#scheduled-booking-release)

### Admin overview

`GET /v1/admin/overview` checks `can(me, 'admin.cases.view', {})` before reading either queue.
It returns `401 unauthenticated` for a missing or invalid session and `403 forbidden` for
non-admin or suspended accounts. `503 admin_overview_unavailable` indicates that the
overview repository has not been configured.

A successful response is `200 OK` with `Cache-Control: no-store` and
`{ "queues": { "jobsInReview": 0, "openDisputes": 0, "pendingVerifications": 0 } }`, with integer counts for
jobs in `in_review`, disputes in `open` and ID documents in `pending`. The API reads under the caller's
existing PostgreSQL row-level policies. Staff with `admin.ledger.view` also receive
`paymentAlerts: { date, differenceCount, status }`. The date is the UTC period's
start date (`YYYY-MM-DD`). This field is `null` when the configured repository has no run and
omitted for other staff or when reconciliation storage is unavailable. They also receive
`failedPayments`, the number of payments in the [list of failed payments](#failed-payments-232-250)
that they may see. It is omitted for other staff or when that list is unavailable.

### Scheduled email outbox (#310)

`POST /v1/tasks/email-outbox` requires `Authorization: Bearer <TASKS_SECRET>`
and a valid `Idempotency-Key`. A successful request returns HTTP 200 with
`{ "sent": n, "failed": n }` for rows sent or marked terminally failed by
the drain. Pending retries are excluded from `failed`. The API replays a successful
result for the same key within the process and sets `Idempotency-Replayed: true`.
The response uses `Cache-Control: no-store`.

| Status | Code | When |
| --- | --- | --- |
| 401 | `unauthenticated` | Missing or invalid scheduler credential |
| 405 | `method_not_allowed` | The method is not POST |
| 422 | `validation_failed` | Missing or invalid idempotency key |
| 503 | `email_outbox_unavailable` | Scheduler secret or outbox is unconfigured |
| 500 | `internal_error` | The drain could not run |

[Scheduler setup](environments.md#event-email-delivery)

### Daily payment reconciliation (NFR-06, #121)

`POST /v1/tasks/reconcile` checks the scheduler identity using
`Authorization: Bearer <TASKS_SECRET>` and requires `Idempotency-Key`. It compares
the preceding full UTC day. With both `?from=&to=`, it accepts UTC dates
(`YYYY-MM-DD`) or ISO timestamps with an explicit offset. The interval includes
`from` and excludes `to`, and spans at most seven days. A retry uses the same key
and period. A fresh key recomputes and atomically replaces that period's result.

The check groups ledger holds, refunds and releases against provider charges,
refunds and payouts by booking reference, operation and currency. A refund or payout
counts on the day it was sent, because the provider has it on that day. While it is
not sent, it counts on the day of its ledger row, and that day's result keeps the
difference until the day is checked again (#431). A payment that could not fund a
booking counts as a charge on the day it came in, and its refund by the same rule
(#218). The check pairs equal whole-cent
amounts first. `checked` counts matched pairs, mismatched pairs and
unpaired records once each. The response is `{ status, checked, differences }`.
`ok` and `differences` return HTTP 200. An incomplete check returns HTTP 503, which
the scheduler can retry with the same key. It records `failed` with zero counts,
unless the period already has a complete result.
Missing or invalid credentials return `401 unauthenticated`. Missing task
configuration returns `503 reconciliation_unavailable`. Invalid periods or keys
return `422 validation_failed`, and a key reused across periods returns
`409 idempotency_conflict`. A result the API cannot persist returns
`500 internal_error`. [Scheduler setup](environments.md#scheduled-payment-reconciliation)

`GET /v1/admin/reconciliation/latest` checks `admin.ledger.view` and returns
`{ run, differences }` with `Cache-Control: no-store`. It selects the check with the
latest period end, then the latest finish time. `run` contains `date`, `periodFrom`,
`periodTo`, `status`, `checked` and `differenceCount`. Each difference has
`id`, `kind` (`missing_in_ledger`, `missing_at_provider` or `amount_mismatch`),
`reference`, `ledgerCents`, `providerCents` and `currency`. An absent amount is
`null`. Before the first check, the response is `{ "run": null, "differences": [] }`.
An invalid session returns `401 unauthenticated`, ineligible or suspended staff
return `403 forbidden`, and missing storage returns `503 reconciliation_unavailable`.

### Failed payments (#232, #250)

A refund or payout is failed once 8 tries did not go through, or at once if its amount is invalid. Nothing sends it by itself any more. The same goes for the refund of a payment that could not fund a booking (#218). Both routes return `Cache-Control: no-store`, and only active finance staff and super admins have access. Nobody sees or sends a payment of a booking to which they are a party.

- `GET /v1/admin/failed-payments` (`admin.ledger.view`) returns `{ "payments": [{ "kind", "id", "bookingId", "reference", "providerEventId", "jobTitle", "amountCents", "currency", "reason", "attempts", "errorCode", "failedAt" }] }`, oldest failure first. `kind` is `refund`, `payout` or `unmatched_charge`. For a refund or payout, `id`, `bookingId` and `reference` are the booking, and `providerEventId` and `reason` are `null`. For an unmatched charge, `id` is its own row, `reference` and `providerEventId` are what the provider sent, and `reason` is `unknown_booking`, `not_payable`, `amount_mismatch` or `duplicate_charge`. `bookingId` and `jobTitle` are `null` if the booking is unknown. Phone numbers in the job title are masked. `errorCode` is one of our own codes, never the provider's text.
- `POST /v1/admin/failed-payments/{kind}/{id}/retry` (`admin.payments.retry`) requires `Idempotency-Key` and takes no fields. It sets the payment back to pending with 0 attempts and the same amount and key, and writes an `audit_log` row (`refund.retry`, `payout.retry` or `unmatched_charge.retry`) in one transaction. It returns `200 { "queued": true }` and calls no provider: the sweep that runs every 60 seconds tries to send the money, in live mode only while `REFUNDS_LIVE` or `PAYOUTS_LIVE` is on. A payment of the caller's own booking is `403 forbidden`. An unknown kind, a malformed or unknown id is `404 not_found`. A payment that is not failed any more, for example because a colleague was faster, is `409 not_failed`.

`503 failed_payments_unavailable` means that the list has no storage configured.

### Admin ID verification (FR-02, #66)

All three routes call `can(me, 'admin.verifications.decide', {})` first and, for one document, again with `ownerId` set to the submitter, so staff cannot act on their own document (`403 forbidden`). They return `Cache-Control: no-store`. Unknown or malformed ids are `404 not_found`.

- `GET /v1/admin/verifications` returns `{ "verifications": [{ "id", "kind": "id_document", "userId", "firstName", "submittedAt" }] }`, pending only, oldest first, without the caller's own documents. Pending certificates appear in the same list with `"kind": "certificate"`, `requirementName` and `categoryName` (#72).
- `GET /v1/admin/verifications/{id}/image` returns `{ "url", "expiresAt" }`, a signed read link valid for `VERIFICATION_IMAGE_LINK_SECONDS` (300). The storage path and the link are never logged or put in an error.
- `POST /v1/admin/verifications/{id}/decision` takes `{ "decision": "approve" | "reject", "reason"? }` and requires an `Idempotency-Key`. A rejection needs a reason of 1 to 500 characters. One transaction updates the document, sets `users.id_verified` on approval, writes an `audit_log` row (`id_document.approve` or `id_document.reject`, the reason only in `details`) and notifies the owner. It returns `200 { "verification": { "id", "status" } }`, or `409 already_decided` if the document is no longer pending. `422 validation_failed` names the bad field.

### Admin certificate decision (FR-04, #72)

`GET /v1/admin/certificates/{id}/image` and `POST /v1/admin/certificates/{id}/decision` work like the ID document routes above, under `admin.certificates.decide`, with the same 300-second link, body, `Idempotency-Key`, own-record refusal (`403 forbidden`), same-decider replay and `409 already_decided`. The ids are certificate ids: an ID document id on this path is `404 not_found`. One transaction updates the certificate, writes an `audit_log` row (`certificate.approve` or `certificate.reject`) and notifies the worker (`certificate_approved` or `certificate_rejected`, path `/certificates`). The overview's `pendingVerifications` counts pending ID documents plus pending certificates.

### Admin jobs in review (FR-23, #117)

All three routes call `can(me, 'admin.jobs.decide', {})` first and, for one job, again with `ownerId` set to the job's client, so staff cannot view or decide a job they posted (`403 forbidden`). They return `Cache-Control: no-store`. Unknown or malformed ids are `404 not_found`.

- `GET /v1/admin/jobs/in-review` returns `{ "jobs": [{ "id", "title", "description", "categoryName", "startsAt", "priceCents", "currency", "area", "clientFirstName", "createdAt" }] }`, jobs in `in_review` only, oldest first, without the caller's own posts. The full address is never returned.
- `GET /v1/admin/jobs/{id}` shows one job in any status as `{ "job": { ... } }`, with the same job fields as the queue plus `status` and `hasLiveBooking`. The latter is true when the job has a booking in a status other than `cancelled` or `refunded`. The full address is never returned.
- `POST /v1/admin/jobs/{id}/decision` takes `{ "decision": "release" | "remove", "reason"?, "expectedStatus"? }` and requires an `Idempotency-Key`. Removal needs a reason of 1 to 500 characters; release takes none. One transaction sets the status (`release` makes the job `open` and so visible to workers, `remove` makes it `cancelled`), writes an `audit_log` row (`job.release` or `job.remove`, the reason only in `details`) and notifies the client (`job_released` or `job_removed`, path `/jobs/{id}`). It returns `{ "job": { "id", "status" } }`. Releasing a held job whose start time has passed is `409 job_expired` (removing it is still allowed). Without `expectedStatus`, a job that is not held returns `409 already_decided`. Only removal accepts `expectedStatus`, and the only accepted value is `"open"`. An invalid value or use on release returns `422 validation_failed` for `expectedStatus`. With `expectedStatus: "open"`, the job must be open and have no live booking, otherwise the response is `409 job_not_open` with “This job is not open, or it has a live booking.” The same decider repeating a successful decision gets the same `200` in either removal form, including on a new key.

### Admin reports queue (FR-20, #111)

Both routes call `can(me, 'admin.reports.decide', {})` first (moderator and super admin) and return `Cache-Control: no-store`. Unknown or malformed ids are `404 not_found`.

- `GET /v1/admin/reports` returns `{ "reports": [{ "id", "reason", "details", "reporterFirstName", "target", "openForTarget", "createdAt" }] }`: open reports, oldest first, at most 100 at a time, without those the caller filed or that are about the caller or the caller's own job. `target` is `{ "type": "user", "id", "firstName" }` or `{ "type": "job", "id", "title" }`. `openForTarget` counts every open report about the same user or job. Nothing else about the people leaves the database.
- `POST /v1/admin/reports/{id}/decision` takes `{ "decision": "action" | "dismiss", "note"? }` and requires an `Idempotency-Key`. The note is optional, trimmed, 1 to 500 characters, and is kept on the report and in the audit entry. One call to `public.decide_report()` sets the status (`actioned` or `dismissed`), `decided_by` and `decided_at`, and writes the `audit_log` row (`report.action` or `report.dismiss`, target type `report`). It returns `{ "report": { "id", "status" } }`. A report the caller filed, or about the caller or the caller's job, is `403 forbidden`. A report that is not open is `409 already_decided`, except that the same decider repeating the same outcome gets the same `200`, so a retry on another instance succeeds. Deciding a report never suspends anyone, removes a job or sends a notice.

### Admin disputes (FR-18, #106)

All three routes call `can(me, 'admin.disputes.resolve', {})` before accessing the case and return `Cache-Control: no-store`. Only active finance staff and super admins have access. The list omits the caller's own bookings. Detail and resolution refuse either booking party with `403 forbidden`. Missing or malformed IDs return `404 not_found`.

- `GET /v1/admin/disputes` returns `{ "disputes": [{ "id", "title", "createdAt" }] }`, open only, oldest first with ID as the tie-breaker.
- `GET /v1/admin/disputes/{id}` returns `{ "dispute": { "id", "createdAt", "reason", "booking", "evidence", "messages", "ledger", "resolution" } }`. The booking includes its status, money, dates, job title and both parties' first names. Evidence links expire after `PROFILE_PHOTO_READ_TTL_SECONDS`. Chat is read-only and scoped to the booked application. Account contact fields and storage keys are excluded, and phone-like text in the reason, title and chat is masked. Resolution is null while open.
- `POST /v1/admin/disputes/{id}/resolve` requires `Idempotency-Key` and takes `{ "decision": "release" | "refund" | "split", "workerCents"? }`. Only split accepts `workerCents`, a whole number from 1 through price minus 1. Success is `200` with `{ "resolution": { "id", "status", "decision", "bookingStatus", "clientRefundCents", "workerPayoutCents", "platformFeeCents", "currency" } }`. The result records the settlement decision and any queued money movement. The same decider repeating the same outcome and worker amount receives the saved result. A changed request under the same key is `409 idempotency_conflict`. Another decision after settlement is `409 already_resolved`. A booking outside `disputed` is `409 invalid_state`. Invalid input is `422 validation_failed`.

### Admin audit log and admin levels (FR-23, NFR-08, #120)

All three routes return `Cache-Control: no-store`, call `can()` first and answer `403 forbidden` to anyone but a super admin.

- `GET /v1/admin/audit-log` (`admin.audit.view`) returns `{ "entries": [...], "nextCursor": string | null }`, newest first, 50 per page, ordered by time then id. Pass `cursor` (the previous `nextCursor`, otherwise `422`) for the next page and `targetType` (lowercase letters and underscores) to filter; `booking` selects the money movements. An entry is either `{ "kind": "admin", "id", "action", "actorFirstName", "targetType", "targetId", "details", "createdAt" }` or `{ "kind": "money", "id", "type", "amountCents", "currency", "bookingId", "createdAt" }`. Money entries are read from the ledger through the caller's own row-level security. Exporting the log is out of scope.
- `GET /v1/admin/staff` (`admin.levels.assign`) returns `{ "staff": [{ "id", "firstName", "level" }] }` for every user with an admin level.
- `PUT /v1/admin/users/{id}/admin-level` (`admin.levels.assign`) takes `{ "level": "support" | "moderator" | "finance" | "super_admin" | null }` (`null` removes access) and requires an `Idempotency-Key`. It returns `{ "user": { "id", "level" } }`. `404 not_found` for an unknown id, `409 not_staff_account` for a client or worker, `403 forbidden` for the caller's own row. The level change and its `admin_level.set` audit row (`details` `{ "from", "to" }`) happen in one transaction in `public.set_admin_level()`; setting the level a user already has changes and records nothing.

### Admin categories (FR-23, #119)

All five routes return `Cache-Control: no-store`, call `can(me, 'admin.categories.manage', {})` first (super admin only, `403 forbidden` for everyone else) and require an `Idempotency-Key` on writes (`422 validation_failed` with `field: "idempotency_key"` without one). Categories and requirements are never deleted: set `isActive` to false and the category leaves Post a job and Add a category (`GET /v1/categories`, now also `Cache-Control: no-store`), and a requirement stops being asked for. Per-area categories are out of scope.

- `GET /v1/admin/categories` returns `{ "categories": [{ "id", "name", "needsReview", "isActive", "requirements": [{ "id", "name", "isActive" }] }] }`: every category, active or not, by name, with every requirement, by name.
- `POST /v1/admin/categories` and `PUT /v1/admin/categories/{id}` take `{ "name", "needsReview", "isActive" }` (all required, no other keys; the name is trimmed to 2 to 60 characters) and return `201` or `200` with `{ "category": { "id", "name", "needsReview", "isActive" } }`. `409 name_taken` when another category has the name, ignoring capitals. `404 not_found` for an unknown id.
- `POST /v1/admin/categories/{id}/requirements` and `PUT /v1/admin/categories/{id}/requirements/{requirementId}` take `{ "name", "isActive" }` (name 2 to 80 characters) and return `201` or `200` with `{ "requirement": { "id", "name", "isActive" } }`. `404 not_found` for an unknown category, or a requirement that belongs to another category.

Each write runs in one `security definer` function (`public.save_category`, `public.save_category_requirement`) that checks the caller is an active super admin, locks the row, and writes the audit row in the same transaction. The actions are `category.create`, `category.update`, `category_requirement.create` and `category_requirement.update`, with `details` `{ "to": {...} }` on create and `{ "from": {...}, "to": {...} }` of only the changed fields on update. A save that changes nothing records nothing.

### Admin users: search, history, suspend (FR-23, #118)

All three routes return `Cache-Control: no-store` and call `can()` first (`403 forbidden` otherwise).

- `GET /v1/admin/users?q=` (`admin.users.view`, every admin level) returns `{ "users": [{ "id", "firstName", "lastInitial", "maskedPhone", "roles", "adminLevel", "suspended" }] }`, at most 20. `q` is an exact E.164 phone number, or a name prefix of at least two characters matched against first name and surname. Anything shorter is `422 validation_failed` with `field: "q"`. The phone is always masked (`+27 ••• ••• 1234`) and the surname is one letter.
- `GET /v1/admin/users/{id}` (`admin.users.view`) returns `{ "user": { ...summary, "userLevel", "idVerified", "suspendedAt", "createdAt", "history": { "jobsPosted", "bookingsAsClient", "bookingsAsWorker", "completedBookings", "openDisputes", "reportsAgainst" } } }`. The counts come from `public.admin_user_history()`. Never returned: date of birth, ID documents, storage paths, bank or payout details. Unknown or malformed ids are `404 not_found`.
- `POST /v1/admin/users/{id}/suspend` (`admin.users.suspend`: moderator and super admin) takes `{ "suspend": boolean, "reason"? }` (reason 1 to 500 characters when sent) and requires an `Idempotency-Key`. It returns `{ "user": { "id", "suspended" } }`. `403 forbidden` for the caller's own row, and for a staff target unless the caller is a super admin. `404 not_found` for an unknown id. The change and its `user.suspend` or `user.restore` audit row (`details` `{ "reason" }`) happen in one transaction in `public.set_user_suspended()`. Suspending a suspended account, or restoring an active one, changes and records nothing.

**Suspended accounts.** `signedIn` in `apps/api/src/accounts/routes.ts` refuses a suspended user on every authenticated route with `403 account_suspended`. Only `GET /v1/me` (so the app can say why) and `DELETE /v1/me/devices/{token}` (so signing out still removes the phone) are exempt. The user is refused until a moderator or super admin restores the account. Until then, workers cannot see or apply to the user's open jobs, because the policy `jobs_api_select` leaves them out (#351). Neither a suspension nor a restoration adds a notice to the user's list. Both send an email, without the reason, if the user has a verified address (#310).

### Payment webhook

`POST /v1/webhooks/payments` authenticates the provider by verifying the signature
against the original body bytes and request headers. It has no end-user token
or `can(...)` check. The API does not log the body or headers.

A verified `CHARGE_SUCCEEDED` funds an awaiting-payment booking when its
reference identifies the booking and its amount equals the booking price plus
fee in the booking currency. One transaction inserts the hold, sets the
booking to `funded` with `funded_at`, marks the selected application `hired`, and
sets the job to `filled`. Other pending applications stay pending.

A verified charge that cannot fund a booking (unknown booking, booking that does
not await payment, other amount or currency, second charge) changes no booking.
It is saved in `unmatched_charges` with that reason and raises one alarm. The
refund sweep pays it back in full (#218).

The API returns HTTP 200 with an empty body once the result is saved, also for
repeated and failed charges. Providers can retry without an `Idempotency-Key`,
because `provider_event_id`, the ID of the charge, is unique in the ledger and in
`unmatched_charges`. A known ID with another reference, amount or currency raises
an alarm each time and changes nothing. A verified `CHARGE_FAILED` is
acknowledged without changing records.

Errors use the `{ "error": { "code": "...", "message": "..." } }` shape.

| Status | Code                           | When it happens                                                     |
| ------ | ------------------------------ | ------------------------------------------------------------------- |
| 400    | `invalid_payment_webhook`      | The signature is missing or invalid, or the event is malformed      |
| 405    | `method_not_allowed`           | The method is unsupported. The response includes `Allow: POST`      |
| 413    | `payload_too_large`            | The request body exceeds 1 MiB (1,048,576 bytes)                    |
| 500    | `internal_error`               | Verification or saving fails unexpectedly. The provider can retry.  |
| 503    | `payment_provider_unavailable` | The payment provider or system database is unconfigured             |

## Roles and permissions

These endpoints let users see and update their own account and let admins manage accounts and each other's levels.

| Endpoint                               | Who                                                        | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Requirement   |
| -------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `GET /v1/me`                           | Any signed-in user                                         | Returns the user's types, level, admin level and every permission they hold. The app uses it to decide what to show. Accounts that can manage their own settings also receive the S-16 preferences                                                                                                                                                                                                                                                                                                                                                                                                                                                               | FR-01         |
| `POST /v1/me/email` | Own account | Saves the email and requests a code (S-05a) | FR-01 |
| `POST /v1/me/email/verify` | Own account | Confirms the saved email (S-05a) | FR-01 |
| `POST /v1/me/phone` | Own account | Sends a phone PIN | FR-01 |
| `POST /v1/me/phone/verify` | Own account | Verifies the PIN and links the phone | FR-01 |
| `POST /v1/me/roles`                    | Any signed-in user with no type yet, then client or worker | Sets the user's types. Body `{ "types": ["client"] }`, `["worker"]` or both. At least one is required. Returns the same account fields as `GET /v1/me` except `first_name`, `surname`, `photo_url`, `email` and `email_verified`. A suspended user cannot change types                                                                                                                                                                                                                                                                                                                                                  | FR-01         |
| `PATCH /v1/me`                         | Any signed-in user, a user with no type yet included       | Saves basic details (S-05). Body `{ "first_name": "Thandi", "surname": "Nkosi", "date_of_birth": "2000-05-17" }`. Names are trimmed, 1 to 60 characters. The date is `YYYY-MM-DD`, real, not in the future, and at least `MIN_AGE_YEARS` (18, provisional) in whole years on the server's UTC date. Once the details are saved, `date_of_birth` can be left out to change the names only (#372). Accepts `Idempotency-Key`: the same key and body returns the first response again, the same key with other details is `409 idempotency_conflict`. Returns the same account fields as `GET /v1/me` except `first_name`, `surname`, `photo_url`, `email` and `email_verified`. A suspended user cannot change details | FR-02         |
| `PUT /v1/me/photo`                     | Client or worker, including a user with no type yet        | Uploads or replaces the caller's profile photo on S-05                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | FR-02, NFR-02 |
| `GET /v1/me/id-document` | `account.verify_id` | Reads the caller's latest ID submission status (S-06) | FR-02 |
| `PUT /v1/me/id-document` | Client or worker with permission to submit | Submits an ID photo for review (S-06) | FR-02 |
| `GET /v1/admin/users/{id}`             | Support and above                                          | Returns a user's account, level and history                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | FR-23         |
| `PUT /v1/admin/users/{id}/admin-level` | Super admin                                                | Grants, changes or removes an admin level                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | FR-23         |
| `GET /v1/admin/reports`                | Moderator                                                  | Lists open reports, oldest first, with their targets and counts (A-06)
| `POST /v1/admin/reports/{id}/decision` | Moderator                                                  | Acts on a report or dismisses it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | FR-20         |
| `GET /v1/admin/support-requests` | Support and above | Lists support requests, open first (A-09) | FR-20 |
| `POST /v1/admin/support-requests/{id}/close` | Support and above | Closes a support request | FR-20 |
| `GET /v1/admin/audit-log`              | Super admin                                                | Returns admin actions and money movements in order                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | NFR-08        |
| `GET /v1/admin/staff` | Super admin | Lists the users who have an admin level | FR-23 |
| `GET /v1/admin/categories` | Super admin | Lists every category with its requirements | FR-23 |
| `POST /v1/admin/categories` | Super admin | Creates a category | FR-23 |
| `POST /v1/admin/categories/{id}/requirements` | Super admin | Adds a requirement to a category | FR-23 |
| `PUT /v1/admin/categories/{id}/requirements/{requirementId}` | Super admin | Edits or deactivates a requirement | FR-23 |

**What a verified user who is both client and worker gets back.** The permission list is shortened here.

```json
GET /v1/me

200 OK
{
  "id": "9f3c...",
  "types": ["client", "worker"],
  "level": 2,
  "admin_level": null,
  "suspended": false,
  "details_complete": true,
  "first_name": "Thandi",
  "surname": "Nkosi",
  "photo_url": null,
  "email": "fixture@example.net",
  "email_verified": true,
  "permissions": {
    "jobs.post": "own",
    "bookings.hire": "own",
    "applications.create": "yes",
    "payouts.receive": "no"
  }
}
```

The app hides what this list refuses, but the API checks again on every request.

`permissions` lists every permission in the matrix with `yes`, `own` or `no`. A suspended account is shown with `own` on read-only permissions and `no` on everything else. `details_complete` is `true` once S-05 is saved. The signed-in user’s `first_name` is included for the application preview and is null before basic details are saved. `surname` is there so that S-05 can show what is saved (#372). Only `GET /v1/me` returns it, to its owner: no other answer has it, and the apps leave it out of their offline copy. The payout token and date of birth are never returned.

`photo_url` is a signed read URL valid for 10 minutes, or `null` when no photo is saved, storage is unconfigured or the link cannot be signed (the rest of the response is still returned). The API keeps `photo_path` private. The response includes `Cache-Control: no-store`.

| Status | Code                | When                                                                                          |
| ------ | ------------------- | --------------------------------------------------------------------------------------------- |
| 401    | `unauthenticated`   | No token, a bad or expired token, no sign-in provider configured, or no account for the token |
| 403    | `permission_denied` | The account may not read itself. `details` names the permission and the level required        |
| 503    | `users_unavailable` | The API has no account store configured                                                       |

#### Account email (S-05a)

`GET /v1/me` includes the caller's `phone`, `email` and `pendingEmail`
as nullable fields, and `email_verified` describes the active address.
These fields are private to the account.

`POST /v1/me/email` takes `{ "email": "fixture@example.net" }`. If there is
already a verified address, the API sends the code to the new address and
sets `pendingEmail`. The active address can still sign in while the change is
pending. Otherwise the API saves the address as unverified and sends the code.
`POST /v1/me/email/verify` takes a six-digit string in `pin`. Confirmation
verifies the saved address or promotes the pending address and clears it.
Both writes check `account.manage` on the caller's account and require
`Idempotency-Key`. Success returns `200` with the `GET /v1/me` response.
The same key and input replay a successful response. A different input using
a key from a successful write returns `409 idempotency_conflict`. Failed
requests can be retried with the same key.

Codes are scoped to the user and address. Each code is valid for 10 minutes
from sending. A new code replaces the old one, and confirmation consumes
that send. Any API instance with the shared secret and database can verify
the code. The database shares the resend wait and wrong-code cap across
instances. Resends keep the wrong-code count for the send’s 10-minute window.

| Status | Code | When |
| --- | --- | --- |
| 401 | `invalid_pin` | The code is wrong, invalid or stale |
| 409 | `email_taken` | Verification only. Another account already verified the address |
| 422 | `validation_failed` | `details.field` identifies an invalid `email` or `idempotency_key`. The email must be one bare ASCII mailbox: no display name, comment, list or group |
| 429 | `rate_limited` | A resend is too soon, the attempt limit was reached (`details.reason` is `new_pin_required`, see [Sign-in](#sign-in)), or the connection used its code limit (`too_many_codes`, see [Sign-in](#sign-in)) |
| 503 | `email_unavailable` | Email verification is unconfigured, or SMTP delivery failed |

#### Account phone

`POST /v1/me/phone` takes `{ "phone": "+27821234567", "channel": "sms" }` and returns
`202` with an empty body. `POST /v1/me/phone/verify` takes the same phone
and a six-digit `pin`, then returns `200` with the `GET /v1/me` response.
Both check `account.phone` on the caller's own account and require
`Idempotency-Key`. Sending a code is subject to the code limits in [Sign-in](#sign-in) (`429` with `too_many_codes` or `sms_paused`). The optional `channel` and its validation follow [Sign-in](#sign-in). A caller who already has a phone receives `409 phone_exists` before delivery. A phone linked to another
account returns `409 phone_taken` only after a correct PIN. Retry a lost verification reply with the same key and code. The resend wait applies to both the
destination phone and the caller's account. A `429` caused by the account
wait sends nothing, so the add-phone screen stays on number entry unless that
number was just sent a PIN. Clients keep one `Idempotency-Key` while the
identity and code are unchanged (`keyPerRequest` in `packages/api-client`). The same
code lifetime, single-use rule, wrong-PIN limit and `503 sign_in_unavailable` behavior as [Sign-in](#sign-in) apply. An unavailable shared attempt store also returns `503 sign_in_unavailable`.

#### Account settings (S-16)

For an account that can manage its own settings, `GET /v1/me` includes
`settings: { language, notifications }`. The notification map includes every
kind in `NOTIFICATION_KINDS` and defaults each missing choice to `true`. The
`payment` and `cancellation` choices always return `true`.
The current language default is `en`. The optional `policy_urls` map includes
configured `terms`, `privacy` and `cancellation` destinations. The same accounts
get `social_providers`: `["google"]` when Google is on the account, else `[]`
(#165).

Send `PATCH /v1/me` with `Idempotency-Key` (1–255 characters) and a non-empty
settings change, for example `{"settings":{"notifications":{"message":false}}}`.
The API merges the supplied choices and returns the effective settings with the
account response. A settings change can be sent with the complete S-05 details
payload in one transaction. Language codes come from the i18n catalogue, and
notification kinds accept JSON booleans. Setting `payment` or `cancellation`
to `false` returns 422 `validation_failed` with `details.field` set to
`settings.notifications`. Successful replays use the existing per-process
replay store and return the original response.

`PATCH /v1/me` errors:

| Status | Code                   | When                                                                                                                                                                   |
| ------ | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401    | `unauthenticated`      | As for `GET /v1/me`                                                                                                                                                    |
| 403    | `permission_denied`    | An admin-only account. `details` names `account.manage`                                                                                                                |
| 409    | `idempotency_conflict` | The key was used with different details or settings                                                                                                                                |
| 422    | `validation_failed`    | `details.field` identifies invalid account details, settings or the settings idempotency key. An under-age date adds `details.reason: "under_minimum_age"`. The body never repeats what was submitted |

A user who has not chosen a type yet gets `200` with `types: []`, and the app shows S-04. An admin-only account gets `200` with its `admin_level` and `no` on every app permission. A suspended user still gets `200` from `GET /v1/me` with `suspended: true`, so the app can show "Your account is suspended". Every other signed-in route refuses a suspended user with `403 account_suspended` (see Admin users above), except removing their own push device.

### Account deletion (NFR-07, S-16)

`POST /v1/me/delete` checks `account.manage` on the caller's own active
account. Send `Idempotency-Key` and `{ "confirm": true }`. `200 { "deleted":
true }` means erasure and private-storage verification finished. All responses
are `Cache-Control: no-store`.

| Status | Code | When |
| --- | --- | --- |
| 401 | `unauthenticated` | The bearer cannot start or resume this request. |
| 403 | `permission_denied` | The caller cannot manage their own account. |
| 409 | `account_deletion_bookings_open` | A booking is active, or a payout, a refund or a late payment of the client still needs settlement. The account and sessions remain active. |
| 422 | `validation_failed` | `details.field` identifies `confirm` or `idempotency_key`. |
| 503 | `account_deletion_unavailable` | An account store or private-storage adapter is unavailable. Retry with the original key if one is already in use. |
| 503 | `account_deletion_cleanup_pending` | The profile and normal sign-in sessions are gone. Private object removal has yet to pass verification. |

During cleanup, retry the same request with the original bearer and key. That
pair can only resume account cleanup and replay the deletion result. The API
keeps completed receipts for one day. A new successful PIN can start a new
account. Previous sessions and replays from successful PIN verification never
attach to it. See [data retained after erasure](database.md#account-erasure).

### Profile photo

`PUT /v1/me/photo` requires the bearer token and `Idempotency-Key` (at most 255 characters, else `422 validation_failed`). Send up to
4 MiB (4,194,304 bytes) of raw image data. Set `Content-Type` to `image/jpeg`,
`image/png` or `image/webp` to match the file signature. The API checks
`account.manage` on the caller's own account before reading the body.

Success is `200 { "photo_url": "<signed read URL>" }` with
`Cache-Control: no-store`. Repeating the same key and bytes in the same API
process reuses the upload and returns a freshly signed URL with
`Idempotency-Replayed: true`. The replay record is lost on restart and is
local to each instance, as for job writes.

| Status | Code                     | When                                                                       |
| ------ | ------------------------ | -------------------------------------------------------------------------- |
| 401    | `unauthenticated`        | As for `GET /v1/me`                                                        |
| 403    | `permission_denied`      | The caller cannot edit their own account                                   |
| 405    | `method_not_allowed`     | This endpoint uses PUT                                                     |
| 409    | `idempotency_conflict`   | This key already uploaded a different photo                                |
| 413    | `payload_too_large`      | The image exceeds 4 MiB                                                    |
| 415    | `unsupported_media_type` | The file is unreadable, unsupported or disagrees with `Content-Type`       |
| 422    | `validation_failed`      | The retry key is missing or empty, with `details.field: "idempotency_key"` |
| 503    | `storage_unavailable`    | The API has no storage adapter configured                                  |

### ID document (FR-02, S-06)

Both methods require a bearer session and return `Cache-Control: no-store`.

- `GET /v1/me/id-document` checks `account.verify_id`. Returns `200 { "idDocument": null }` or the caller's latest submission with `status` (`pending`, `approved` or `rejected`), `submittedAt` (UTC timestamp) and `rejectionReason` (null except when rejected).
- `PUT /v1/me/id-document` checks `account.verify_id` and requires an `Idempotency-Key` of at most 255 characters. Send JPEG, PNG or WebP bytes matched by `Content-Type`, up to 4 MiB. Returns `201` with the same fields and a pending status. Retrying the same key and bytes in the same API process replays the result. The pending row also prevents a second upload across API instances.
- A new upload returns `409 already_verified` for a verified account or `409 id_document_pending` when a submission is awaiting review. Other errors are `409 idempotency_conflict` for a reused key with different bytes, `413 payload_too_large`, `415 unsupported_media_type`, `422 validation_failed` for an invalid key, and `503 storage_unavailable` or `id_documents_unavailable` when a dependency is missing.
- ID document responses contain status metadata only. The API keeps raw image bytes and object paths out of logs and never issues a read link to the submitter.

### Push devices (FR-22)

All three mutations require a bearer session and an `Idempotency-Key`. A retry with the same key and request replays the result in the same API instance. Reusing the key with different input returns `409 idempotency_conflict`.

- `PUT /v1/me/devices` accepts `{"token":"ExpoPushToken[…]","platform":"android"}` and returns `204`. The token prefix can also be `ExponentPushToken`, the total length is at most 200 characters, and the platform is `android` or `ios`. Registering again refreshes the row. A token claimed by a new account moves to that account in the same transaction. The phone gets notices only while the session that registered it lasts (a test sign-in has none and does not end).
- `DELETE /v1/me/devices/{token}` takes a URL-encoded token and returns `204` even if the caller has no matching row. A suspended caller can remove their own device.
- `POST /v1/me/devices/test` sends **Jeeker test notification** and returns `200 {"sent": n}`, where `n` counts the caller's devices accepted by the adapter. A count of zero can mean no registered devices or no accepted sends. Physical delivery is checked on the phone. A new attempt within 60 seconds, counted for all API processes, returns `429 rate_limited` with `Retry-After` and `details.retry_after_seconds`.

Missing keys, invalid tokens and unsupported platforms return `422 validation_failed`. A suspended caller gets `403 account_suspended` for registration and test sends. The API returns `503 devices_unavailable` when the device repository is unavailable.

### Notifications (FR-22)

Both routes need a bearer session, check `account.manage` on the caller's own account and return private responses (`Cache-Control: no-store`). A user sees and marks only their own notifications.

- `GET /v1/notifications?before=<cursor>` returns `200 { notifications: [{ id, kind, path, params, read_at, created_at }], unread, next_cursor }`, newest first, 30 per page. `kind` is `application`, `hire`, `payment`, `message` or `cancellation`. `path` is the app route a tap opens: `/jobs/{id}/applicants`, `/bookings/{id}` or `/chats/{applicationId}`. `params.job_title` fills the text. `unread` counts every unread notification, not just the page. `next_cursor` is null on the last page. Pass it back as `before`. A malformed cursor returns `422 validation_failed`.
- `POST /v1/notifications/read` takes `{ "ids": [...] }` (1 to 100 IDs) or `{ "all": true }`, requires an `Idempotency-Key` and returns `204`. IDs that are not the caller's are ignored. Within the same API process, retrying a successful request with the same key and body replays the `204` response. A replay of `{ "all": true }` leaves new notifications unread. A suspended caller can read the list but gets `403 permission_denied` on this write.

Events write the notification in their own transaction. After commit, the API awaits the push attempt before responding. A failed push never fails the event. The push carries `data.path` and uses localized text that omits chat message content. A new application tells the job's client, a hire tells the worker, a payment confirmed from the verified provider message tells both, and a chat message tells the other party. An unread chat notification suppresses another one for the same thread. An unavailable repository returns `503 notifications_unavailable`.

## Access by endpoint

User endpoints check the permission shown below. The Permissions tab says which type and level holds it, and "own" there means the API also checks that the record belongs to the caller. Health and sign-in are public. The scheduler and payment webhook authenticate separately.

| Endpoint                                     | User type                                                            | Minimum level    | Permission                                                                                                                            |
| -------------------------------------------- | -------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health` | Public | None | None |
| `POST /v1/auth/pin` | Public | None | `auth.sign_in` for the visitor |
| `POST /v1/auth/session` | Public | None | `auth.sign_in` for the visitor |
| `GET /v1/auth/social` | Public | None | `auth.sign_in` for the visitor |
| `POST /v1/auth/social/google/start` | Public | None | `auth.sign_in` for the visitor |
| `GET /v1/auth/social/google/callback` | Public | None | `auth.sign_in` for the visitor |
| `GET /v1/auth/social/google/nonce` | Public | None | `auth.sign_in` for the visitor |
| `POST /v1/auth/social/google/token` | Public | None | `auth.sign_in` for the visitor |
| `POST /v1/auth/social/session` | Public | None | `auth.sign_in` for the visitor |
| `POST /v1/me/social` | Active signed-in app account | 1 Registered | `account.manage` on the caller's own account |
| `DELETE /v1/me/social/google` | Active signed-in app account | 1 Registered | `account.manage` on the caller's own account |
| `PUT /v1/me/devices` | Active signed-in user | 1 Registered | `account.manage` on the caller's account |
| `DELETE /v1/me/devices/{token}` | Signed-in user, including a suspended user | 1 Registered | `account.manage` with own-device removal access |
| `POST /v1/me/devices/test` | Active signed-in user | 1 Registered | `account.manage` on the caller's account |
| `GET /v1/notifications` | Signed-in user, not a suspended one | 1 Registered | `account.manage` with own-account read access |
| `POST /v1/notifications/read` | Active signed-in user | 1 Registered | `account.manage` on the caller's account |
| `GET /v1/categories`                         | Any signed-in user                                                   | 1 Registered     | `account.manage` (read) on the caller's own account, as for `GET /v1/me`. No matrix row of its own                                    |
| `GET /v1/me/offerings`                       | Worker                                                               | 1 Registered     | `offerings.manage` (read) on the caller's own offerings                                                                               |
| `PUT /v1/me/offerings/{categoryId}`          | Worker                                                               | 1 Registered     | `offerings.manage` on the caller's own offerings                                                                                      |
| `POST /v1/me/offerings/{categoryId}/media` | Worker | 1 Registered | `offerings.manage` on the caller's own offering |
| `DELETE /v1/me/offerings/{categoryId}/media/{mediaId}` | Worker | 1 Registered | `offerings.manage` on the caller's own offering |
| `GET /v1/me/certificates` | Worker | 1 Registered | `certificates.submit` (read) on the caller's own status |
| `PUT /v1/me/certificates/{requirementId}` | Worker | 1 Registered | `certificates.submit` on the caller's own certificate |
| `POST /v1/jobs`                              | Client                                                               | 2 Verified       | `jobs.post`                                                                                                                           |
| `GET /v1/jobs`                               | Client                                                               | 2 Verified       | `jobs.post`                                                                                                                           |
| `GET /v1/jobs/open` | Worker | 1 Registered | `jobs.browse` |
| `GET /v1/jobs/open/{id}` | Worker | 1 Registered | `jobs.browse` |
| `GET /v1/jobs/{id}`                          | Client                                                               | 2 Verified       | `jobs.post`                                                                                                                           |
| `PATCH /v1/jobs/{id}`                        | Client                                                               | 2 Verified       | `jobs.post`                                                                                                                           |
| `POST /v1/jobs/{id}/cancel`                  | Client                                                               | 2 Verified       | `jobs.post`                                                                                                                           |
| `POST /v1/jobs/{id}/applications`            | Worker                                                               | 2 Verified       | `applications.create`                                                                                                                 |
| `GET /v1/applications/mine` | Worker | 1 Registered | `applications.view` (read, own only) |
| `POST /v1/applications/{id}/withdraw`        | Worker                                                               | 2 Verified       | `applications.withdraw`                                                                                                               |
| `GET /v1/jobs/{id}/applicants`               | Client                                                               | 2 Verified       | `applicants.review`                                                                                                                   |
| `GET /v1/workers/{id}/profile`               | Any signed-in user                                                   | 1 Registered     | `profiles.view`                                                                                                                       |
| `POST /v1/applications/{id}/shortlist`       | Client                                                               | 2 Verified       | `applicants.review`                                                                                                                   |
| `POST /v1/applications/{id}/reject`          | Client                                                               | 2 Verified       | `applicants.review`                                                                                                                   |
| `POST /v1/applications/{id}/hire`            | Client                                                               | 2 Verified       | `bookings.hire`                                                                                                                       |
| `POST /v1/bookings/{id}/checkout`           | Client | 2 Verified | `bookings.hire` and booking ownership |
| `GET /v1/bookings`                      | Client or worker                                                     | 2 Verified       | `bookings.view`                                                                                                                       |
| `GET /v1/me/earnings` | Worker | 2 Verified | `bookings.view` (own records) |
| `GET /v1/me/payments` | Client | 2 Verified | `bookings.view` on the caller’s own payments |
| `GET /v1/me/payments/{id}/receipt` | Client | 2 Verified | `bookings.view` on the caller’s own receipt |
| `GET /v1/bookings/{id}`                      | Client or worker                                                     | 2 Verified       | `bookings.view`                                                                                                                       |
| `GET /v1/bookings/{id}/cancellation-quote`   | Client or worker                                                     | 2 Verified       | `bookings.cancel`                                                                                                                     |
| `POST /v1/bookings/{id}/cancel` | Client or worker | 2 Verified | `bookings.cancel` on the caller's own booking |
| `POST /v1/bookings/{id}/proof-photos`        | Worker | 2 Verified | `bookings.mark_done` and booking worker assignment |
| `POST /v1/bookings/{id}/mark-done`           | Worker                                                               | 2 Verified       | `bookings.mark_done`                                                                                                                  |
| `POST /v1/bookings/{id}/confirm`             | Client                                                               | 2 Verified       | `bookings.confirm`                                                                                                                    |
| `POST /v1/bookings/{id}/dispute`             | Client or worker                                                     | 2 Verified       | `disputes.raise`                                                                                                                      |
| `POST /v1/bookings/{id}/dispute-photos` | Client or worker | 2 Verified | `disputes.raise` |
| `POST /v1/bookings/{id}/review`              | Client or worker                                                     | 2 Verified       | `reviews.create`                                                                                                                      |
| `POST /v1/me/payout-account`                 | Worker                                                               | 2 Verified       | `payout_account.manage`                                                                                                               |
| `GET /v1/me/payout-account` | Worker | 2 Verified | `payout_account.manage` |
| `GET /v1/threads` | Client or worker | 2 Verified | `chat.use` on the caller's threads |
| `GET /v1/threads/{applicationId}/messages` | Client or worker | 2 Verified | `chat.use` and thread participation |
| `POST /v1/threads/{applicationId}/messages` | Client or worker | 2 Verified | `chat.use`, thread participation and a pending or hired application |
| `GET /v1/recommendations/jobs`               | Worker                                                               | 1 Registered     | `recommendations.view`                                                                                                                |
| `POST /v1/jobs/{id}/draft-note`              | Worker                                                               | 2 Verified       | `applications.create`                                                                                                                 |
| `POST /v1/reports` | Any active signed-in user | Signed in | `reports.create` |
| `POST /v1/support-requests` | Any active signed-in user | Signed in | `support.requests.create` |
| `GET /v1/support-requests/mine` | Any active signed-in user | Signed in | `support.requests.read` on the caller’s own requests |
| `GET /v1/admin/support-requests` | Admin | Support | `support.requests.manage` |
| `POST /v1/admin/support-requests/{id}/close` | Admin | Support | `support.requests.manage`, never on the staff member’s own request |
| `GET /v1/blocks/{userId}` | Any active signed-in user | Signed in | `users.block` on the caller’s blocks |
| `PUT /v1/blocks/{userId}` | Any active signed-in user | Signed in | `users.block` on the caller’s blocks |
| `DELETE /v1/blocks/{userId}` | Any active signed-in user | Signed in | `users.block` on the caller’s blocks |
| `GET /v1/me`                                 | Any signed-in user, admins and users with no type yet included       | 1 Registered     | `account.manage` for app users. An admin-only account is admitted by its admin level, and a user with no type reads their own account |
| `POST /v1/me/roles`                          | Client or worker. A user with no type yet may pick their first types | 1 Registered     | `roles.switch`                                                                                                                        |
| `PATCH /v1/me`                               | Client or worker, including a user with no type yet (S-05 details and S-16 settings) | 1 Registered     | `account.manage`                                                                                                                      |
| `POST /v1/me/email` | Active app account, including a user with no type yet | 1 Registered | `account.manage` on the caller's own account |
| `POST /v1/me/email/verify` | Active app account, including a user with no type yet | 1 Registered | `account.manage` on the caller's own account |
| `POST /v1/me/phone` | Active signed-in account | 1 Registered | `account.phone` on the caller's own account |
| `POST /v1/me/phone/verify` | Active signed-in account | 1 Registered | `account.phone` on the caller's own account |
| `POST /v1/me/delete` | Active app account, including a user with no type yet | 1 Registered | `account.manage` on the caller's own account, or a matching deletion receipt for retry |
| `PUT /v1/me/photo`                           | Client or worker. A user with no type yet may upload their photo     | 1 Registered     | `account.manage` on the caller's own account                                                                                          |
| `GET /v1/me/id-document` | Client or worker | 1 Registered | `account.verify_id` on the caller’s own submission |
| `PUT /v1/me/id-document` | Client or worker | 1 Registered | `account.verify_id` on the caller’s own submission |
| `GET /v1/admin/overview` | Admin | Support | `admin.cases.view` |
| `GET /v1/admin/users` | Admin | Support | `admin.users.view` |
| `GET /v1/admin/users/{id}`                   | Admin                                                                | Support          | `admin.users.view`                                                                                                                    |
| `PUT /v1/admin/users/{id}/admin-level`       | Admin                                                                | Super admin      | `admin.levels.assign`                                                                                                                 |
| `GET /v1/admin/reports` | Admin | Moderator | `admin.reports.decide` |
| `POST /v1/admin/reports/{id}/decision`       | Admin                                                                | Moderator        | `admin.reports.decide`                                                                                                                |
| `GET /v1/admin/audit-log`                    | Admin                                                                | Super admin      | `admin.audit.view`                                                                                                                    |
| `GET /v1/admin/staff` | Admin | Super admin | `admin.levels.assign` |
| `GET /v1/admin/categories` | Admin | Super admin | `admin.categories.manage` |
| `POST /v1/admin/categories` | Admin | Super admin | `admin.categories.manage` |
| `POST /v1/admin/categories/{id}/requirements` | Admin | Super admin | `admin.categories.manage` |
| `PUT /v1/admin/categories/{id}/requirements/{requirementId}` | Admin | Super admin | `admin.categories.manage` |
| `POST /v1/admin/verifications/{id}/decision` | Admin                                                                | Moderator        | `admin.verifications.decide`                                                                                                          |
| `GET /v1/admin/verifications` | Admin | Moderator or super admin | `admin.verifications.decide` |
| `GET /v1/admin/verifications/{id}/image` | Admin | Moderator or super admin | `admin.verifications.decide` |
| `GET /v1/admin/certificates/{id}/image` | Admin | Moderator or super admin | `admin.certificates.decide` |
| `POST /v1/admin/certificates/{id}/decision`  | Admin                                                                | Moderator        | `admin.certificates.decide`                                                                                                           |
| `GET /v1/admin/jobs/in-review` | Admin | Moderator | `admin.jobs.decide` |
| `GET /v1/admin/jobs/{id}` | Admin | Moderator | `admin.jobs.decide` |
| `POST /v1/admin/jobs/{id}/decision`          | Admin                                                                | Moderator        | `admin.jobs.decide`                                                                                                                   |
| `GET /v1/admin/disputes` | Admin | Finance, super admin | `admin.disputes.resolve` |
| `GET /v1/admin/disputes/{id}` | Admin | Finance, super admin | `admin.disputes.resolve` |
| `POST /v1/admin/disputes/{id}/resolve` | Admin | Finance, super admin | `admin.disputes.resolve` |
| `POST /v1/admin/users/{id}/suspend`          | Admin                                                                | Moderator        | `admin.users.suspend`                                                                                                                 |
| `PUT /v1/admin/categories/{id}`              | Admin                                                                | Super admin      | `admin.categories.manage`                                                                                                             |
| `POST /v1/webhooks/payments`                 | Payment provider                                                     | Valid signature  | None                                                                                                                                  |
| `GET /v1/admin/reconciliation/latest` | Admin | Finance, super admin | `admin.ledger.view` |
| `GET /v1/admin/failed-payments` | Admin | Finance, super admin | `admin.ledger.view` |
| `POST /v1/admin/failed-payments/{kind}/{id}/retry` | Admin | Finance, super admin | `admin.payments.retry` |
| `POST /v1/tasks/reconcile` | Scheduler | Service identity | `tasks.reconcile` |
| `POST /v1/tasks/email-outbox` | Scheduler | Service identity | `tasks.email_outbox` |

A super admin passes every admin check. The payout dispatcher has no HTTP endpoint. Test payouts use a fake destination. Worker payout-account onboarding (#100) saves the provider token, which the dispatcher does not use yet.

## Errors

The table lists common API error codes. For a 409, show the reason so the user can see what needs to change before trying again.

| Code                           | Status   | When it happens                                                                                                                    |
| ------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `unauthenticated`              | 401      | The token is missing or expired                                                                                                    |
| `forbidden`                    | 403      | The job, application or booking belongs to someone else                                                                            |
| `id_not_verified`              | 403      | The caller is at level 1 and would be allowed once ID verified. `details` carry `permission` and `level_required`. The app shows "Not allowed yet" and links to S-06 |
| `email_unverified` | 403 | The actor must verify their email, or the worker must verify before being hired when `details.party` is `worker` |
| `email_unavailable` | 503 | Email verification is unconfigured, or SMTP delivery failed |
| `email_taken` | 409 | Another account already verified the address |
| `phone_required` | 403 | Applying, hiring or checkout requires a phone. `details.party` is `worker` when the missing phone belongs to the worker on a hire or booking |
| `phone_exists` | 409 | The caller already has a linked phone, so no SMS is sent |
| `phone_taken` | 409 | After a correct PIN, the phone is already linked to another account |
| `blocked`                      | 409      | One of the two users has blocked the other                                                                                         |
| `account_suspended`            | 403      | The account is suspended                                                                                                           |
| `not_found`                    | 404      | The record does not exist, or the user may not see it                                                                              |
| `provider_unavailable` | 502 | The payment provider could not register the payout account. Nothing was stored |
| `validation_failed`            | 422      | A field is missing or invalid. `details` names the field                                                                           |
| `cannot_block_self` | 422 | The caller targeted their own account in a block request |
| `requirement_missing`          | 409      | The category needs a certificate the worker has not had approved                                                                   |
| `already_hired` | 409 | The application has already been hired |
| `not_pending` | 409 | The application was rejected or withdrawn, or closed with its job |
| `booking_pending` | 409 | The client has hired this application and payment is awaited |
| `already_applied`              | 409      | The worker has already applied to this job                                                                                         |
| `applications_closed`          | 409      | The job has reached its applicant limit, or has paused applications                                                                |
| `offering_missing`             | 409      | The worker has no active offering in the job category                                                                              |
| `job_not_open`                 | 409      | The job status or a live booking prevents the operation                                                                            |
| `invalid_state`                | 409      | The job, application or booking state prevents this action                                                                         |
| `payment_window_closed`        | 409      | The unpaid booking reached its payment deadline |
| `idempotency_conflict`         | 409      | The same retry key was sent with a different request                                                                               |
| `invalid_pin`                  | 401      | The one-time PIN is wrong or expired                                                                                               |
| `sign_in_unavailable`          | 503      | No sign-in provider is wired in this environment                                                                                   |
| `jobs_unavailable`             | 503      | No job store is wired in this environment                                                                                          |
| `bookings_unavailable`         | 503      | No booking store or payment provider is wired in this environment                                                                  |
| `payment_provider_unavailable` | 502, 503 | Checkout could not start (502), or the webhook is missing its provider or system database (503)                                    |
| `rate_limited`                 | 429      | Too many requests. `Retry-After` and `details.retry_after_seconds` give the delay in whole seconds. Code requests add `details.reason` `new_pin_required`, `too_many_codes` or `sms_paused`. The [limit on changes per account](#changes-per-account) adds `too_many_requests` |
| permission_denied              | 403      | The caller's type or level does not hold the permission the endpoint needs. The details name the permission and the level required |

Every refused `can()` goes through `sendDenied` in `apps/api/src/http.ts`. It answers `id_not_verified` when `denialReason` in `packages/shared` finds the user would pass at level 2, and `permission_denied` otherwise. A level-1 user opening a chat thread gets `id_not_verified` too, not `not_found`.

A failed card payment is not an API error. The provider's page shows it, and the booking lapses when its payment window ends.

**Not specified yet:** rescheduling a booking, hiring several workers on one job, instant booking and rehiring a past worker. Each needs its own endpoints, and rescheduling also needs two new booking columns.

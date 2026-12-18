# Plan: event emails through an outbox (#310)

Status: approved 2026-12-18

## Owner decisions (2026-12-18)

- One PR for all 13 events.
- The payment receipt goes to the client only.
- Emails follow the #159 Settings switches where a switch exists. Payment and cancellation stay always on, and kinds with no switch always send.
- Suspension and restore are emailed. This reverses #118's "a suspended user is sent no notice".
- The reporter gets a generic outcome email when staff close a report. It never includes the staff note or who or what was reported. This reverses "report decisions send no notice".
- The account-deleted confirmation is sent. The outbox keeps a copy of the verified address for that one email only, and wipes it once the email is sent or given up.

## What exists

- Hire, payment funded and cancellation already write a `public.notifications` row inside the event's transaction, via `insertNotice`. That runs in a savepoint, and `notice_enabled()` applies the #159 switches.
- The other events change table state inside a transaction or a security definer SQL function:
  - `bookings.status`
  - `payouts.status`
  - `booking_refunds`
  - `disputes`
  - `reports.status`
  - `users.suspended_at` and `users.erased_at`
- Background loops run in the container only (erasure, payouts, refunds, started from `server.ts`). Vercel, the test API, runs none of them.

## Approach

Database triggers write the outbox rows, so every code path is covered (API, SQL functions, admin console). Each row is in the event's own transaction, and hiring and money code are not touched.

### 1. Migration `create_email_outbox`

This is the only migration.

**Table `email_outbox`**

- `id`
- `user_id`: references users, on delete cascade
- `kind`: one of the #309 kinds except `email_code` and `info`
- `params`: jsonb, capped like `notifications`. It holds a job title, cents, currency or an outcome code, and never a free-text note.
- `to_email`: null except for `account_deleted`
- `dedupe_key`: unique, for example `payout_released:<booking>`, so a replayed event never sends twice
- `attempts`, `next_attempt_at`, `sent_at`, `failed_at`
- `last_error`: a short code, never an address
- `created_at`

**Triggers**

All are `security definer`. Each writes a row only when the recipient has a verified email and is not erased. The one exception is the deletion row, which uses the address captured on the erasing update.

| Event | Trigger on | Kind | Recipient |
| --- | --- | --- | --- |
| Hired (booking created) | insert into `notifications`, kind `hire` | `hired` | worker |
| Booking funded | insert into `notifications`, kind `payment` | `payment_received`, amount = price + fee | client only |
| Booking cancelled | insert into `notifications`, kind `cancellation` | `booking_cancelled` | the party who did not cancel |
| Marked done | `bookings.status` → `marked_done` | `job_marked_done` | client |
| Completed | `bookings.status` → completed state | `job_completed` | worker |
| Payout released | `payouts.status` → `sent` | `payout_released`, `amount_cents` | worker |
| Refund issued | `booking_refunds` → sent/succeeded state | `refund_issued` | client |
| Dispute opened | insert into `disputes` | `dispute_opened` | the party other than `raised_by` |
| Dispute decided | `disputes.decision` set | `dispute_decided`, outcome code `release`/`refund`/`split` | client and worker |
| Report closed | `reports.status` → `closed` or `actioned` | `report_outcome`, outcome code | reporter |
| Suspended | `users.suspended_at` null → set, while `erased_at` is null | `account_suspended` | the account |
| Restored | `users.suspended_at` set → null | `account_restored` | the account |
| Erased | `users.erased_at` null → set | `account_deleted`, `to_email` = the old verified address | the account |

- The first three hang off the notice, so the #159 switches and the cancelling party are already settled there.
- A trigger never raises. Any error is swallowed (`exception when others then` returning the row), so an email can never fail a hire, a payment or a moderation action.

**Grants and access**

- `jeeker_app`: no access.
- `jeeker_system`: select and update `email_outbox`, plus select `email_verified_at` on users.
- RLS is on. A pgTAP test covers the policy, and the table is added to the RLS coverage test.

### 2. Outcome copy

Outcome codes become text at send time, through new i18n strings:

- `emails.outcomes.dispute.{release,refund,split}`
- `emails.outcomes.report.{actioned,closed}`

`renderEmail` keeps its signature. The worker maps each code to its string first.

### 3. Worker `apps/api/src/email/outbox.ts`

- Claims up to 20 due rows with `FOR UPDATE SKIP LOCKED` on `systemDb`, and marks them as attempted before sending.
- Re-reads the address at send time. It must be verified and not erased; otherwise the row gets `failed_at` with code `no_address`. `account_deleted` uses `to_email`.
- Sends through the #309 adapter.
- On error it backs off 1, 5, 30 and 120 minutes, then sets `failed_at` after 5 attempts.
- `to_email` is nulled once the row is sent or failed.
- It runs every 30 s beside erasure, payouts and refunds, and is also kicked after commit wherever `emitNotices` runs. On Vercel, mail therefore goes out with the request; retries there wait for the next kick.
- Without an email adapter (no SMTP config), the worker does not start, and rows wait.

### 4. Tests

pgTAP:
- Each trigger maps its event to one row for the right recipient.
- No row for an unverified or erased user.
- No row when the event rolls back.
- A replay writes no second row.
- Erasure captures the address, and suspension caused by erasure sends no `account_suspended`.
- `jeeker_app` cannot touch the outbox.

Vitest:
- Claim and send.
- Retry, then give up.
- Two workers never send one row twice.
- An address that changes or loses verification after enqueue is re-checked.
- `to_email` is wiped.
- Outcome text is rendered.

### 5. Docs

- `docs/decisions.md`: new rows, covering the reversals of #115's "email out of scope", #118, and the report rule.
- `docs/business-decisions.md`
- `docs/database.md`
- `docs/pseudocode.md`, for the dispute and payout notices
- `docs/environments.md`: no new env vars; worker behaviour on Vercel
- `CHANGELOG.md`, `RELEASES.md`

## Size

About 300 lines of SQL, 180 of TypeScript, 40 of copy and 350 of tests. That is over the 400-line guideline, because the owner chose one PR.

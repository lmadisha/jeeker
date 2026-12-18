# Plan: send email (SMTP adapter, templates, real verification codes) — #309

Owner decisions, 2026-12-18: use SMTP with `nodemailer`, as the MaidServSA project does. Build the full template set (account, jobs and bookings, money, reports and disputes). Send only the email verification code in this issue. Sending on events is #310.

## Why

#306 added `POST /v1/me/email` and `POST /v1/me/email/verify`, but the code goes through `AuthAdapter.requestEmailPin`, which only the fake implements. Without an adapter the routes return `503 sign_in_unavailable`. The code check also requires the in-memory `nextPinAt` entry, so on a serverless deployment a verify request that lands on another instance fails.

## Design

1. **Adapter** `apps/api/src/adapters/email.ts`: `EmailAdapter { send(message: { to, subject, html, text }): Promise<void> }`.
   - `email.smtp.ts` builds a `nodemailer` transport from `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` and `EMAIL_FROM`. It sends both an HTML and a plain-text part.
   - `email.fake.ts` keeps sent messages in memory for tests and dev. It logs one fixed line with the template kind only: no address, no code, no body.
   - `createEmailAdapter(env)` returns the SMTP adapter when `EMAIL_PROVIDER=smtp` and every required SMTP variable is set. With `fake` it returns the fake, but never in `index.ts` or `vercel.ts`. Otherwise it returns `undefined`, which means `503`.
2. **Codes** `apps/api/src/email/codes.ts`: a 6-digit code, `HMAC-SHA256(EMAIL_CODE_SECRET, userId:email:window)` reduced mod 10^6 and zero-padded. The original design accepted the current and previous 10-minute windows. #307 supersedes that lifetime. Codes are valid for 10 minutes from sending, and a new code replaces the old one. See [the API contract](../api.md#account-email-s-05a) for current behavior. The check uses `timingSafeEqual`. No storage and no migration. The existing in-memory resend wait and wrong-code cap stay. `verifyEmail` no longer requires the `nextPinAt` entry, because the code itself proves it was issued. `dev.ts` may pass a fixed code (`DEV_SIGN_IN_PIN`) so local walk-throughs keep working.
3. **AccountService**: replace `requestEmailPin` and `verifyEmailPin` on `AuthAdapter` (and the fake) with an `EmailCodes` dependency (`send(userId, email)`, `check(userId, email, code)`). Email availability no longer depends on the sign-in provider. If email is unavailable the routes return `503 email_unavailable`, a new code documented in `docs/api.md` and mapped in both apps' `ScreenState`.
4. **Templates** `apps/api/src/email/`:
   - `layout.ts`: one inline-styled table layout, 600 px wide, colours from the `@jeeker/design-tokens` light theme, a hidden preheader, and a footer with the app name and `APP_PUBLIC_URL`. Every interpolated value is HTML-escaped.
   - `templates.ts`: `renderEmail(kind, params) → { subject, html, text }`. `kind` is a typed union and `params` are typed per kind.
   - Kinds:
     - Account: `email_code`, `info`, `account_deleted`, `account_suspended`, `account_restored`.
     - Jobs and bookings: `hired`, `booking_cancelled`, `job_marked_done`, `job_completed`.
     - Money: `payment_received`, `payout_released`, `refund_issued`.
     - Reports and disputes: `dispute_opened`, `dispute_decided`, `report_outcome`.
   - Money params are integer cents plus a currency code and are formatted by an existing shared helper if there is one.
   - The copy lives in `packages/i18n/src/en.json` under `emails.<kind>` (subject, preheader, heading, body, cta) with `{placeholders}` (rule 11).
5. **Preview**: the dev-only script `pnpm --filter api email:preview` writes every kind to `apps/api/.email-preview/<kind>.html` (git-ignored) plus an `index.html` that links them.
6. **Env vars**:
   - `.env.example` and `docs/environments.md` gain `EMAIL_PROVIDER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `EMAIL_CODE_SECRET` and `APP_PUBLIC_URL`.
   - `EMAIL_CODE_SECRET` is at least 32 bytes. Without it there are no codes and the routes return `503`.

## Not in scope

- Sending any other kind on its event (#310).
- Email sign-in (#307).
- A durable outbox and bounce handling.

## Tests

- `codes.test.ts`: the same inputs give the same code; another user, address or window is refused; the previous window is accepted; two windows back is refused.
- `email.smtp.test.ts`: the config check, and an error on a missing variable.
- `templates.test.ts`: every kind renders a non-empty subject, html and text; user values are escaped (`<script>`); money is formatted from cents.
- Account and route tests: saving sends one `email_code` through the fake; the code from the message verifies; a wrong code counts; `503 email_unavailable` when there is no adapter.

## Walk-through

Run the API with `EMAIL_PROVIDER=smtp` against local Mailpit (`public.ecr.aws/supabase/mailpit`, already on this machine). Save an address in the web app, read the code in Mailpit, verify it, and screenshot Mailpit and the app. Then screenshot the preview index and a few rendered kinds.

## Docs

`docs/decisions.md`, `docs/business-decisions.md`, `docs/environments.md`, `docs/api.md`, `docs/file-structure.md`, `docs/repo-map.md`, `CHANGELOG.md` and `RELEASES.md`.

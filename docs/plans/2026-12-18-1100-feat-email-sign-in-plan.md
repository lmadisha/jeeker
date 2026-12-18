# Plan: sign up and sign in with email (#307)

Status: implemented, awaiting review

## Owner decisions (2026-12-18)

- An email-only account is asked for a mobile only when it applies, hires or pays. Those actions return `403 phone_required` and the app opens an add-phone screen.
- Changing a verified email keeps the old address active until the new one is confirmed (pending address).
- One PR for the migration, API and the mobile, web and admin screens.

## Database (one migration, `allow_email_sign_in`)

- `users.phone` becomes nullable. New check: `phone is not null or email_verified_at is not null`, so every live account keeps a sign-in identity. Erasure already writes `phone = 'erased:' || id`, so erased rows still pass.
- New column `users.pending_email text` (same shape check as `email`, cleared by the erasure trigger with `email`).
- New table `sign_in_attempts (key text primary key, next_send_at timestamptz, wrong_count int, expires_at timestamptz)`. The key is an HMAC of the identifier and code window, never the raw phone or email. Access for `jeeker_system` only, with RLS and a pgTAP test. Expired rows are deleted on read.
- pgTAP: the new check, the pending-email column on erasure, and `sign_in_attempts` access.

## API

- `POST /v1/auth/pin` takes exactly one of `phone` or `email`. Email sends a 6-digit code through `EmailCodes`, with the subject `sign-in:<email>` instead of a user id. The same response for new and existing addresses means there's no account probing.
- `POST /v1/auth/session` takes `phone` + `pin`, or `email` + `pin`. Email: find the account by its verified email, or create one with `email` and `email_verified_at = now()` and no phone. Phone sign-in is unchanged.
- The resend wait and the five-wrong-code cap move from in-memory maps to `sign_in_attempts`, for phone sign-in, email sign-in and email verification. This closes the per-instance gap on Vercel and removes the existing `ponytail` notes.
- `POST /v1/me/email`: if the account has a verified email, the new address goes to `pending_email` and the code goes there. The verified address stays in use. Verify swaps it in. Otherwise the current behaviour stays.
- New `POST /v1/me/phone` `{phone}` sends an SMS PIN. New `POST /v1/me/phone/verify` `{phone, pin}` sets `users.phone`. A phone on another account returns `409 phone_taken`, checked only after a correct PIN so it can't be used to probe. Both take an `Idempotency-Key`, call `can()` (new permission `account.phone`, own record only) and share the attempt table.
- Phone gate `requirePhone` sits next to `requireVerifiedEmail` on apply, hire and checkout. It returns `403 phone_required`, with `details.party = worker` when the worker has no phone. It applies in the Postgres job repository too, where the email gate is checked in SQL.
- `GET /v1/me` adds `phone` (nullable) and `pendingEmail`.
- Check that TradeSafe party-token code in `apps/api/src/payments` can't run for a user with no phone.

## Clients (mobile, web, admin)

- Welcome screen: "Continue with phone" or "Continue with email". The email path reuses the PIN screen with an email-code subtitle.
- Add-phone screen, shown when an action returns `phone_required`: enter phone, then the SMS PIN, then back to the action. Mobile and web.
- Email settings: show the pending address ("Your current address stays until you confirm the new one").
- Admin console sign-in offers phone or email.
- All copy in `packages/i18n`. `packages/api-client` gets the new body shapes and the `me.phone` methods.

## Tests (written first)

- API: email sign-up creates a verified, phone-less account. Phone and verified email reach the same account. The wrong-code cap holds across two service instances that share a database. Gate 403 on apply, hire and checkout. Phone add, `phone_taken`, the pending-email swap, and erasure clears phone, email and pending email.
- pgTAP as above. Client tests for the welcome choice and the add-phone route.

## Docs

`decisions.md` (also corrects row 24: email codes now come from `EmailCodes`, not `AuthAdapter`), `business-decisions.md`, `api.md`, `permissions.md`, `database.md`, `database-structure.md`, `screens.md`, `requirements.md` FR-01 note, CHANGELOG, RELEASES, file-structure and repo-map.

## Walk-through

Web (browser pane, clean session) and the iOS Simulator, in light and dark: email sign-up with the Mailpit code, the gate prompting for a phone at apply, adding the phone with the fake PIN, and phone sign-in reaching the same account.

## Not in scope

- An SMS provider. Production phone codes still return `503 sign_in_unavailable`, so in production an email-only user can't yet add a phone, and so can't pay, hire or apply.

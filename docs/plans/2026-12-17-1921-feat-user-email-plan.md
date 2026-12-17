# Plan: store, collect and verify a user email (#306)

- **Issue:** #306. Blocks PR B of #225 (TradeSafe funding adapter), which needs full name, email and mobile per party token.
- **Branch:** `feat/306-user-email` from `develop` (617f0cf). One PR into `develop`, one migration.
- **Follow-up (separate issue and PR):** sign up and sign in with email instead of phone. Phone becomes optional there, and an email-only account must add a phone and confirm it with the SMS PIN before paying or being hired.

## Owner decisions (2026-12-17)

1. A real email per user, not a relay address.
2. Email sign-up is its own issue and PR. #306 adds the email, its verification and the gates.
3. The email is verified with a 6-digit code. Users may browse with an unverified email, but must verify before paying, hiring or applying (so they can be hired).
4. Email-only accounts (follow-up PR) confirm a phone by SMS PIN before paying or being hired.

## Decisions this plan takes

- **Stored trimmed and lower-cased**, at most 254 characters, shape `local@domain.tld`. **Verified addresses are unique** (#307 makes them a sign-in identity). Unverified addresses may be shared, so nobody can block or probe someone else's address; verifying one another account already verified returns `409 email_taken`. (Changed in review: a full unique index let anyone claim an address they do not own.)
- **Codes go through the existing `AuthAdapter`.** It gains `requestEmailPin(email)` and `verifyEmailPin(email, pin)`, next to the phone methods. The fake accepts the configured dev PIN. Production returns `503 sign_in_unavailable` until a provider is chosen, as phone sign-in does. The follow-up's email sign-in reuses the same two methods. Resend wait and attempt limits reuse the phone constants and route logic.
- **Sign-in gate on presence, not verification.** After S-04 and S-05, an account with a role and no email goes to the new email screen. Entering an address is required. The code step that follows can be done later.
- **API gate on verification.** `POST` apply (worker), hire (client) and checkout (client) return `403 email_unverified` when the actor has no verified email. Hire also refuses when the worker's email is unverified, with `details.party = "worker"`, which only affects applications made before this change.

## Database (one migration: `add_user_email`)

- `users.email text` with the shape and lower-case check, and a unique index over verified addresses only. `users.email_verified_at timestamptz`, with check `email_verified_at is null or email is not null`.
- Column grants, following `date_of_birth`: `jeeker_app` gets no SELECT on either column, so another user's session cannot read them even though it can see the row. `grant update (email)` to `jeeker_app`; the `users_api_update` policy and `guard_user_update` already limit that to the owner. No grant on `email_verified_at`.
- `public.current_user_email()` (security definer) returns `(email, email_verified)` for the signed-in actor. `public.confirm_own_email(p_email)` (security definer) sets `email_verified_at` only when the actor's stored email still equals `p_email`. Execute for `jeeker_app` only.
- `public.user_email_verified(p_user_id)` (security definer, boolean only) answers for the actor, a client's own applicants, or system context, without exposing the address.
- `jeeker_system`: `grant select (id, email) on users` and policy `users_system_select ... to jeeker_system using (true)`, as `disputes_system_select` does. PR B widens that column list and adds its update policy.
- Trigger `before update on users`: a changed email clears `email_verified_at`; a set `erased_at` clears both. `begin_account_erasure` sets `erased_at`, so erasure clears the email with no change to that function.
- Tests: new `database/tests/users_email_access.test.sql` (owner reads own email through the function; another active user gets `42501` on the column; anonymous gets nothing; `jeeker_system` reads it; owner can update and that clears verification; owner cannot set `email_verified_at`; `confirm_own_email` with a stale address does nothing; moderator cannot change it; bad shape `23514`; duplicate `23505`; erasure clears both). Extend `account_erasure_access.test.sql` to assert the email is null after `begin_account_erasure`. Update `roles.test.sql` and `rls_coverage.test.sql` where they count grants or policies.
- `schema.sql` regenerated from a throwaway database as CI does, then `pnpm gen:types`.

## API

- `packages/shared`: `normaliseEmail(value): string | null`, used by the API and both apps.
- `GET /v1/me` adds `email: string | null` and `email_verified: boolean` (own account only).
- `POST /v1/me/email` body `{ "email" }`: validates, saves (clearing verification), sends a code. `200` with the me body. `422 validation_failed` (`field: "email"`, value never echoed), `429 rate_limited` for the resend wait.
- `POST /v1/me/email/verify` body `{ "pin" }`: checks the code for the stored address, then `confirm_own_email`. `409 email_taken` when another account already verified it, `401 invalid_pin`, `429 rate_limited` after too many attempts.
- Both: `can(user, 'account.manage', { ownerId })`, `Idempotency-Key` with replay, logs carry no email or PIN.
- Gate: one helper used by apply, hire and checkout, returning `403 email_unverified`.
- `api-client`: `MeResponse` fields, `saveEmail`, `verifyEmail`.
- Tests: `me.test.ts` or a new `email.test.ts` (validation, taken, replay, resend wait, wrong PIN, verify success, own email only), the gate cases in `bookings.test.ts`, `payments.test.ts` and the apply tests, and `user.repository.integration.test.ts` (another user's session cannot read the column; system context can).

## Apps (mobile and web)

- New email screen (mobile `app/email.tsx`, web `app/email/page.tsx`), one `EmailForm` component per platform: address step, then a 6-digit code step with resend and "Do this later". Loading, offline and error states. A line says TradeSafe sends payment receipts there.
- Sign-in gate: after S-04 and S-05, `email === null` with a role sends the user to the email screen. Mobile `src/signin/SignedIn.tsx` and the web equivalent.
- `RequestState` maps `email_unverified` to a prerequisite button that opens the email screen, as it already does for basic details. The apply, hire and pay screens get the prompt for free.
- Settings (S-16): an Email row showing the address and whether it is verified, with "Change email" and, when unverified, "Verify email", both opening `EmailForm`.
- Text in `packages/i18n/src/en.json` under a new `email` group. Design tokens only.
- Tests: web `EmailForm` test next to `BasicDetails.test.tsx`.

## Docs

`docs/api.md` (me fields, two endpoints, `email_taken`, `email_unverified`, gates on apply, hire and checkout), `docs/database.md`, `docs/screens.md` (new email screen ID next to S-05, S-16 row), `docs/permissions.md` if the gate is listed there, `docs/decisions.md` and `docs/business-decisions.md`, `CHANGELOG.md`.

## Verification

- `pnpm test:db`, the touched API tests, then `pnpm typecheck`, `pnpm lint`, full `pnpm test` once.
- `db-reviewer` and `money-permissions-reviewer` before the PR.
- Walk-through on web (browser) and mobile (iOS simulator), light and dark, clean session: a new account is held at the email screen until an address is saved; the code step verifies with the dev PIN; an unverified account trying to pay or apply is sent to verify; Settings changes the address and shows it unverified again. Screenshots on the PR with fixture values only.

## Who does what

Claude plans and reviews. Codex CLI (`gpt-6.2-sol`) implements database, API, then apps, in that order; Sonnet if Codex fails. The PR waits for the `chatgpt-codex-connector` review before asking to merge.

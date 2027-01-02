# Environments

Issue #46. Decisions: [Hosting and checks](decisions.md#hosting-and-checks).

## Test environment

| Part | Where | Deploys from |
| --- | --- | --- |
| Web (`apps/web`) | Vercel project `jeeker-web-test`, root directory `apps/web` | Vercel Git integration, production branch `develop` |
| API (`apps/api`) | Vercel project `jeeker-api-test`, root directory `apps/api`, Node function | Same, production branch `develop` |
| Database | Supabase project used only as managed PostgreSQL 15+ with PostGIS | `.github/workflows/test-environment.yml` runs `dbmate up` as `jeeker_migrator` on each push to `develop` |

Check: `GET /health` on the API deployment returns `{"status":"ok"}`.

The API function is `apps/api/src/vercel.ts`, bundled to `apps/api/api/index.js` by `pnpm --filter api build:vercel` (git-ignored). `apps/api/vercel.json` rewrites every path to it, so `/health` and `/v1/webhooks/payments` work. The container build (`apps/api/Dockerfile`) stays for portability. Do not read `request.body` in the handler: the webhook needs the raw stream.

Supabase is a database host only. Do not use Supabase Auth, Storage, Realtime or its client APIs. Keep plain SQL, dbmate, our four roles and RLS through `current_api_actor()`.

## One-time setup (owner)

1. **Supabase:** create a project. Enable PostGIS (`create extension if not exists postgis;` as the admin user). Use the direct or session-pooler connection, not the transaction pooler: dbmate and per-session settings need session state.
2. **Roles:** as the admin user, apply the semantics of `database/roles/roles.sql` with real passwords from your secret store: create `jeeker_migrator`, `jeeker_app`, `jeeker_system` and `jeeker_readonly` (login). Do not run the file as is: it holds dev passwords and grants on a database called `jeeker_dev`. Use the Supabase database name instead. Keep the schema grants and the `spatial_ref_sys` select grant. If Supabase requires it for object ownership, grant `jeeker_migrator` to the admin user. Run `revoke temporary on database <name> from public, jeeker_app`: it is in the file since #403, so an older database needs it once, and the migration stops without it. It also stops when `jeeker_app` may create objects in `public`: then run `revoke create on schema public from public, jeeker_app`. Close the old connections of the API and of the pooler afterwards: a temporary object lives as long as its connection.
3. **GitHub:** create the environment `test` and add the secret below.
4. **Vercel:** import the repo twice (web, API) with the root directories above and set the production branch to `develop`. The install command already runs from the repo root. Add the env vars below.
5. Push to `develop`. Check the workflow run and `/health`.

## Names to create (values never go in the repo)

| Where | Name | Used for |
| --- | --- | --- |
| GitHub secret (environment `test`) | `TEST_DATABASE_URL_MIGRATOR` | Full connection URL for `jeeker_migrator`, with `sslmode=require`. Read by dbmate only |
| Vercel, API project | `DATABASE_URL` | Connection as `jeeker_app` (never the migrator). When set, `index.ts`, `vercel.ts` and `dev.ts` store accounts in PostgreSQL; unset, production has no accounts and `dev.ts` uses the in-memory fake. The API does not start with `DATABASE_URL` alone: accounts and devices also need `SYSTEM_DATABASE_URL` (#206). In production, sign-in also needs `EMAIL_CODE_SECRET` and a sender for the channel: TextBee or Twilio for SMS, WAHA for WhatsApp, `EMAIL_PROVIDER` for email. Without them it returns `503 sign_in_unavailable` (#317, #322) |
| Vercel, API project | `PAYMENT_WEBHOOK_SECRET` | Reserved for the TradeSafe adapter (#225). Nothing reads it as of 2026-12-23. TradeSafe callbacks carry no signature, so the adapter must fetch the transaction state from the TradeSafe API before a booking is funded (#224) |
| API and GitHub Actions secret | `TASKS_SECRET` | Matching secret used by the daily reconciliation scheduler and API |
| GitHub Actions repository variable | `RECONCILIATION_API_URL` | HTTPS origin of the API to reconcile |
| API | `TERMS_URL` | Optional terms link in Settings |
| API | `PRIVACY_URL` | Optional privacy link in Settings |
| API | `CANCELLATION_POLICY_URL` | Optional cancellation policy link in Settings |
| Local API (`dev.ts`) | `AI_PROVIDER` | `fake` gives canned job reasons. Unset (and in every deployment, as no AI provider is chosen yet), job reasons come from the rules |
| API | `EMAIL_PROVIDER` | Set to `routed` for Resend and Brevo, or `smtp` for one SMTP relay. Routed mode needs every `RESEND_*` and `BREVO_*` variable below; if one is missing or invalid, email is unavailable. Local dev defaults to `fake` and uses `DEV_SIGN_IN_PIN` for the fake code |
| API secret | `RESEND_API_KEY` | Resend API key required in routed mode |
| API | `RESEND_FROM_NAME`, `RESEND_FROM_EMAIL` | Routed sign-in and account security sender, e.g. `Jeeker` and `security@auth.jeeker.co.za` |
| API | `RESEND_REPLY_TO` | Reply-To on email sent through Resend, e.g. `support@jeeker.co.za` |
| API | `BREVO_SMTP_HOST`, `BREVO_SMTP_PORT` | Brevo SMTP relay: `smtp-relay.brevo.com` and `587`. Port 465 uses implicit TLS. Any other port uses STARTTLS, which is required except on a local host |
| API secret | `BREVO_SMTP_USER`, `BREVO_SMTP_PASS` | Brevo SMTP login and SMTP key |
| API | `BREVO_PAYMENT_NAME`, `BREVO_PAYMENT_EMAIL` | Routed payment, payout and refund sender, e.g. `Jeeker Payments` and `payments@notify.jeeker.co.za` |
| API | `BREVO_FROM_NAME`, `BREVO_FROM_EMAIL` | Routed sender for other emails and sends without a kind, e.g. `Jeeker Notifications` and `updates@notify.jeeker.co.za` |
| API | `BREVO_REPLY_TO` | Reply-To on email sent through Brevo, e.g. `support@jeeker.co.za` |
| Reference only | `EMAIL_SUPPORT`, `EMAIL_INFO`, `EMAIL_ACCOUNTS`, `EMAIL_PRIVACY` | Zoho business inboxes. Nothing reads these as of 2026-12-22 |
| API secret | `TEXTBEE_API_KEY` | Required for SMS through TextBee |
| API | `TEXTBEE_DEVICE_ID` | Registered Android device that sends the SMS. Jeeker sends the ID in the JSON body of TextBee's `/api/v1/gateway/send-sms` endpoint |
| API | `TWILIO_ACCOUNT_SID` | Twilio account SID (`AC` and 32 hex characters). Twilio is used only when all three `TWILIO_*` values are set and valid. It sends SMS when TextBee cannot confirm a send, or is not configured. Twilio charges per SMS |
| API secret | `TWILIO_AUTH_TOKEN` | Twilio auth token |
| API | `TWILIO_MESSAGING_SERVICE_SID` | Messaging Service that sends the SMS (`MG` and 32 hex characters). Jeeker takes numbers from every country (#323), so in Twilio's SMS geo permissions allow each country you expect users from. Twilio refuses SMS to the others |
| API | `WAHA_URL` | WAHA base URL for WhatsApp. Use HTTPS. HTTP is allowed for `localhost` and `127.0.0.1` |
| API secret | `WAHA_API_KEY` | Required to call the WAHA API |
| API | `WAHA_SESSION` | Running WhatsApp session used to send codes |
| API | `SMTP_HOST` | SMTP relay hostname |
| API | `SMTP_PORT` | SMTP relay port |
| API | `SMTP_SECURE` | `true` for implicit TLS or `false` for STARTTLS |
| API | `SMTP_USER` | SMTP relay username |
| API secret | `SMTP_PASS` | SMTP relay password |
| API | `EMAIL_FROM` | Sender address authorised by the relay |
| API secret | `EMAIL_CODE_SECRET` | At least 32 bytes. Derives phone and email codes and attempt keys. Share the value across instances. The local fake can use a generated process-local key. Locally, each phone channel uses its real provider when its variables are set and a fake otherwise. Both use `DEV_SIGN_IN_PIN` (default `123456`) |
| API | `CLIENT_IP_HEADER` | Only for the container behind a proxy (2026-12-22, #323): the request header that carries the visitor's address, for the code limits. The proxy must overwrite it or append to it, because the API reads its last entry. Without it every visitor behind the proxy shares one limit. Not needed on Vercel, where the API reads `x-real-ip` |
| API | `APP_PUBLIC_URL` | Public HTTP(S) web URL for email footer and action links |
| Vercel, web project | `NEXT_PUBLIC_API_URL` | Base URL of the API deployment. Not read by the code yet |

`jeeker_readonly` has no consumer yet, so it needs no secret.

With a database-backed sign-in attempt store, phone sign-in also requires
`EMAIL_CODE_SECRET`. An absent or shorter secret returns `503 sign_in_unavailable`.

The limits on [changes per account](api.md#changes-per-account), drafts and test
notifications use the same store, so they need `SYSTEM_DATABASE_URL` and
`EMAIL_CODE_SECRET` too. Without them each API process counts for itself. The
firewall's own `429` has no body of ours and no CORS header, so a browser on
another origin shows it as "no connection" (#406).

Routed delivery requires both API keys and all three senders. Each sender must
be a single mailbox, optionally written as `Name <mailbox>`.

With SMTP selected, the verification endpoints require the relay settings and
code secret above. See [the email API](api.md#account-email-s-05a) for failure
responses. Run `pnpm --filter api email:preview` to inspect synthetic examples.

## Google sign-in

The website and the Android app offer "Continue with Google" when the API has all three of:

| Where | Name | Used for |
| --- | --- | --- |
| API | `OAUTH_API_ORIGIN` | The API's own address, with no path. HTTPS, or HTTP on `localhost`, `127.0.0.1` or `[::1]` |
| API | `GOOGLE_CLIENT_ID` | The client's ID |
| API secret | `GOOGLE_CLIENT_SECRET` | The client's secret |

It also needs `WEB_ORIGIN` (the website, where people come back to; the same rule
for the address) and `EMAIL_CODE_SECRET`, and accounts as for sign-in by code. Without them the button
is hidden. The local `dev.ts` uses a fake Google when the three are unset.

To make the client, open Google's console, Google Auth Platform, Clients, and
create one of the type "Web application". Its callback (authorised redirect URI)
is `<OAUTH_API_ORIGIN>/v1/auth/social/google/callback`. Give it no other redirect
address and no JavaScript origin, because a Google token for this client signs a
person in. Use one client for each environment.

The Android app needs a second client, of the type "Android", in the **same**
Google project as the web client of that API. It has the package name of the app
and the SHA-1 of the key that signs it, so each key needs a client of its own:

| The app comes from | Key |
| --- | --- |
| The [Android test app](#android-test-app) | React Native's public test key. Only in the test project, never in production |
| EAS, for beta testers | The key at EAS (`eas credentials -p android`) |
| Google Play | The app signing key that Play Console shows |

The API needs no setting for these clients, and the app gets the ID of the web
client from the API. If the package name or the SHA-1 is wrong, Google's dialog
closes at once and the app says that sign-in was cancelled. The cause is then in
`adb logcat` under `GoogleSignIn`.

Do not set the three names for production before the app from Google Play has
signed in with Google once (#163).

## Android release build

The mobile maintainer signs in to EAS CLI with access to the Jeeker Expo
project. In the EAS `preview` and `production` environments, set
`EXPO_ANDROID_PACKAGE` to the Android application ID, `EXPO_PUBLIC_EAS_PROJECT_ID`
to the Expo project UUID, and `EXPO_PUBLIC_API_URL` to the HTTPS API for that
environment. Use values readable by EAS CLI. Export the package and project ID
locally when linking the project. For Android push, supply
`GOOGLE_SERVICES_JSON` as an EAS file variable and
[configure FCM credentials](../apps/mobile/README.md#verify-push-on-android-fr-22).

From the repo root, the mobile maintainer runs:

- `pnpm --filter mobile build:android:preview` to build an internal APK and
  share the EAS install link with beta testers.
- `pnpm --filter mobile build:android` to build a signed Android App Bundle
  (AAB). EAS holds the upload keystore and increments Android's build number.
  The app version comes from the root `package.json`.

The Play Console release owner creates the app with the matching package and
grants the Google Play service account access to it. Retrieve the JSON key
from the secret store into the git-ignored
`apps/mobile/.secrets/google-play-service-account.json`. From `apps/mobile`,
run `eas submit -p android --profile production` and select the intended AAB.
The bundle goes to Google Play's **internal testing** track first. Confirm the
release and tester access in Play Console before promoting it for store review.
[Expo Submit for Android](https://docs.expo.dev/submit/android/)

## Android test app

Google's sign-in does not run in Expo Go. So GitHub builds the app as it is
released when a branch changes the sign-in, the Settings page or the native
parts ([`android-test-app.yml`](../.github/workflows/android-test-app.yml)). The
build is free, and its result stays for 5 days.

The app calls an API at `http://localhost:3001`, so it works only with an API on
the same computer. It holds no secrets. React Native's public test key signs it:
never give it to users.

1. Find the run of your commit: `gh run list --workflow android-test-app.yml`.
   Then `gh run download <run ID> -n android-test-app`.
2. Start an emulator with an ARM64 image and Google Play, on a Mac with Apple
   silicon. Run `adb install app-release.apk`, then `adb reverse tcp:3001 tcp:3001`.
3. Start the API on port 3001: `pnpm --filter api dev`. Without Google's three
   settings it uses a fake Google. The button then opens Google's own dialog, but
   nobody can sign in with it.

Only this app may use plain `http`. `apps/mobile/app.config.ts` allows it when
`EXPO_PUBLIC_API_URL` starts with `http://localhost:`.

## Scheduled booking release

Enable the hosted provider's pg_cron flag and preload `pg_cron` in
`shared_preload_libraries`. Set `cron.database_name` to the target database
and configure `cron.timezone` as UTC. Restart as the provider requires. As a
database admin, run `create extension pg_cron` in the app database and apply
the cron schema and run-history grants from `database/roles/roles.sql` before
applying the scheduling migrations. If a migration skipped scheduling, run its
`cron.schedule` calls as the migrator once the extension and grants are in place. Some hosts
may disallow `cron.use_background_workers`. Use the provider's supported
execution mode. Confirm all three jobs are active, inspect the first successful
runs, and alert on failed runs in `cron.job_run_details`.

- `jeeker-auto-release` releases due bookings every minute (#99).
- `jeeker-expire-unpaid` cancels overdue unpaid bookings every minute (#95).
- `jeeker-cron-cleanup` clears run history older than seven days at 03:00 UTC daily (#99).
[pg_cron setup and configuration](https://github.com/citusdata/pg_cron#setting-up-pg_cron)

Use one fake-provider API process per local test database. Its checkout balances
and provider operations are in memory, so run the database-backed integration
suite with the walkthrough API stopped. After a restart it does not know earlier
payments any more, so refunds and payouts for those fail.

The payout dispatcher uses a long-lived API process and a direct or
session-pooled `SYSTEM_DATABASE_URL` connection for PostgreSQL `LISTEN`.
A request-scoped Vercel function can settle a client confirmation, but
automatic provider dispatch requires a separate long-lived process. The
deployed TradeSafe adapter and transfer-confirmation webhook are tracked in
#225. Keep `PAYOUTS_LIVE` unset for now. Even with `PAYOUTS_LIVE=true`, the
dispatcher leaves live rows pending: it does not send to the payout accounts
that workers save (#100) yet.
Cancellation refunds (#104) follow the same rule: live refunds stay pending
until `REFUNDS_LIVE=true`, and the 60-second sweep sends them once it is set.
The same goes for payments that cannot fund a booking (#218). Only that sweep
pays them back, so on Vercel alone they wait.

## Event email delivery

The container and local dev API drain event email every 30 seconds when a
system database and email adapter are configured. On Vercel, the API drains
after hire, payment and cancellation commits and registers the work with the
request lifecycle. `.github/workflows/email-outbox.yml` also drains due mail,
including retries, about every five minutes using the same
`RECONCILIATION_API_URL` and `TASKS_SECRET` as payment reconciliation. Delivery on
that schedule is best effort because GitHub may delay scheduled runs.
[Task contract](api.md#scheduled-email-outbox-310)

## Scheduled payment reconciliation

`.github/workflows/payment-reconciliation.yml` calls the API at 02:17 UTC
daily from the default branch once `RECONCILIATION_API_URL` is set. It sends
explicit UTC bounds for the preceding day and retries with the same
idempotency key. Each workflow attempt uses a fresh key. It needs a configured
payment adapter implementing `listTransactions` and an API connected to both
`DATABASE_URL` and `SYSTEM_DATABASE_URL`. The hosted scheduler can be enabled
once the provider adapter is deployed. The development API uses an in-memory
test provider whose records reset when the process restarts.
[GitHub Actions scheduled workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onschedule)

For the local environment template, the optional entry would be
`# TASKS_SECRET=`. Create the actual value in the API environment or secret
store and give the scheduler the same value. Check scheduler failures in
Actions and payment differences under **Payment alerts** in the staff console.
[Task and result contracts](api.md#daily-payment-reconciliation-nfr-06-121)

## The key that proves the signed-in account

The migration makes a random key inside the database, and each API process reads
it through `SYSTEM_DATABASE_URL`. There is no variable to set. Change it when a
copy or a backup of the database may have reached somebody else: take the API
out of service, run `select public.renew_api_actor_key();` as
`jeeker_migrator`, and start the API again. Not under traffic: a request that
runs at that moment can be saved in part. A process that still has the old key
refuses the requests that use it and then reads the new one. Nobody has to sign in again.
Without the row, signed-in requests fail.

The migration of #403 and the API that signs belong together, on the way in and
on the way back: with only one of them signed-in requests fail. The same holds
for the migrations of #286 and #214 and the queries of those changes: the older
ones read columns that are closed now, and the new ones need the functions and
points that the migrations add.
With real users: take the API out of service, run the migrations, then start
the new API. The migration of #286 also locks `jobs` and `offerings` while it
rewrites them.

## Local and CI

`pnpm --filter api dev` reads `DATABASE_URL`: set it to the `jeeker_app` login of the local database, and `SYSTEM_DATABASE_URL` to the `jeeker_system` login, to use PostgreSQL with the fake sign-in. The API's database tests (`pnpm run test apps/api --no-file-parallelism`, after `pnpm db:seed`; files share one database, so they run one at a time) use `TEST_DATABASE_URL` (admin), `TEST_APP_DATABASE_URL` (`jeeker_app`) and `TEST_SYSTEM_DATABASE_URL` (`jeeker_system`). A test shows as skipped when an address that it needs is not set. The CI `Database checks` job sets all three and runs every API test, so a new database test file needs no workflow change.

## Not verified

As of 2026-12-23 there is no Vercel or Supabase project for Jeeker, so nothing here has been deployed. All 98 runs of the `Test environment` workflow skipped the migrations, because `TEST_DATABASE_URL_MIGRATOR` is not set. The first deploy must confirm: the rewrite keeps the original path in `req.url`, the esbuild bundle is picked up as the function, and the Supabase connection mode.

# Releases

One entry per version, newest first. Every push to `main` is a release and gets the git tag `vX.Y.Z` (see `AGENTS.md`, Releases).
Each entry has two parts: **What's new** for users and non-technical readers, in plain language with no jargon, and **Technical changes** for developers. The second part is the list of merged pull requests, added at release.

## [Unreleased]

### What's new

- A phone that is no longer signed in to your account gets no more notices from it (#468).

- On the website and in the Android app you can sign in with Google as soon as we switch it on. The first time, Jeeker also asks for your usual code, so that you keep one account (#163, #165).

- As soon as we switch on sign-in with Google, Settings shows whether Google is on your account, and you can remove it there. On the website and in the Android app you can also add it. Each time, Jeeker sends an email to your confirmed address (#165).

- When you post or edit a job, you can now set how many people may apply. When the limit is reached, the job takes no more applications and leaves the job lists (#81).

- In the app, each step of posting or editing a job now opens at its top. Before, on a small phone or with large text, the next step could open further down (#81).

- When Jeeker loses its connection to the database for a moment, only what you were doing right then fails, and you can try it again. Before, Jeeker could stop for everyone (#418).

- On Android, clips that were added on the website from an iPhone or a Mac now play. Before, the phone downloaded the file and showed an empty page (#452).

- Photos and clips you add no longer carry hidden details, such as the place where you took them, the time and your phone. Phones save these in the file, and Jeeker now removes them. The picture and the sound stay the same (#419).

- On the iPhone, the field you type in and the button that sends it now stay above the keyboard on every page, for example in a chat. Before, the keyboard could hide them, above all while you were offline (#370, #439).

- On Android, a chat now opens at its newest message. On both phones that message stays in view when the keyboard opens (#370).

- In the app, pages no longer start too low while you are offline. A notice at the top, for example about an application that could not be sent, can now be read whole (#371, #440).

- In the app, amounts are no longer cut off when you use large text: on Payments, on a receipt and in the summary of a job (#373, #441).

- In the app, a long price no longer squeezes the title of a job. When there is too little room for both, the price goes below the title (#434).

- In the app, the summary of a job shows a long title and a long address in full (#441).

- On the iPhone, VoiceOver now reads the filters of My bookings as buttons and says which one is selected (#373).

- In the staff console, a report about a person now opens that person's account with one button, so staff can check it and suspend it without searching (#354).

- In the staff console, finance staff now see the refunds and payouts that could not be sent, and can send them again. The amount and the person stay the same (#232, #250).

- If you pay too late, twice or the wrong amount, Jeeker now pays it back in full by itself and emails you when the money is sent. Before, someone had to do that by hand (#218).

- Earnings now tells workers whether their money was sent, is on its way or could not be sent. Before, it could say "Released" while the payout was still waiting (#266).

- Distances to jobs and applicants are now whole kilometres, measured from an approximate place, to protect where a job is and where you live (#286, #287, #404).

- In the staff console, the daily payment check now counts a refund or payout on the day it was sent. One that goes out just after midnight no longer shows up as two differences. When one booking has several differences, all of them are shown (#431).

- To protect the service, an account that sends a very large number of changes in one minute is now asked to wait a moment. What you typed stays where it is (#382).
- When you post or edit a job, Jeeker now tells you if your address is in the title, the description or the area, where every worker can read it (#285).

- When you hire someone, the button now says what you pay, for example "Pay R1,725", and stays in view while you scroll. The total is shown in large figures (#362).

- Headings and prices now use the typeface of the Jeeker design on the web, on phones and in the staff console. On a slow connection the web shows them at once in a plain font (#366).

- Job lists fit more on the screen: the pay beside the title, then the day, time, distance and suburb on one line. The buttons to open the application form and to send it stay in view while you scroll. Amounts without cents no longer end in ".00" (#362).

- On the web, lists and dates now look and work the same in every browser, and you pick your date of birth by year, month and day. A wrong address or a page that fails now shows a Jeeker page with a way back (#357).

- For you now shows jobs you can apply for first. A job that needs a certificate you do not have yet comes after them and says which one, with a link to your certificates. Jobs of someone you blocked, or who blocked you, no longer show there (#356).

- On the web, the page where you choose client or worker fits on one screen again. Before, each choice was about as high as a phone screen (#368).

- Jeeker now has a menu: tabs at the bottom on a phone, and a bar at the side on wider web pages. Workers start on For you and clients on My jobs. Your Profile leads to everything else, with Settings behind the gear and Sign out inside Settings. If you both hire and work, switch sides on your Profile (#361).

- Edit details now opens with your saved first name and surname, so you can correct one without typing everything again. It no longer asks for your date of birth, which stays as you saved it (#372).

- When a client cancels a job, or Jeeker removes it, applications that were still waiting now move to "Job no longer available" and their chats become read-only. Before, they kept waiting for an answer that could not come (#351).

- While a client's account is suspended, workers can no longer see that client's open jobs or apply to them. If the account is restored, jobs that have not started yet come back (#351).

- When you add a category, Jeeker now shows which certificates it needs before you save it, both in the list and on the form. Before, you found out only afterwards (#355).

- Moderators can open a job from a report about it and take it down while it is still open, unless someone is hired or the client is paying. The client gets a notice (#351).

- Clients can edit or cancel a job again after a payment ran out of time or a worker cancelled, and can also change its price and start time. Before, the job stayed online and could not be changed. A booking that was not paid in time now says that you can hire again while the job is open (#352).

- On Android, Jeeker now finds your location even if you said no to Google's Location Accuracy. If your phone has no location at all, Jeeker says so, instead of asking for access you already gave (#367).

- To stop abuse, one internet connection can now ask for 10 sign-in or confirmation codes an hour, and SMS codes pause for a while if unusually many are requested. WhatsApp and email keep working (#323).

- After five wrong PINs or email codes, Jeeker now tells you from what time you can ask for a new one. Before, it told you to ask straight away, and that did not work (#353).

- If an SMS code cannot be confirmed as sent, Jeeker sends it through a second SMS service, so you may occasionally get the same code twice (#322).

- Replies to Jeeker emails now go to support@jeeker.co.za (#320).

- Choose SMS or WhatsApp to receive a code when signing in by phone or adding a mobile number (#317).

- If a sign-in code fails to send, wait 30 seconds before requesting another (#314).

- Clients can hire an applicant with a verified email even if that applicant has since switched to client-only (#315).

- Continue with email or phone. If you sign up by email, Jeeker asks for a mobile number before you apply, hire or pay. Your current email stays active while you confirm a change. Email codes expire 10 minutes after sending. Requesting a new code replaces the old one (#307).

- With a verified email, you can receive booking, dispute, report and account updates. If you pay for a job, Jeeker emails you a receipt (#310).

- Jeeker emails you a code to confirm your address when email delivery is available (#309).

- Add and verify an email in Settings to apply for jobs, hire or pay. TradeSafe sends payment receipts to that address.

- Previously loaded chats stay read-only offline if Jeeker saw them close, and messages sent after reconnecting still appear after an offline restart (#296).

- You can ask to delete your account in Settings. Finish open bookings first. Once private-file cleanup is complete, Jeeker signs you out (#160).

- Open Settings to edit your account, change roles, save your language and choose which optional notifications you receive. Payment and cancellation notices are always sent (#159).

- Android beta testers can install a preview build or test the store build through Google Play's internal testing track (#136).
- Apply for a job, send a message or mark a job done while offline. Jeeker saves the action on this device, sends it when you reconnect, and explains if it could not go through (#148).
- After Jeeker sends your queued completion, you can reopen the booking offline and see that the job was marked done (#148/#149).

- Keep reading your recently loaded lists when you lose your connection, with an explanation when an action needs you to reconnect (#149). If Browse still cannot get your location after a retry, it shows the location message again or opens saved jobs when you are offline.

- For you and Browse jobs download less data. Open a job to load its full description. Offering clips can be up to 30 seconds (#151).

- Screen readers can shortlist or reject applicants from the mobile card, larger text fits more controls, and staff overview buttons have room to wrap (#155).

- Help is on your Profile. It answers common questions, even offline, and lets you send a message to the support team. Staff see your message in the admin console (#161).
- Jeeker and the staff console follow your device's light or dark setting, with clearer links, fields and controls in dark mode (#154).

- Workers can see the exact job address while their paid booking is active. The address disappears from their booking when the job is completed (#158).
- Jeeker shows when a screen is loading or offline and gives you a next step when a list is empty, a request fails or your account needs setup (#153).
- When you return to a mobile screen after adding a category, checking a certificate or verifying your ID, Jeeker checks your eligibility again (#153).
- A successful retry on Job detail now clears the error and shows the job on web and mobile (#153).

- If you reach the limit for suggested application notes, you can still write your own. Job and applicant lists keep showing explanations when AI usage reaches its limit (#277).
- On the Apply screen, workers can tap Draft a note to get a short suggested note for the job. It is only a suggestion: you can edit or clear it, and nothing is sent until you tap Send. If the AI is unavailable you get a simple note instead (#124).
- On the applicants screen, each applicant now shows one short line saying why they are listed where they are, such as how close they are or that they are new to Jeeker. The order never depends on the AI, and the line still appears when the AI is unavailable (#126).
- On For you, each recommended job now shows one short line saying why it suits you, such as how close it is. Jobs still load and keep their order when the AI is unavailable (#123).
- Moderators can see reports about users and jobs, oldest first, and mark each one as actioned or dismissed with an optional note. Every decision is recorded in the audit log. Moderators cannot decide reports they filed or that are about them or their own jobs, and deciding a report does not suspend anyone by itself (#111).
- Super admins can open Categories to add a job category, rename it, hide it, and say what each one requires, such as a certificate. A new category shows up in Post a job and Add a category straight away, and a hidden one disappears from both. Nothing is ever deleted (#119).
- Moderators and super admins can find a person by phone number or name, see their account and history, and suspend or restore them with a reason. A suspended person sees "Your account is suspended" and cannot use Jeeker until they are restored (#118).
- Finance staff and super admins can review a booking dispute and see who gets what before they release the payout, refund the client or split the money (#106).
- Finance staff and super admins can open **Payment alerts** to see where the daily check found differences with the payment provider and review the amounts for each affected booking (#121).

- Workers can open Earnings to see the money already released to them and the money still held for jobs that are not finished, with a line for each booking (#101).
- Clients can open Payments and receipts from My bookings to see every charge and refund. Tap one to see its receipt, and on the web print it (#96).
- Workers can add a payout account from My profile. Enter your bank details once and Jeeker passes them straight to the payment provider. Jeeker never keeps them. You then see "Payout account saved" and can replace it at any time (#100).
- Super admins can now read a list of every staff action and money movement, newest first, and filter it. They can also give someone an admin level, change it or take it away (#120).
- Moderators can now approve or reject certificates in the same list as ID documents. Workers are told the result, and can apply for jobs that need a certificate once it is approved. Job pages show which certificates a job needs and whether yours is approved, pending or still needed (#72).
- Moderators can see jobs held for review, release them so workers can find them, or remove them with a reason. The client is told either way (#117).
- Moderators can review ID documents that people submit, see the photo, and approve or reject it with a reason. Approved people move up to level 2 and are told the result (#66).
- Until your ID is verified you cannot post jobs, apply, hire, chat or manage bookings. You see "Not allowed yet" with a button that takes you to Verify your ID (#67).
- Jeeker staff can sign in with a phone number and PIN and see how many jobs are waiting for review and how many disputes are open (#116).
- Turn on **Block this person** from Report on a person's profile or conversation. While either of you has the other blocked, you cannot message each other or start a new application or hire together (#110).

- Tap Report on a worker profile, job or conversation to tell Jeeker about a concern (#109).
- Open Certificates from My categories on web or mobile to upload a photo of a required certificate. After upload, you can check its review status and upload another photo if the first is rejected (#71).

- Open Verify your ID to take or choose a photo of your ID document and check its review status. If it’s rejected, you can see the reason and upload another photo (#65).

- If there is a problem with a paid booking, either person can raise a dispute and add photos. Jeeker pauses the worker's payout until a decision is made (#105).
- Open My applications on web or mobile to see where your applications stand. You can withdraw a pending application, and it will disappear from the client’s applicant list (#80).
- Clients and workers can now cancel a paid booking from Cancel booking. You see exactly what you get back and confirm it first. The client's refund is sent to the payment provider and the worker's share, if any, is paid out. If the amounts changed while you were looking, you are shown the new ones and asked again. When a worker cancels, the client is refunded in full and the job opens again (#104).
- Before a paid booking reaches its original start, open Cancel booking to see how much the client would get back, how much the worker would receive and how much Jeeker would keep (#103).
- If only one person reviews a finished job, their review is now shown once the 14-day review period ends. Worker profiles show the rating and the latest three reviews for each category (#108).

- After finishing a job, clients and workers can give each other stars and an optional comment. Reviews appear together after both people submit. Worker ratings are shown by job category (#107).

- Review applicants one at a time or in a list. Swipe or use the buttons to shortlist or reject an applicant. You have five seconds to undo a rejection (#83).
- Open Account on your phone to send yourself a test notification. Jeeker removes that phone from your account's notifications when you sign out (#114).
- You are told when someone applies for your job, when you are hired, when a payment is confirmed and when you get a message. Open Notifications from the bell to see them, and tap one to go straight to the right screen. On your phone you also get a push. Chat pushes keep the conversation text off your lock screen (#115).

- Clients and applicants can exchange messages about a job on web and mobile. Open Messages to see your conversations by job (#112).

- Save promising applicants to a job’s shortlist. When you come back, you can hire or remove people from the saved list on web or mobile. While a change is saving, the shortlist button is temporarily unavailable (#84).
- Once payment is confirmed, clients and workers can call each other from Booking detail (#113).

- Workers can add photos and short clips to each category. Clients can view them on the worker's profile, and workers can preview them in My profile (#69).
- Open For you to see jobs across the categories you offer, with the best matches first. On mobile, returning after you apply refreshes the list (#122).

- Clients can open a worker's profile from the applicant list and see their photo, first name, ID check, categories and rates. Workers can open My profile to see the same page and what is still missing (#70).
- Workers can retry when My profile fails to load. On mobile, My profile refreshes when they return from editing (#70).
- Workers can scroll to every prompt and edit button on My profile on mobile (#70).
- Workers can add job categories to their profile, each with its own rate, travel distance, days available and an on/off switch, from My categories on web and mobile (#68).
- Applicants for your job are listed best fit first, by distance, rating, experience and reliability. New workers keep a place in the top five (#125).

- Clients have 30 minutes to pay after hiring. If payment times out, they can return to the applicant list and hire the same worker or choose another applicant (#95).

- Clients can review proof photos and confirm a job is done. If they wait, the job completes automatically after the release deadline. Workers can see the payout status in Booking detail (#99).
- Jeeker retries payouts automatically when a provider call fails (#99).

- Once a job starts, the worker can mark it done and add optional proof photos. Both people see the photos and the payment release date in Booking detail (#98). Retrying mark-done shows the latest booking status.

- Continue an unpaid booking from Booking detail. My bookings includes past bookings from roles you have since removed (#97).

- Open My bookings on web or mobile to see each booking's status and price. Open a booking to see its start time, who it is with and its address once payment is confirmed. Swipe or scroll the status tabs on narrow screens (#97).

- After checkout, clients can see when their payment is confirmed and return to the job. If confirmation takes longer, they can check again.

- Once payment is confirmed, Jeeker records the hire and marks the job filled (#93).

- From the applicant list, clients can review the job price, fee and total before opening checkout (#91).
- Each booking's payment record accepts one charge, one payout and one fee entry, plus any number of refunds, and a retried entry is recorded once (#94).
- Jeeker checks that payouts, fees and refunds stay within the amount held, and accounts for the full amount when settling a booking (#207).
- When reviewing applicants for your job, you can see their profile photos or an initial if a photo is unavailable (#211).
- Add or replace your profile photo from basic details on web or mobile (#211).
- Choose a country code when signing in. Jeeker formats your local phone number as you type (#210).
- Verified clients can open a list of applicants from their job details on web and mobile and see each applicant's offering details and note (#82).
- Verified workers can apply for a job type on their profile, preview what the client will see and add an optional note (#79).
- Workers can filter open jobs by category, distance, date and minimum pay, then open a job to see its details. Clients can add a suburb that workers can see before hire (#76).
- Workers can browse and search open jobs on web and mobile, with urgent jobs first and approximate distances from their location.
- In My jobs, clients can see how many people applied, edit a job before it has a booking, and cancel an open job before it has a booking.
- When posting a job, pick a date and start time, enter a rand amount and use plus or minus to set the number of workers.

### Technical changes

These notes end on 2026-12-25. Do not add to them. At release, the list of merged pull requests goes here (see `AGENTS.md`, Releases).

- #323 limits code requests per visitor address (10 an hour) and SMS in total (200 an hour) using `sign_in_attempts` rows. `429 rate_limited` adds `details.reason` `too_many_codes` or `sms_paused`. Config: `CLIENT_IP_HEADER` for the container behind a proxy. No migration.

- #322 adds a Twilio fallback for TextBee SMS in `adapters/phone.ts`. Config: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID`. No migration.

- #320 sends Brevo email over SMTP, adds Reply-To to routed email and renames the routed email variables. Set the `RESEND_*` and `BREVO_*` names in `docs/environments.md` before using `EMAIL_PROVIDER=routed`.

- #317 routes email through Resend and Brevo and delivers Jeeker-issued phone codes through TextBee and WAHA. Phone codes use the shared challenge flow and both channels share resend and wrong-code limits.

- #314 caps each shared in-process replay store at 10,000 entries subject to retaining in-flight work, expires completed replays after 24 hours, and releases database transactions before contacting sign-in providers.

- #315: `20261219175032_allow_email_check_after_role_switch.sql` drops the worker-role condition from `user_email_verified`.

- #307 allows verified email as a sign-in identity, stores pending email changes and adds a PostgreSQL attempt store shared by all API instances. Each email send authorizes one verification. Resending keeps the wrong-code limit for the same send window. Mobile linking throttles sends per account and destination.

- #310 adds `email_outbox` and transactional enqueue triggers with bounded retries through the #309 adapter. The worker clears terminal payloads and the GitHub schedule drains due email about every five minutes. The migration is `20261218054241_create_email_outbox.sql`.

- #309 adds Nodemailer SMTP, stateless verification codes and 15 local email previews. Event delivery follows in #310.

- #306 adds private user email storage, authenticated code endpoints and verification checks for apply, hire and checkout.

- #296 uses the latest cached chat metadata and merges durable send receipts with cached messages on web and mobile.

- #160 adds `POST /v1/me/delete` and migration `20261214111629_erase_accounts.sql` for account-bound sessions, booking safeguards and durable private-file cleanup receipts.

- #159 extends `GET/PATCH /v1/me` and adds migration `20261213224338_create_user_settings.sql` to constrain supported languages and notification choices and keep payment and cancellation notices enabled.
- #136 adds EAS-managed Android signing, remote build numbers and an internal-first submission profile. [Android release build runbook](docs/environments.md#android-release-build)
- #148/#149 update the shared booking detail snapshot after a successful mark-done request and preserve newer live reads.

- #148 adds durable, sign-in-scoped storage for the three offline writes and foreground replay through the existing idempotent endpoints. Financial actions and uploads require a connection.

- #149 adds a session-scoped read cache to the shared API client and applies one offline write policy across web and mobile. Browse refreshes after each location attempt, including repeated failures.

- #151 adds a compact job-list response, virtualized mobile results and API enforcement of the offering clip duration cap. See the [job-list performance check](docs/job-list-performance.md).

- #155 adds native applicant actions, scalable web form controls and posting-step focus, and tests accessible names and card actions.

- #161 adds migration `20261213205437_create_support_requests.sql` (`support_requests` with RLS and `close_support_request()`), the support request endpoints, permissions `support.requests.*` and the Help and admin Support requests screens.
- #154 shares browser colour resolution across web and admin, themes the mobile navigator and status bar, and adds a test for raw app colours.

- #158 restricts booking address responses, removes potentially sensitive log fields and gives every API 429 a `rate_limited` code and `Retry-After` header. A wrong-PIN lockout reports a retry delay of at least one second.
- Shared loading, empty, offline, error and eligibility components now cover the audited web, mobile and admin routes, with common request-state classification in the API client (#153).
- Mobile screens with prerequisite recovery links refresh their reads on navigation focus (#153).
- Web, mobile and admin screen-state retry controls invoke callbacks with no arguments (#153).

- #156 covers all registered endpoints with HTTP access tests and enforces role checks on earnings and payment reads.
- #157 adds a pgTAP catalog check for public-table RLS and per-policy test coverage, plus stronger cross-user and system-role assertions.

- #277 caps eligible drafts at 10 and AI list explanations at 60 calls per user per fixed hour on each API instance. Excess drafts return `429 rate_limited` with `Retry-After`. Lists return rules reasons after the allowance runs out.
- #127: `apps/api/src/adapters/ai.guard.test.ts` proves AI endpoints write no application, booking or rejection and that write endpoints need a session. Test only, no migration.
- #124: `POST /v1/jobs/{id}/draft-note` (reads only), `AiAdapter.draftNote`, `guardedNote`, `JobRepository.draftFacts`, `draftApplicationNote` in the API client and a Draft a note button on W-05 (web and mobile). No migration.
- #126: `GET /v1/jobs/{id}/applicants` cards gain `reason` (`ai` text or `rules` code `new_worker`, `close_by`, `well_rated`, `experienced`); `AiAdapter.applicantReasons`; shared `guardedReasons`; C-04 shows the line on web and mobile. No migration.
- #123: `GET /v1/recommendations/jobs` jobs gain `reason` (`ai` text or `rules` code); new `AiAdapter` in `apps/api/src/adapters/ai.ts`, `AI_PROVIDER=fake` in dev only. No migration.
- #111 adds `GET /v1/admin/reports` and `POST /v1/admin/reports/{id}/decision` under `admin.reports.decide`, `openReports` on `GET /v1/admin/overview`, migration `20261212200000_report_decision.sql` (`actioned` and `dismissed` on `report_status`, decision columns, `public.decide_report()` and `public.admin_open_reports()`, both security definer and limited to moderators and super admins) and the A-06 screen in `apps/admin`. No audit policy or notification kind changes.
- #119 adds `apps/api/src/admin-categories/` (`GET`/`POST /v1/admin/categories`, `PUT /v1/admin/categories/{id}`, requirement `POST`/`PUT`, under `admin.categories.manage`, all retry-safe), the A-08 screen `apps/admin/src/Categories.tsx`, and migration `20261212202000_category_admin.sql` with `public.save_category()` and `public.save_category_requirement()` (security definer, super admin only, audit row in the same transaction) plus a unique index on `lower(categories.name)`. `GET /v1/categories` now sends `Cache-Control: no-store`. No notification kinds and no `audit_log` policy changes.
- #118 adds `GET /v1/admin/users?q=`, `GET /v1/admin/users/{id}` and `POST /v1/admin/users/{id}/suspend` (`apps/api/src/admin-users/`), A-07 in `apps/admin/src/Users.tsx`, and migration `20261212201000_user_suspension.sql` with `public.set_user_suspended()` and `public.admin_user_history()` (pgTAP in `database/tests/user_suspension.test.sql`). `signedIn` refuses suspended users with `403 account_suspended` on every route except `GET /v1/me` and device removal.
- A-05 uses `admin.disputes.resolve` for the queue, detail and retry-safe decision. `resolve_dispute()` records the decision, balances the ledger, queues the existing payments and writes the audit entry in one transaction (#106).
- #121 adds the authenticated reconciliation task, `PaymentProvider.listTransactions`, finance-only alert and result reads, and the reconciliation migration and access tests. The daily scheduler runs at 02:17 UTC once configured.

- #101 adds `GET /v1/me/earnings` under `bookings.view`, which reads the worker's own ledger rows as `jeeker_app` (no migration), and the W-13 screens in `apps/web/src/Earnings.tsx` and `apps/mobile/src/Earnings.tsx`. A gated integration test checks the totals against the ledger sums.
- #96 adds `GET /v1/me/payments` and `GET /v1/me/payments/{id}/receipt` (client's own ledger `hold` and `refund` rows, under `bookings.view`), `PaymentItem` and `PaymentReceipt` in `packages/shared`, `listPayments` and `getPaymentReceipt` in `packages/api-client`, and the C-10 screens in `apps/web` and `apps/mobile`. No migration: `ledger_entries_api_select` already lets a booking party read their rows.
- #100 adds `POST` and `GET /v1/me/payout-account` under `payout_account.manage`, `PaymentProvider.registerPayoutAccount` with the fake in `packages/payments/src/testing.ts`, `502 provider_unavailable`, migration `20261212191000_create_payout_accounts.sql` (token only, no bank detail columns, own-row policies for active workers) and W-14 in `apps/web` and `apps/mobile`. The payout dispatcher is unchanged.
- #120 adds `GET /v1/admin/audit-log` (`admin.audit.view`), `GET /v1/admin/staff` and `PUT /v1/admin/users/{id}/admin-level` (`admin.levels.assign`), migration `20261212190000_open_audit_actions.sql` (a format check on `audit_log` action and target type instead of a list, and `public.set_admin_level()`) and the A-09 screen in `apps/admin`.
- #72 adds `GET /v1/admin/certificates/{id}/image` and `POST /v1/admin/certificates/{id}/decision` under `admin.certificates.decide`, certificates in `GET /v1/admin/verifications`, `409 requirement_missing` on apply, `requirements` on open job detail and migration `20261212170000_certificate_decision.sql` (audit actions, `certificate_approved` and `certificate_rejected` notices, pending count).
- #117 adds `GET /v1/admin/jobs/in-review` and `POST /v1/admin/jobs/{id}/decision` under `admin.jobs.decide`, the notification kinds `job_released` and `job_removed`, migration `20261212180000_job_review_decision.sql` and the A-04 screen in `apps/admin`.
- #66 adds `GET /v1/admin/verifications`, `GET /v1/admin/verifications/{id}/image` and `POST /v1/admin/verifications/{id}/decision` under `admin.verifications.decide`, the append-only `audit_log` (migration `20261212160000_create_audit_log.sql`), `pendingVerifications` on the admin overview and the A-03 screen in `apps/admin`.
- #67 adds `denialReason` (`packages/shared`) and `sendDenied` (`apps/api/src/http.ts`) so refused permission checks return `403 id_not_verified` for users who would pass at level 2. Both apps get `NotVerified.tsx`, used on the transacting screens. No migration.
- #116 adds `GET /v1/admin/overview` under `admin.cases.view`, tab-scoped console sessions, and a local demo super admin.
- #110 adds `users.block`, `GET`, `PUT` and `DELETE /v1/blocks/{userId}`, and migration `20261212142000_create_blocks.sql`. Apply, chat send, shortlist and hire return `409 blocked` when either person has a block in place.

- #109 adds `POST /v1/reports`, the shared `createReport` client and migration `20261212141000_create_reports.sql` for open reports and row-level access. Chat thread reads now include the other participant ID.
- #71 adds W-12, `GET /v1/me/certificates` and `PUT /v1/me/certificates/{requirementId}`, plus `20261212150000_create_certificates.sql` and a local Event setup requirement. Certificate photos use private storage. Admin review and the application check are tracked in #72.

- #65 adds S-06, keyed ID document uploads, status reads and the `id_documents` migration with row-level security. ID images use the private storage adapter and a dedicated object prefix.

- #105 adds S-13, party-only dispute and photo writes, and a dispute summary on booking detail. The dispute insert freezes the booking in the same transaction so automatic release skips it. Migration `20261212100000_create_disputes.sql` adds the table, policies and trigger.
- #80 adds `GET /v1/applications/mine` and retry-safe `POST /v1/applications/{id}/withdraw`. The existing PostgreSQL policies allow workers to withdraw their own pending applications.
- #104 adds `POST /v1/bookings/{id}/cancel` (idempotent, `quote_changed` on a stale amount), `apps/api/src/cancellations/` (one system transaction for the ledger, booking, queues and job, plus `RefundDispatcher`), the `create_booking_refunds` migration (refund outbox, narrow system grants, job transition guard, `cancellation` notice kind, role-first `guard_offering_update`) and `cancelBooking` in the shared client. S-12 confirms on web and mobile.
- #103 adds `GET /v1/bookings/{id}/cancellation-quote` and an S-12 preview on web and mobile. It reads the existing booking under party-scoped access and uses shared integer rounding. No migration.
- #108 adds migration `20261212130000_close_review_windows.sql`: `close_review_windows()` and the hourly pg_cron job `close-review-windows` publish lone reviews after the window, and `published_reviews` gains `author_first_name`. The worker profile returns `recent_reviews` (three, with author first name and date) instead of `reviews`. There is no task endpoint.
- #107 adds S-14 on web and mobile, a keyed booking review endpoint, and migration `20261212110000_create_reviews.sql` for review privacy, paired publication, the 14-day deadline and worker category averages. Open job detail computes the client rating from published reviews.

- #83 adds an idempotent, owner-scoped reject endpoint using the existing application policies, a shared five-second undo window.
- #114 adds the push device API, optional Expo delivery, one-minute per-instance test cooldown and `device_tokens` migration with row-level security. See [Android setup and verification](apps/mobile/README.md#verify-push-on-android-fr-22).
- #115 adds the `notifications` table with row-level security (own rows only, a counterparty-only insert policy and a system insert for the payment webhook), `GET /v1/notifications`, `POST /v1/notifications/read`, one unread chat notification per thread, and S-07 with a polled bell on web and mobile. Chat pushes use the localized job-title template. Mobile opens `data.path` from a tapped push, including cold start.

- #112 adds application-scoped chat endpoints, a row-protected `messages` table and foreground polling. Retrying a send with the same key returns the same stored message.

- #84 adds `POST /v1/applications/{id}/shortlist` for pending applications and includes `shortlisted` in the applicant list using the existing database column and access policies. C-04 disables navigation to C-05 until the write settles.
- #113 shares booking contact and address through one funding check, keeps phone numbers out of booking lists and uses opaque IDs for local fake accounts. The existing database policy supports the detail read.

- #69 adds an RLS-protected `offering_media` table, size and count limits, signed read URLs, and on-device photo compression and iOS clip export. Web plays clips inline and mobile opens the system player.
- `GET /v1/recommendations/jobs` ranks up to 20 eligible jobs using the existing fit score and returns the public Browse jobs fields. The local fake uses each offering's saved travel range and available days (#122).

- #70 adds `GET /v1/workers/{id}/profile` (public fields only, active offerings, signed photo link, 404 for non-workers and suspended users), `getWorkerProfile` in the API client, and S-10 and W-09 on web and mobile.
- #70 retries the failed account or profile request on W-09 and fetches the mobile profile on screen focus.
- #70 puts the W-09 prompts and actions inside the mobile scroll view and shares the in-memory offering store with profiles in the local API.
- #68 adds `GET /v1/me/offerings` and `PUT /v1/me/offerings/{categoryId}` in `apps/api/src/offerings/`, with W-10 and W-11 in each app's `src/Offerings.tsx`. No migration.
- #125 orders `GET /v1/jobs/{id}/applicants` by a pure score in `apps/api/src/matching/score.ts`, with weights in `packages/shared/src/constants.ts`. The response shape is unchanged.

- #95 sets payment deadlines from `money_config`, sends them to checkout, cancels overdue unpaid bookings through pg_cron, and blocks expired checkout and hire replays. A partial index enforces one live booking per application.

- #99 adds a transactional payout queue and minute-by-minute PostgreSQL release scheduling with daily run-history cleanup. Test payouts use the fake provider while live destinations and TradeSafe transfer confirmation are pending.
- #99 caps payout attempts at eight and isolates settlement failures within the automatic release sweep.

- #98 adds the mark-done and proof photo endpoints and stores the database-calculated release deadline on the booking. The scheduled release job is tracked in #99.

- Booking checkout resume reuses the original payment provider key and checks the client and booking status before requesting the checkout URL (#97).

- #97 adds S-11, W-07 and C-08 with two party-scoped booking reads through `jeeker_app`, repository and service address filtering, client-only fee and total fields, and shared status grouping.

- #207 adds system-only booking settlement writes, a ledger outflow cap and a database check for the booking fee. Every ledger insert locks the booking. Terminal states are final, completion without refunds uses the quoted split, and new outflows require a provider event ID.

- #92 adds C-07 booking-status polling on web and mobile, a checkout return URL from `WEB_ORIGIN`, and a local fake checkout that posts signed payment events.

- The payment webhook uses one system transaction for the hold, booking funding, applicant hire and job status. Migration `20261209134128_let_system_fill_jobs.sql` grants the system role job-status updates (#93).

- The hire endpoint commits one live booking per job before calling the payment provider (#91). The database sets the payment deadline when the booking is created (#95).
- Migration `20261209111028_add_ledger_entry_limits.sql` adds a booking lookup index and unique per-booking hold, release and fee entries. The API ledger repository uses a dedicated `jeeker_system` pool and distinguishes identical retries from conflicts (#94).
- `GET /v1/jobs/{id}/applicants` includes a short-lived signed photo URL when available and keeps the response uncached (#211).
- `PUT /v1/me/photo` uploads to private Google Cloud Storage. `GET /v1/me` returns a signed read URL (#211).
- S-02 uses shared phone metadata for country detection, formatting and possibility checks on web and mobile (#210).
- `GET /v1/jobs/{id}/applicants` joins application, worker and offering details in the owner's database context. The list excludes withdrawals and orders applications by time and ID (#82).
- `POST /v1/jobs/{id}/applications` uses the existing retry key handling and user-scoped transaction. Open job detail adds the caller's application status and active offering. `GET /v1/me` supplies the first name for W-05 (#79).
- `GET /v1/jobs/open` accepts filters and `GET /v1/jobs/open/{id}` uses the existing browse permission. Migration `20261208233000_add_job_area.sql` stores the optional suburb. Client rating is null until reviews exist (#76).
- W-02 uses `GET /v1/jobs/open` with caller-scoped reads, literal search and cursor paging. The feed omits addresses and rounds displayed distances to 100 metres (#75).
- Web and mobile C-01 and C-03 use owner-scoped job reads and retry-safe edits and cancellation. Both actions require zero booking rows (#74).
- Web and mobile C-02 use reusable form controls and share the same calendar and half-hour slot helpers (#73).
- Clients can post a job in four steps on mobile and web through `POST /v1/jobs`, with the 15% fee shown in whole cents; job categories come from `GET /v1/categories` (#73).
- Sign-in, role choice and basic details now save to the real database instead of memory, and the date of birth cannot be changed once saved (#192).
- All local checkouts and worktrees now share one local database container (#193).
- New users enter their name and date of birth after choosing a role, and anyone under 18 cannot finish signing up (#64).
- Sign-in with a phone number and a one-time PIN is built on mobile and web (#61). Codes are sent by SMS through TextBee, with Twilio as the fallback, or by WhatsApp through WAHA (#317, #322).
- New users can choose to be a client, a worker or both, and change it later, through `POST /v1/me/roles` and the role choice screen (#62).
- Groundwork for a shared test environment on Vercel with a Supabase-hosted PostgreSQL database; goes live once the accounts and secrets exist (#46).
- The API now has one permission check used by every endpoint, and `GET /v1/me` returns the signed-in user's roles, level and permissions (#63).
- The API can now receive a payment provider message and check its signature (#54). When the message confirms a payment, the API funds the booking, records the hire and marks the job filled (#93).
- A fresh local database can be seeded with fake data, and the API uses types generated from the real schema (#50).
- Every pull request now runs the database migrations and access-rule tests in GitHub Actions (#45).
- Mobile and web show the animated Jeeker logo while the app starts, or the still logo when reduced motion is on (#168).
- Every pull request now runs lint, typecheck and tests in GitHub Actions (#44).
- The API builds into one file and runs in a Node 22 container as a non-root user; `GET /health` answers 200 (#43).
- Mobile, web and admin read colour, type, spacing and radius only from `@jeeker/design-tokens`, in light and dark (#51).
- Payment code now goes through one provider interface with a test fake (#52). TradeSafe is the chosen provider; as of 2026-12-23 its adapter is not built (#225) and live payments are off.
- The database now enforces who may read and change each core record, and ledger rows can never be edited or deleted (#49).
- First database schema: users, categories, offerings, jobs, applications, bookings and the ledger, with money stored as whole cents (#48).
- Every app and package is now a real workspace package that installs, type-checks, lints and tests from a fresh clone. Lint blocks imports that break `docs/repo-map.md` (#42).

## [0.1.0] - 2026-12-08

### What's new

- No app yet. This release is the plan: what Jeeker does, how it looks on phone and web, and how the team builds and ships it.

### Technical changes

- Monorepo scaffold, agent rules, Claude Code config, local database setup and product docs (#2).
- Design v2: one token set, page designs for mobile, web and admin, logo loading and error animations (#167).
- Branch model `develop` -> `staging` -> `main`, hooks on all four protected branches, release tags from `VERSION`.

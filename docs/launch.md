# Sprint 12 launch pack

The goal is for invited clients and workers to complete real jobs. Use the
[roadmap](roadmap.md) ready and done checklists for work in this pack.

## #128 Closed beta brief

Invite a small group of clients with real one-time jobs and workers who can
do them. The beta is invite only. Keep public sign-up closed.

Test the full flow on mobile and web. A client posts a job, a worker finds
it and applies, and the client reviews applicants and hires. Check that
the worker can mark the job done, the client can confirm it and the worker
receives the payout. Start real beta payments only after the team completes
the check in #129. Use test mode to check cancellations, refunds and errors.

To report a problem, open **Help → Contact support** (S-17, #161). Choose a
category and say what you did, what you expected and what happened. Include
the device or browser and the time if you can.

Do not forward invites, share accounts or PINs, or include ID photos, bank
details or another person's private information in feedback. Do not use
made-up jobs or test cards in the live flow.

- [ ] Invited users have accounts and are verified.

## #129 Live payments switch

**Blocked by #225 and #100.** Keep live payments off until the TradeSafe
adapter and its open questions are resolved and #100 provides real payout
destinations. A saved payout account in test mode does not meet this gate.

- Open: TradeSafe's answers and late payments (#225). The product owner
  decides. See [Decisions](decisions.md#open).

### Preconditions

- [ ] The deployed adapter creates checkout sessions, verifies payment and
  transfer webhooks, sends payouts and refunds, and lists transactions.
- [ ] TradeSafe test mode proves funding, release, payout, cancellation and
  refund, including checkout expiry, late payment and repeated webhooks.
- [ ] The team's worker has a real payout destination. Check each beta
  worker's destination before they take a live job.
- [ ] The API has the live provider setup and webhook secret. Booking
  release and unpaid expiry jobs are active. A long-lived payout dispatcher
  has a direct or session-pooled `SYSTEM_DATABASE_URL` for PostgreSQL
  `LISTEN`. The API has both `DATABASE_URL` and `SYSTEM_DATABASE_URL`.
- [ ] Support and finance know who will act on payment failures.

### Switch and verify

1. Keep access within the team for the first live job. Confirm API health
   and that TradeSafe can reach the webhook.
2. Set `PAYOUTS_LIVE=true` and `REFUNDS_LIVE=true` in the live API
   environment. Set the GitHub Actions repository variable
   `RECONCILIATION_API_URL` to the live API's HTTPS origin. Give the API
   and scheduler the same `TASKS_SECRET`. See [Environments](environments.md).
3. The team pays for one real job and pays out the worker first. Post,
   apply, hire and pay. Check that a verified provider webhook funds the
   booking. Do the job, mark it done and confirm. Check the ledger, the
   TradeSafe transfer confirmation and receipt at the worker's destination.
4. Check that reconciliation covers that payment and payout. Keep live
   beta jobs on hold if any step fails. Record the failure on the support
   board and check pending transfers before retrying the flow.
5. Open live jobs to invited testers once the team job and payment check
   pass.

### Daily payment check

The [scheduled check](environments.md#scheduled-payment-reconciliation)
runs at 02:17 UTC for the previous UTC day. Finance checks the workflow
result in GitHub Actions and reviews **Payment alerts** in the staff
console. Check that the run succeeded and that TradeSafe and the Jeeker
ledger agree. File any failed run or difference on the support board and
leave the payment gate unchecked until the check is green.

On the same visit, finance opens **Failed payments** (A-11), because no message
announces a new one. Find out at the provider why it refused, then use **Send
again**. If someone has paid the money by hand, do not send it again. While
`REFUNDS_LIVE` or `PAYOUTS_LIVE` is off, a payment that is sent again leaves
the list but waits until the switch is on.

## #130, #131, #132 Beta feedback and triage

1. Staff review incoming requests in **Support requests** (A-10). Find an
   existing GitHub issue or file one with the affected screen, app version,
   device, steps, expected result and actual result. Remove private details
   from the issue and its attachments. Add the issue to the support board.
2. The product owner triages each item with the team and records one
   outcome on the issue:
   - **Must fix before launch.** Write a test that catches the problem.
     Verify the fix and record the result before marking it done.
   - **After launch.** Keep the issue in Backlog with the reason it can wait.
3. For fixes, use the roadmap ready checklist. Name the screen, endpoint
   and requirement where they apply, write acceptance steps and keep the
   task within three days. Use the roadmap done checklist to verify fixes
   and get product owner acceptance.

## #134 Store listing

**Google Play app name**

Jeeker

**Short description**

Post one-time jobs or find and apply for work near you.

**Full description**

Jeeker helps people post and find one-time jobs.

As a client, post a job with a date, place and price. Review applicants'
profiles, shortlist people and chat about the job. Open your bookings to
see what's coming up and confirm when work is done.

As a worker, build a profile with the categories you work in. Add photos or
short clips of your work, browse jobs nearby and apply for the ones that
suit you. See your applications and bookings in one place.

Use Help to send the Jeeker team a support request.

**Screenshots to capture** from the Android release build with sample data:

- W-02 Browse jobs
- W-04 Job detail
- S-10 Worker profile
- C-02 Post a job
- C-04 Applicants
- S-11 Booking detail

See [Screens](screens.md) for screen IDs. Use
[apps/mobile/assets/icon.png](../apps/mobile/assets/icon.png) as the icon source.

## #135 Data safety declaration draft

Privacy policy link: Open: policy URL from product owner

This draft uses the [database schema](database.md) and the implemented
support flow (#161).
The table lists who can receive or see data, including other users and
staff. Confirm Google Play's sharing answers for the release build.

The intended request route is in-app account deletion in Settings (S-16,
#160). Confirm it works before submission. The deletion column marks
records to review for removal or retention when a request is made.

| Data collected | Purpose | Who receives or can see it | Required or optional | Encrypted in transit | Deletion on request |
| --- | --- | --- | --- | --- | --- |
| Phone number, email address, one-time codes and session data | Sign-in and account access | Jeeker and the service that sends the code: TextBee or Twilio for SMS, WhatsApp through WAHA, Resend for email. Booking parties see the phone number when allowed | Phone number or email address required for sign-in. Both required to apply, hire or pay | Verify live API and sign-in links | #160. Confirm provider handling |
| Number of the Google account | Sign in with Google, on the web and in the Android app. In the app, the rest of Google's answer (email address, name, picture) passes through the API, neither read nor kept | Jeeker. Google learns that the person signs in to Jeeker | Optional | Verify live API and sign-in links | Removed with the account (#160), or when the person removes Google in Settings (#165) |
| Account ID, country, name, date of birth, roles and account status | Run accounts, check age and control access | Jeeker. Other signed-in users see limited profile details | Required for account setup, as applicable | Verify over HTTPS | #160 |
| Profile photo | Show a profile image | Signed-in profile viewers and Google Cloud Storage | Optional | Verify API and storage links | #160, including stored images |
| ID photo, review status and reason | Verify identity | Private storage and authorised verification staff | Required for verified beta users | Verify API and storage links | #160. Retention open |
| Category certificate and decision | Check that a worker meets a job's requirements | Private storage and authorised verification staff | Required for categories that need it | Verify API and storage links | #160. Retention open |
| Worker categories, rate, travel limit and profile activity, including ratings, completed jobs and cancellations | Show and match profiles | Jeeker and eligible profile viewers | Required for an offering where applicable. Rate optional in schema | Verify over HTTPS | #160 |
| Worker base location and device location | Find and rank nearby jobs | Jeeker. Others see distance where shown | Base location required for an offering. Device location used for nearby browsing | Verify over HTTPS | #160. Confirm what location inputs persist |
| Portfolio photos and clips | Show examples of work | Profile viewers and storage provider | Optional | Verify API and storage links | #160, including stored media |
| Job title, description, schedule, category, price, worker count and status | Post and find jobs | Jeeker, the client and eligible job viewers | Required to post | Verify over HTTPS | #160. Booking history retention open |
| Job coordinates, exact address and public area | Match nearby jobs and get the worker to the site | Jeeker and client. Eligible workers see area or distance. The assigned worker sees the exact address during the active funded booking | Address and coordinates required. Area optional | Verify over HTTPS | #160. Booking history retention open |
| Applications, shortlist decisions and optional notes | Apply and review candidates | Applicant and hiring client, with access based on role | Required when applying or reviewing. Note optional | Verify over HTTPS | #160 |
| Booking parties, dates, status and proof photos | Track work and confirm completion | Booking parties, authorised case staff and private storage for proof photos | Booking record required for a hire. Proof photos optional | Verify API and storage links | #160. Booking and proof retention open |
| Checkout details and payment, fee, refund, payout, ledger and reconciliation records | Take and account for payments | TradeSafe for provider payment data. Jeeker shows relevant records to booking parties and authorised finance staff | Required for the relevant payment action | Verify API, checkout and webhook links | #160. Ledger is append-only. Retention open |
| Worker bank details and payout account token | Set up a payout destination | TradeSafe receives bank details. Jeeker stores the token and does not store the bank details | Required for live worker payout | Verify API and TradeSafe links | #160. Confirm provider handling and token retention |
| Chat text, sender and timestamps | Discuss a job | Applicant and client. Authorised case staff can see chat as part of dispute evidence | Optional | Verify over HTTPS | #160. Case evidence retention open |
| Notifications, preferences and device push token and platform | Deliver job and account updates | Jeeker and the account holder. Expo Push Service receives push delivery data when enabled | Notices generated by activity. Push is optional | Expo adapter uses HTTPS. Verify release setup | #160, including device registrations |
| Stars and review comment | Share feedback about completed work | Booking parties and eligible profile viewers where published | Review optional. Stars required if submitted. Comment optional | Verify over HTTPS | #160 |
| Reports, block records, dispute reasons, evidence and decisions | Handle safety issues and disputes | Authorised staff see reports and cases. Booking parties see their dispute. Block settings are private to the user | Optional. Details depend on the action | Verify API and storage links | #160. Case retention open |
| Support category, message, optional booking link and closure details | Answer support requests | Jeeker support, moderators and super admins in A-10 | Optional. Category and message required if sent | Verify over HTTPS | #160. Support history retention open |
| Staff action, actor and target IDs, reason and timestamps | Audit admin and money actions | Authorised Jeeker staff | Recorded when an audited action occurs | Verify over HTTPS | #160. Audit log is append-only. Retention open |

- Open: engineering lead verifies encryption in transit across the live
  app, API, database, storage and providers before any store declaration.
- Open: how long payment records, audit logs, private uploads and copies held by
  providers are kept. The product owner decides with legal. See
  [Decisions](decisions.md#open).
- Open: product owner confirms the recipients for the final declaration.
  They include the code senders in the table and Brevo, which sends
  payment and update emails (#317, #322).
- Open: Google checks the app name, the logo and the policy links before real
  users can sign in with Google (#159).

## #137 Launch checklist and go/no-go

- [ ] Invited clients and workers completed real beta jobs. Record the beta
  results and close every must-fix issue with a passing test.
- [ ] The product owner has seen and accepted the release flow. Check an
  entry-level Android phone and desktop web, including light and dark mode
  and loading, empty, offline and error states.
- [ ] Legal sign-off is recorded (#133), including the privacy policy and
  final data safety answers.
- [ ] The release has store approval (#136).
- [ ] The team job was paid and paid out, and the daily payment check is
  green. Link the reconciliation run.
- [ ] Support cover is confirmed. Named staff can read A-10, triage the
  board and handle payment alerts.
- [ ] Record a go or no-go decision. Choose no-go if any gate is open.

**Decision record**

| Field | Entry |
| --- | --- |
| Date | YYYY-MM-DD |
| Decision | Go / No-go |
| Who | Name and role |
| Reasons | Gate results, evidence links and any blockers |

Open: product owner names who records the decision and who covers support.

## #139 Support board

Use a GitHub Project kanban for bugs and admin work.

| Column | When to use it |
| --- | --- |
| Backlog | New or queued work |
| In progress | An assignee is working on it. WIP limit 3 |
| Done | The fix is verified or the admin action is complete |

Staff turn actionable support requests from A-10 into issues. Add beta
issues from triage and failed payment checks from Actions or **Payment
alerts**. Add or link one issue per problem, keep private details in the
staff console, and record the outcome on the issue.

The product owner triages and orders the backlog. Support reviews incoming
requests and finance reviews payment failures. Open: product owner names
the staff covering those roles.

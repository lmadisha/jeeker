> **Archived 2026-12-25. Replaced by [docs/decisions.md](../decisions.md).** Nothing is added here any more.

# Business decisions

Decisions that change cost, scope, risk, process, or who the app answers to,
including how the app is built. Narrative, newest first. `decisions.md` is the
one-line log; this file is the story you would show a founder or investor.

Format per entry: had → have → why → cost or saving → open.

---

## 2026-12-24 — Promotions get a merge commit, issue branches are squashed (#346)

Had: `AGENTS.md` said that every pull request is squash-merged, and gave no
reason. Both promotions so far used a merge commit anyway.

Have: `AGENTS.md` says that issue branches are squash-merged and that promotions
(`develop` to `staging`, `staging` to `main`) get a merge commit.

Why: a squash keeps one commit per task on `develop`, which is easy to read and
to take back. On a promotion it hides which commits were promoted, so the next
one conflicts. The test is in `decisions.md`.

Cost and risk, as of 2026-12-24: no new service. Nothing enforces the merge
method. For a private repository, GitHub offers that only in a paid plan.

Open: nothing.

---

## 2026-12-24 — Merged migrations are locked at the commit and in CI (#344)

Had: only Claude's edit tools refused to change a merged migration. The shell,
scripts and Codex could change one, and CI did not check it. A formatter also
rewrote whole files after a small edit, so sessions edited through the shell,
where that refusal does not work.

Have: a commit that changes, removes or renames a merged migration is blocked,
whatever edited the file, and CI fails on it. The automatic formatter is gone.

Why: databases have already run a merged migration. If it changes later, a new
database no longer matches the live one.

Cost and risk, as of 2026-12-24: no new service. This closes a gap, not an
incident: none of the 42 migrations changed after its merge. No tool keeps the
code style the same now. Most files never followed the formatter anyway.

Open: nothing.

---

## 2026-12-24 — Every agent can read who plans, builds and reviews (#338)

Had: the owner decided on 2026-12-08 that Claude plans and reviews and Codex
builds, and on 2026-12-13 who builds when Codex reaches its usage limit. Only
Claude's private memory on the developer Mac held this.

Have: `AGENTS.md` says it. It also says that a pull request needs a Codex review
before it is merged or called ready, and that a notice about the usage limit is
not a review.

Why: Codex and Claude both read `AGENTS.md`. Only Claude reads its memory.

Cost and risk, as of 2026-12-24: no new service. A pull request can wait until
Codex's limit resets.

Open, with lmadisha: whether another review may stand in when Codex has reached
its limit. Until then: wait for the reset, or ask.

---

## 2026-12-23 — The command guard checks the env file that `dbmate` uses (#336)

Had: the guard from #328 did not look into `.env`. `dbmate` takes the database
address from there when the command names none, so a live address in that file
would have gone unnoticed. 19 of 9,427 past agent commands got their address
that way (count from the session logs on the developer Mac).

Have: the guard looks up the address `dbmate` would use and blocks the command
when that database is not local.

Why: a migration can change or delete live data, and cannot always be undone.

Cost and risk, as of 2026-12-23:
- The guard now opens a file that holds secrets. It uses one setting, stores
  nothing and never shows the address. Agents still may not read `.env`.
- It covers `dbmate` only. A script that reads `.env` itself is not checked.

Open: nothing.

---

## 2026-12-23 — A tested command guard for the coding agents (#328)

Had: a script checked each command Claude Code ran by matching text. On 34
sample commands it got 24 wrong. It let through a push to `develop` and a
connection to a live database, and it blocked harmless text. Codex had no guard.

Have: the guard reads a command the way a shell does, allows local databases
only, and blocks a command when the guard itself cannot run. The same script is
set up for Codex. CI tests it on every pull request.

Why: one wrong command can overwrite shared history or change live data.

Cost and risk, as of 2026-12-23:
- No new service or package. It needs Python 3, which the developer Mac and the
  CI machines already have.
- It takes about 30 milliseconds per command, and 50 for a commit or a push.
  The old one took 23 and 30.
- It stops mistakes, not a determined agent. It cannot see through variables,
  `.env` files, aliases or scripts, so the git hooks stay as the second check.

Open, with lmadisha: trust the project and approve the hook with `/hooks` in
Codex. Until then Codex runs without the guard.

---

## 2026-12-23 — Recurring jobs stay out of version 1 (#332)

Had: two documents disagreed. `decisions.md` said from 2026-11 that recurring
jobs are supported but secondary. `requirements.md` left scheduling for them out
of version 1.

Have: version 1 is for one-time jobs. A client can rehire the same worker
instead.

Why: the owner chose this. The requirements, the features list and the code
already work this way.

Cost, as of 2026-12-23: a client with weekly work posts a new job each time. The
direct offer to a past worker (FR-13, C-11) is not built yet, so the worker has
to apply again.

Open: none.

---

## 2026-12-23 — The repository holds the product docs (#332)

Had: `docs/README.md` named a Claude Doc as the source of truth and called the
repository files copies. Since 2026-12-08, 109 commits have changed `docs/`
directly.

Have: the files in `docs/` are the source of truth. The Claude Doc is an older
copy and can be out of date.

Why: the owner chose this. A document changes in the same pull request as the
code it describes.

Cost, as of 2026-12-23: `database.md` and `roadmap.md` still point to a drawing
and a chart in the Doc, and those may be out of date.

Open: none.

---

## 2026-12-22 — Limits on one-time code requests (#323)

Had: each number had a resend wait, but nothing limited one visitor across many
numbers, so someone could run up the SMS bill.

Have: one internet connection can ask for 10 codes an hour across SMS, WhatsApp
and email. Jeeker sends at most 200 SMS codes an hour in total; WhatsApp and
email keep working when that is reached. SMS stays open to every country.

Why: the owner chose these three. The limits cap the bill without shutting out
people with foreign numbers.

Cost and risk, as of 2026-12-22:
- No new service or table. The counts use the sign-in attempt store.
- People on one mobile network can share an address, so 10 an hour can block
  real people.
- 200 an hour is still up to 4,800 SMS a day if someone fills it every hour. A
  spending alert in Twilio would show that early.
- An attacker using several addresses can use up the 200 and pause SMS for
  everyone until the hour ends.
- The hours are fixed, so up to twice a limit can pass around the turn of an
  hour.

Open, with lmadisha: watch how often real people are refused and change the two
numbers if needed. In force: 10 and 200. A container behind a proxy needs
`CLIENT_IP_HEADER` set.

---

## 2026-12-22 — Twilio as the SMS fallback (#322)

Had: SMS codes went through TextBee only, from one Android phone and SIM. If
that phone was off, out of credit or out of signal, SMS codes stopped.

Have: Twilio sends the SMS when TextBee refuses it or cannot confirm within 6
seconds that the phone sent it. WhatsApp is unchanged.

Why: the owner chose Twilio as the fallback, so sign-in by SMS does not depend
on one phone. The 6 second wait keeps the whole send under the API's 30 second
limit.

Cost and risk, as of 2026-12-22:
- Twilio charges per SMS.
- A slow TextBee send can deliver after Twilio has sent too. The person gets the
  same code twice.
- Asking for an SMS code now waits for TextBee to confirm, about 3 seconds when
  its phone is working and up to 6 when it is not, plus the Twilio request.
- `POST /v1/auth/pin` needs no sign-in and accepts any international number, so
  someone could run up the Twilio bill. Each number has a resend wait, but
  nothing limits one visitor across many numbers. #323 tracks the limit (added on
  2026-12-22, see the entry above).

Tested on 2026-12-22: with TextBee simulated as failed, Twilio delivered a live
code to a South African number in about 6 seconds.

Open, with lmadisha: allow only the countries Jeeker serves in Twilio's SMS geo
permissions, and set the three `TWILIO_*` variables on the hosted API.

---

## 2026-12-22 — Brevo over SMTP, replies to support (#320)

Had: the API called Brevo's HTTP API with an API key, and replies went to the
sending address (`security@auth`, `payments@notify` or `updates@notify`).

Have: Brevo email goes over SMTP with TLS, using the SMTP login the owner's
setup issues. Every routed email sets Reply-To to `support@jeeker.co.za`, a Zoho
inbox. The senders and which email each one sends are unchanged.

Why: the code now matches the credentials and variable names in the owner's
email setup. The HTTP API was rejected because it needs a second kind of Brevo
key for the same result.

Cost and risk, as of 2026-12-22:
- Support receives replies to automated emails, so that inbox needs someone
  watching it.
- No live email has been sent through Resend or Brevo from Jeeker yet. Inbox
  placement is unknown.

Open, all with lmadisha: create the Resend key and Brevo SMTP key, confirm the
Zoho free plan before 2027-01-05 and settle its five-user limit against six
mailboxes, then test delivery. DMARC stays at `p=none` until then. Bounce and
complaint handling is not built.

---

## 2026-12-21 — SMS, WhatsApp and routed email (#317)

Had: phone codes waited on an SMS provider that was never chosen, so in
production an email-only account could not add a mobile number, apply, hire or
pay. All email went through one SMTP relay.

Have: Jeeker issues phone codes itself and sends them by SMS through TextBee or
by WhatsApp through WAHA. The person picks the channel on the phone screen. Email
is split by message type: Resend sends sign-in codes and account security
notices, Brevo sends payment emails and other updates from separate senders.
Zoho Mail keeps the business inboxes (info@, support@, accounts@, privacy@) and
sends nothing for the app.

Why: the owner chose these providers. One Jeeker-issued code keeps the same
expiry, resend wait and wrong-code cap for SMS, WhatsApp and email. Separate
sending subdomains protect code delivery if bulk mail is marked as spam.

Cost and risk, as of 2026-12-21:
- TextBee sends from one Android phone and SIM. If that phone is off, out of
  credit or out of signal, SMS codes stop. The SIM's carrier rates apply to
  every code.
- WAHA drives WhatsApp Web; it is not the official WhatsApp Business API.
  WhatsApp can ban the number, which stops WhatsApp codes. People can still
  use SMS.
- Three email accounts to run (Resend, Brevo, Zoho) instead of one relay.

Open: lmadisha sets up the TextBee phone, hosts the WAHA server, verifies the
sending domains in Resend and Brevo, and adds the new names to `.env.example`.
Until a channel's env vars are set, that channel returns "sign-in unavailable".

## 2026-12-21 — Sign-in reliability (#314)

Sign-in now commits resend and verification reservations before contacting
SMS or email providers. A slow provider leaves connections available for other
requests. A failed send still uses the resend interval to limit repeated
delivery attempts. Shared response replays use bounded memory, so an older
retry can reach the endpoint again. See the [API retry contract](../api.md#conventions).

## 2026-12-18 — Email sign-in (#307)

People can create an account with an email code and wait until they apply,
hire or pay to add and verify a mobile number. The owner approved releasing
the database, API, mobile, web and admin changes together. The existing
verified email still receives sign-in codes and receipts while a new address
awaits confirmation.

The existing SMTP relay sends the codes. PostgreSQL shares resend and wrong-code
limits across API instances. The owner, lmadisha, still needs to choose a
production SMS provider. Until then, production email-only accounts can sign
in and browse. Adding a mobile number, applying, hiring and paying remain
unavailable for those accounts.

## 2026-12-18 — Event email (#310)

The owner approved sending all 13 event kinds together. This brings email into
scope after #115 and extends the existing #159 delivery preferences. Payment
and cancellation stay enabled, as do event kinds without a switch. Only the
client gets the payment receipt for the total charged.

An account holder gets email on suspension and restoration, reversing #118.
A reporter gets a generic update after staff act on or close a report, reversing
#111. Report subjects, targets and staff notes stay private. The deletion
confirmation keeps the previous verified address in its delivery row until
delivery succeeds or gives up.

Delivery uses #309's existing SMTP transport. The API worker incurs one
database check and an SMTP attempt per claimed message. See the
[database delivery rules](../database.md#event-email-outbox) for retry and retention. The Vercel deployment uses the existing scheduler configuration for a best-effort sweep about every five minutes.

## 2026-12-18 — Sending email (#309)

Email codes previously went through the development sign-in fake. Jeeker now
uses a separate SMTP adapter, as in MaidServSA, and derives verification codes
that any API instance can check. This supersedes the #306 email code provider
decision below. The 15 templates share translated copy and only the verification
code is sent in this issue. Lifecycle email delivery follows in #310.

**Cost.** The owner will choose an SMTP relay account. As of 2026-12-18,
there is no account or relay cost.

**Open.** lmadisha owns the mail host decision. The current defaults are
fake delivery in development and `503 email_unavailable` in production.

## 2026-12-17 — User email and email sign-up (#306, #307)

Jeeker knew users only by phone number. TradeSafe, the escrow provider, needs a
full name, email and mobile number for every buyer and seller, so payments could
not be built without an email. The owner chose to collect each user's real
address, so TradeSafe's receipts reach them directly, and to confirm it with a
6-digit code. People can still browse with an unconfirmed address but must
confirm it before applying, hiring or paying. The owner also asked for sign-up
by email instead of phone; that is a separate piece of work (#307), and anyone
who signs up by email will have to add and confirm a mobile number before money
moves. No new cost yet: codes go through the same sign-in provider slot as the
phone PIN, which is still unchosen. Open: the sign-in provider must be able to
send email codes as well as SMS (owner: lmadisha; default until chosen: codes
work only in local development).

## 2026-12-16 — Account deletion limits (#160)

Review found two gaps the deletion design had left open. Erasure removed the
payout destination from Jeeker, but the recipient stays registered at TradeSafe.
Suspended and staff accounts got a refusal with no stated reason. The owner
decided to accept TradeSafe's own retention of the recipient rather than add a
provider call, and to keep self-service deletion closed to suspended and staff
accounts, which go through support instead. No new cost. Open: support needs a
written process for these erasure requests (owner: lmadisha; default until
then: handled case by case).

## 2026-12-14 — Account deletion (#160)

Previously, account access followed the verified phone number. The owner chose
to revoke old sessions at erasure and permit a clean registration after a fresh
PIN. The signed-in account can request erasure from Settings once bookings and
settlement are clear. The ledger and immutable audit records stay, with
[exceptions for retained content](../database.md#account-erasure). The existing
API and database handle cleanup retries. The owner still needs to verify the
deployed auth provider and private-bucket retention settings before enabling
deletion in a hosted environment.

## 2026-12-14 — Settings and notification choices (#159)

Jeeker previously delivered every supported type of notice by default. Users
can now mute optional types for both push and the in-app list. The coordinator
decided on 2026-12-14 to keep payment and cancellation notices always enabled
so users hear about these events even if they mute other notices. Settings saves English
now and allows more options as translations are added. This uses the existing
API and database. The owner still needs to approve the terms, privacy and
cancellation policy URLs. Until then, terms and privacy stay hidden and
Settings offers the existing cancellation summary.

## 2026-12-16 — Android release builds (#136)

EAS now provides dedicated preview and store builds and holds the upload keystore, saving maintainers from distributing it locally. Internal testing lets testers install the store bundle before public review. The mobile maintainer and Play Console release owner will run the first build and submission. [Android release build runbook](../environments.md#android-release-build)
## 2026-12-14 — Offline actions (#148)

With [offline content](#2026-12-14--offline-content-149) in place, a signed-in
person can now confirm an application, send a text message or mark their work
done offline. Web uses browser local storage and mobile uses the app's
document directory. The store is scoped to the current sign-in and clears on
sign-out. It holds up to 50 waiting actions and undismissed refusals combined.
A waiting record keeps its request key, target and any application note or
message text until the API accepts or refuses it. A refusal keeps only the
record identifiers and error codes until dismissal.

The open app retries eligible actions after it can reach the API. Each retry
uses the original key and the existing server checks. The user confirms each
queued action when they enter it. Checkout, release payment, other financial
actions and uploads still require a connection. This uses existing device
storage and API endpoints.

## 2026-12-14 — Offline content (#149)

Previously a failed read could replace the last loaded content. The shared
API client now keeps snapshots of signed-in marketplace reads, including jobs,
applications, applicants, bookings, earnings, payment summaries, conversations,
notifications and the account context those screens use. It keeps up to 64
entries and limits the serialized snapshot to 262,144 UTF-16 code units.
The web stores it for the life of the tab and mobile uses Expo’s app cache
directory. Entries expire after 24 hours and are pruned when the store is used.
A new sign-in replaces the previous scope and sign-out clears its snapshots.
Browse remembers the displayed results across loaded pages without recording
the search terms or device GPS coordinates in its cache key.

Bank details, ID documents, certificate and payout-account reads, private
photo and media links, booking addresses and contact details, dispute
summaries, receipts, cancellation quotes, and staff reads stay out of the
snapshots. The category catalogue still requires a live read (#119), as does
payment confirmation. The cache adds no storage dependency or backend cost.
The browser needs an already loaded app page to read its local data when
offline. Mobile checks the API when the app returns to the foreground.

Background sync is outside this slice. [#148](#2026-12-14--offline-actions-148)
records the three writes that can wait on the device.

## 2026-12-14 — Job list delivery (#151)

The apps now request only the fields they show in the worker job lists. Selecting a job loads its description. The web app no longer prefetches each job detail, and native lists render a limited window of rows to reduce work on low-memory phones. The API checks that offering clips fit the existing 30-second limit. The changes add no service costs or dependencies. The mobile maintainer owns the remaining [Android performance check](../job-list-performance.md#android-floor-device-check-150).

## 2026-12-13 — System appearance (#154)

Web and admin share browser colour resolution, and mobile applies its theme
to the navigator and status bar. All three follow the device or browser
preference. The existing test command now checks app source and stylesheets
for hard-coded colours. This adds no dependency. The mobile maintainer still
owns the outdoor readability check on an entry-level Android phone.
## 2026-12-13 — Booking address privacy (#158)

Completed bookings previously retained the exact job address for workers. Workers
can now read it only while their funded booking is active, including a dispute.
Clients retain access to their own job details. This limits how long the app
shares the address and adds no infrastructure. Free-text location exposure
remains open in the [security review](../security-review.md).

## 2026-12-13 — Offline feedback (#153)

Jeeker uses connection events in the browser and API fetch failures to show offline feedback. The mobile app uses the existing API client to detect failures, which keeps this work free of new native dependencies. Last-loaded content and queued writes are tracked in #149 and #148.

## 2026-12-13 — AI request limits (#277)

Repeated requests could trigger fresh AI calls each time. Per-user allowances
cap that usage on each API instance. Workers who reach their draft limit can
still write their own note, and job and applicant lists keep their rules-based
explanations. The counters use process memory and add no service cost. If the
API scales beyond one instance, the API maintainer should move the counters
to a shared store. See the [API allowances](../api.md#drafting-an-application-note).

## 2026-12-12 — Staff dispute resolution (#106)

Disputes previously froze the payout for review. Finance staff and super admins can now open the booking chat, dispute attachments and worker completion photos, then confirm who receives each amount. A staff member who was a party to the booking cannot review or decide it. Existing payment dispatchers handle the refund and payout, so this adds no new payment service. Provider operation and settlement timing follow the existing queues. Appeals are outside this issue.
## 2026-12-12 — Daily payment checks (#121)

Finance staff and super admins can investigate payment differences from the
staff overview. The check records discrepancies for staff review and leaves
corrections to a separate process. The scheduled call uses the existing CI
platform. Hosted operation depends on a payment adapter that can list
transactions.

## 2026-12-12 — Staff console access (#116)

The console previously had a placeholder screen. Active staff from every admin
level can now use their phone and PIN to see aggregate counts for jobs held for
review and open disputes. Sessions last for the browser tab. Reusing the
existing sign-in service adds no provider. Production console hosting and
the individual queue workflows are still open.
## 2026-12-12 — Blocking another person (#110)

Any active account can block a person from S-15 on web or mobile. A block
stops either person from messaging the other or starting a new application,
shortlist change or hire together. That gives both people the same
protection. Existing bookings and conversation history remain visible.
Blocking uses the existing database and adds no admin queue or provider.

## 2026-12-12 — Reporting users and jobs (#109)

Jeeker previously had no reporting flow. Anyone with an active signed-in
account can send a report about another person or a job, including after a
job leaves Browse. All active admin levels can read the report so Support
can identify cases. This uses the existing database and adds no provider.
Blocking follows in #110, and the admin queue and decisions follow in #111.
## 2026-12-12 — Worker certificate submissions (#71)

Category requirements were deferred until certificates needed them. Workers
can now upload a private photo for a requirement in one of their categories
and see the review status and any rejection reason. This uses the existing
private storage provider. Issue #72 covers the review flow and application
eligibility. Issue #119 covers requirement editing.

## 2026-12-12 — Booking disputes (#105)

The booking showed a release timer without a dispute action. Either party can
now raise a dispute while the booking is funded or marked done. Jeeker freezes
the payout and shows both parties the five-working-day decision window.
Evidence photos use the existing private storage provider. Admin resolution
is scheduled for Sprint 8, and #105 adds no dispute notifications.

## 2026-12-12 — Workers see their applications and can withdraw (#80)

Had: a worker could apply but had no list of their applications and no way
to take one back. Have: W-06 lists every application by status, and a pending
one can be withdrawn after a confirm step. Rows for closed or past jobs show
the title without a link, since those jobs no longer have a public page.

Why: FR-08. Workers need to manage their own pipeline. One limit protects the
money: once a client has hired and is paying, the worker cannot withdraw. A
withdrawal then would leave a late payment attached to a withdrawn
application. The worker is told the client is paying and can message them if
they can no longer do the job.

Cost: none. Open: cancelling after payment is the cancellation flow (#104).

## 2026-12-12 — Cancelling a funded booking (#104)

Had: a cancellation quote with no way to act on it. Have: either party
confirms the quote, the API recomputes it, writes the refund, release and fee
to the ledger in one transaction, and queues the client's refund and the
worker's share. A worker who cancels refunds the client in full and reopens
the job; under 24 hours it counts against their offering.

Why: FR-17. A client must get their money back without staff stepping in.
Cost: none in test mode. Risk control: live refunds stay pending until
`REFUNDS_LIVE=true`, as live payouts wait for `PAYOUTS_LIVE`, so the first
real refund goes out only after the provider adapter (#225) is proven. Open:
refunds that fail eight times sit as `failed` until the admin queue in #250.

## 2026-12-12 — Cancellation quote before confirming (#103)

Had: a cancellation policy in `docs/cancellation-policy.md` that no screen
showed. Have: either party sees, before cancelling, what the client gets back,
what the worker receives and what Jeeker keeps (S-12). The figures come from
the API at the moment of asking; the app never works them out itself.

Why: FR-17. People should know the cost of cancelling before they commit, and
the terms shown must match what the money code will do. Notice counts from the
booking's original start, so moving a job later cannot turn a late cancellation
into a free one. After the original start, a problem goes through a dispute
instead of a cancellation. Each share is rounded half up to the cent and the
client's refund is the remainder, so every cent paid is accounted for.

Cost: none; a preview only, with no money moved. Open: confirming the
cancellation and moving the money is #104.

## 2026-12-12 — Lone reviews published when the window closes (#108)

Had: a review given by only one person stayed private for ever. Have: when
the 14-day window ends, any lone review is published and counts toward the
worker's rating in that job category. S-10 shows each category's rating and
latest three reviews with the reviewer's first name. Why: workers should
earn a rating from a completed job even when the other person does not
respond. Cost: none beyond the hourly database job, so a lone review can
appear up to an hour after its window closes. Open: rating changes after a
dispute are not covered.

## 2026-12-12 — Paired booking reviews (#107)

Clients and workers can now review each other for 14 days after a job is
completed. Publishing the two reviews together reduces the chance of one
person reacting to the other's rating. Workers build a separate rating for
each job category. Existing completed bookings with no deadline receive a
14-day window at migration. A lone review stays private at the deadline in
this release. #108 publishes it (see above).

## 2026-12-11 — Rejection undo on applicant cards (#83)

Clients could shortlist applicants. On Cards they can now also reject an
applicant and undo the decision within five seconds. The app keeps the undo in memory, so
force-closing the mobile app during the countdown can leave the application
pending. The existing application record carries the outcome. Worker
notifications are tracked in #115.

## 2026-12-11 — Mobile push provider (#114)

Jeeker chose the free Expo Push Service for Android and iOS. The API calls it
over HTTPS through an adapter, and native builds need push credentials for each
platform. This release uses push on mobile. Web users will see their in-app
notification list in #115. The product owner will verify delivery on a signed-in
Android phone using the [mobile setup guide](../../apps/mobile/README.md#verify-push-on-android-fr-22).

## 2026-12-11 — Job conversations (#112)

Clients and applicants can discuss a job from the moment the worker applies.
Both can read the conversation after a rejection or withdrawal. Contact
details remain governed by the booking funding rule. Foreground polling
adds periodic API reads without a new service. The product owner still owns
the choice of realtime provider and whether any staff access is warranted.

## 2026-12-11 — Offering photos and clips (#69)

Workers can show examples of their work on each category of their profile.
Photos are compressed on the device and iOS exports clips at medium quality.
Size and duration limits also apply when Android or web uses the selected clip
as is. Removing an item leaves its object in the private bucket, which keeps
storage usage until objects can be cleaned up. The product owner will decide
whether to add a dependency for inline mobile playback. Mobile uses the system
player in the meantime. See [clip and photo limits](../decisions.md).

## 2026-12-11 — Return from mobile checkout through the app link (#220)

Had: after paying on mobile, the in-app browser loaded the web payment page and
asked the client to sign in. Have: mobile asks for an `app` return, the API sends
the provider a fixed `jeeker://bookings/{id}/payment` link (`APP_RETURN_URL`), and
the in-app browser closes itself. Why: it is the last gap in the hire-and-pay loop.
Rejected: universal/app links on the web domain, which need domain association
files and a fixed production domain we do not have yet. Cost: none. Open: a
booking whose checkout started on one platform cannot be resumed on the other
within its 30-minute window (the provider key is per booking, so one session per
booking is kept). Owner: product owner; default in force is to let the window
expire and hire again.

## 2026-12-11 — Rank applicants by plain scoring (#125)

Applicants were listed oldest first. They are now ordered by a plain score of
distance, rating, experience and cancellations, with the weights from
`docs/pseudocode.md`. No language model decides anything, and no name, photo,
gender or age is used (NFR-12). A worker with no completed jobs is kept in the
top five so newcomers still get seen. The weights are starting values in
`packages/shared/src/constants.ts`, to tune once real hires exist. No cost.
Open: category requirements count as met until #119 models them.

## 2026-12-10 — Release unpaid bookings after 30 minutes (#95)

An unpaid hire reserved its job indefinitely. The owner approved a 30-minute
window in `money_config` on 2026-12-10 so a client can hire the same or another
pending applicant after expiry. PostgreSQL checks each minute through the existing pg_cron
setup, replacing the planned five-minute HTTP scheduler. The partial index
keeps the frequent checks limited to unpaid bookings.

Live payments remain off. A payment received after cancellation raises the
`NOT_PAYABLE` alarm and an admin refunds it manually. The product owner
tracks provider checkout expiry and automatic refunds in [#225](../decisions.md#open).

## 2026-12-10 — Schedule booking deadlines in PostgreSQL (#99)

The owner chose pg_cron in PostgreSQL on 2026-12-10, replacing the default
external scheduler with a `TASKS_TOKEN`. The deadline stays with the booking
state. Issue #99 owns the jobs, database image and CI setup. The managed
database must enable pg_cron before the release schedule can run.

## 2026-12-10 — Settle the booking before sending the payout (#99)

PostgreSQL settles confirmed and expired bookings in one transaction, then the
API sends the payout with a stable reference. The database checks every minute
to keep release close to the 48-hour deadline. It clears the scheduler's run
history older than seven days daily at 03:00 UTC.

Live payouts stay pending without `PAYOUTS_LIVE=true` and a real worker
destination from #100. Test mode uses a fixed fake destination. The
transfer-confirmation webhook waits for the TradeSafe adapter in #225. The
dispute action stays hidden until #105 can freeze a payout.

As of 2026-12-10, the dispatcher retries provider errors with the same payout
key and stops after eight attempts. This covers transient outages and limits
repeated calls. The product owner still needs to decide how admins can requeue
a failed payout. See [open decisions](../decisions.md#open).

## 2026-12-10 — Private booking proof photos (#98)

Workers can show the client what they completed by adding up to five optional
photos. The existing private Google Cloud Storage bucket holds the images
under the booking ID. JPEG, PNG and WebP files can be up to 4 MiB each, and
the worker and client receive ten-minute read links. Reusing the existing
bucket keeps proof on the same storage service as profile photos.

## 2026-12-09 — TradeSafe holds the money (#224)

The payment provider was an open question, with TradeSafe escrow plus Ozow or
Paystack as candidates. Paystack was picked earlier the same day, but that
change was never merged. The owner then chose TradeSafe, a South African escrow
service, because it is a true escrow: TradeSafe holds the funds itself, which
matches "money is held at hire and released when the job is done". It is a
PASA-authorised third-party payment provider, part-owned by Standard Bank.

All payment code stays behind one interface in `packages/payments`. The
interface will need reshaping around an escrow transaction (create, checkout
link, deliver, accept, cancel), and the ledger becomes a mirror of TradeSafe's
state. Jeeker joins each transaction as the agent party carrying the 15% fee.
Workers need a TradeSafe seller record with their ID number and bank account,
which affects payout onboarding. Callbacks are unsigned, so funding is
confirmed by asking TradeSafe's API.

Cost: TradeSafe's escrow fee is reported as 1.5% by instant EFT and 3% by card,
plus VAT, still to be confirmed. Open: who absorbs that fee, whether Jeeker or
TradeSafe decides disputes, the inspection-period auto-release, and whether
under-18 sellers are allowed. The adapter is #225.

## 2026-12-09 — Show booking history and the job address (#97)

Clients and workers can see their bookings in one place and open a booking for
its details. Jeeker shows workers the job price and clients their total, with a
fee breakdown on the detail screen. Cancelled and refunded bookings stay in the
Completed tab with their own status labels. Eligible paid bookings show the job
address under the existing access rules. Phone and other contact details remain
scheduled for #113. The existing booking and job records support this without
a migration.

## 2026-12-09 — Tie booking settlement to the ledger (#207)

The database checks that every cent held is accounted for when a booking
completes, is refunded or is cancelled after funding. The API uses the system
role for those writes. This prevents settlement from changing the booking status
before its money has been recorded. Completed, refunded and cancelled
bookings stay in their terminal state. A hold and an unpaid cancellation
lock the same booking so only one can succeed. Completion with no refund
pays the quoted price and fee, and each new outflow carries a provider
event ID. The database also checks the quoted fee against the shared API rate.
The provider payout and refund workflows still need to use these checks when
implemented.

## 2026-12-09 — Show clients when checkout is confirmed (#92)

Clients can watch for confirmation after checkout and return to the job when the
payment is confirmed or the window closes. The apps use booking status from the
API, giving clients a clear next step when the provider takes time. The local
test checkout exercises the existing webhook without a provider account.
Payment expiry belongs to #95 and contact details belong to #113.

## 2026-12-09 — Confirm the hire when payment is held (#93)

The webhook previously acknowledged verified messages. It now records a
verified charge and confirms the hire together when the amount matches the
booking total. One paid booking fills the job and the other applications stay
pending, so no applicant is rejected automatically. Duplicate deliveries do
not change records. The API acknowledges and flags unexpected charges for
investigation. Failed charges leave the booking as it was. Expiry and
cancellation for unpaid bookings belong to #95.

## 2026-12-09 — One live hire per job (#91)

A job can have one live booking at a time. The database enforces the limit
when two hires happen together, including while one is awaiting payment.
Cancelling or refunding a booking frees the job to hire another eligible
applicant. The current flow supports a single hire even when the job lists
more than one worker.

The hire creates an unpaid booking before opening checkout. If checkout is
unavailable, the booking still holds the slot and the application remains
pending. The founder deferred choosing the payment window to #92 and #93.
Until then, the booking has no expiry timestamp at hire.

## 2026-12-09 — One charge and payout per booking (#94)

The ledger previously allowed multiple holds, releases and fees for one booking
under different event IDs. It now allows one of each and supports multiple
refunds. This prevents retries from counting the same charge, payout or fee
twice. The limit assumes one charge and one payout per booking. Supporting
split charges or payouts would require revisiting the schema. The founder
tracks enforcement of the total paid out and refunded against the hold in #207.
Until then, the per-booking entry limits apply.

## 2026-12-09 — Applicant photos for job owners (#211)

Workers could see their own profile photo, and the compact applicant list
introduced in #82 omitted it. Workers can still see their own photo, and
verified clients can now see it on applications to jobs they own. This helps
clients recognise the workers they are reviewing. Viewing photos adds storage
requests and data transfer. The open decision about cleanup of replaced photos
is recorded in the private storage entry below.

## 2026-12-09 — Private profile photo storage (#211)

Basic details previously had a disabled photo control while storage was
undecided. Web and mobile now let users add or replace a profile photo. The
API stores it in a private Google Cloud Storage bucket in Johannesburg and
grants temporary read access through signed links. Keeping images outside
PostgreSQL lets the API retain ownership checks while storing only a photo
reference. Compressing images on the device reduces upload data.

Google Cloud bills for stored bytes, requests and data transfer. Replaced
and orphaned files continue to count towards storage use. The product owner
will decide whether to grant delete access or add a bucket lifecycle rule.
Until then, those files are kept.

## 2026-12-09 — Local phone numbers at sign-in (#210)

S-02 now lets people choose from every country and territory in the phone
metadata. South Africa appears first and is selected when the screen opens.
Both apps use a shared phone-number library to format the local number and
prepare it for the existing sign-in endpoint. The dependency supplies the
country rules, and the language file supplies the country names. New countries
in the metadata need a matching translation before the dependency update passes
the tests.

## 2026-12-09 — Clients can review applicants in a compact list (#82)

The applicant count now opens a list on web and mobile. Verified clients can see who applied to their own job, the relevant offering details and the note the worker sent. First names let clients tell cards apart while surnames, phone numbers and photos stay private. The list starts with the oldest application and omits withdrawals. It uses the existing application records and access policies. Swipe, shortlist, ranking, profile links and hiring follow in their respective issues listed in the C-04 screen description.

## 2026-12-09 — Separate database access for funding (#181)

One application role previously relied on a session flag to authorize money
writes. Funding and ledger writes now use a separate database role, and
PostgreSQL checks that the ledger shows a matching hold for the full amount
before a booking becomes funded. A caller with the ordinary application
connection can set the session flag but cannot use it to fund a booking or
append to the ledger. Each environment needs one more credential, and a
database admin must create the role before the migration runs. Issue #93 will
connect the webhook to that role. Sign-in still uses the flag until the
sign-in path moves to a separate boundary.

**Risk that remains:** the flag still unlocks user records, including admin
level and payout details, so an injection in the API could still reach money
indirectly. Issue #206 removes the flag. Later money states (completed,
refunded) and the fee are not yet tied to the ledger by the database: issue
#207.

## 2026-12-09 — Workers apply with their offering for the job type (#79)

Workers with a verified ID can apply on web and mobile once they have the job type on their profile. They see the name and offering details the client will use and can attach a short note. Each worker has one application per job. The initial release respects the client's application pause flag. Automatic closure at the applicant cap follows in FR-09.

## 2026-12-08 — Workers can see a job’s suburb before hire (#76)

Clients can enter one extra optional field when posting or editing a job. Workers see the suburb when it is available, while the exact address stays private. Existing jobs show only the approximate distance until the client adds a suburb. Worker job details show “No reviews yet” until client reviews are available.

## 2026-12-08 — Workers browse urgent jobs first (#75)

W-02 now shows jobs starting within the next 24 hours first, with the closest jobs first inside each group. Workers can spot jobs they need to act on soon and compare how far they would travel. The API contract previously described direct database reads. Web and mobile use the API for browsing, and only the API connects to PostgreSQL. The feed leaves out the address. The first release uses the existing database and defers radius and other filters to #76.

## 2026-12-08 — Job changes stop once a booking exists (#74)

The earlier API contract let clients edit or cancel before funding. My jobs blocks both actions as soon as a booking exists so the worker's agreed price and schedule stay consistent with the booking. This also covers bookings awaiting payment. An in-review post can be edited while unbooked. The existing database guard would need a migration to allow the client to cancel it.

Pending applications retain their status when a job is edited or cancelled. Legae owns the decision on what should happen to them in a future change.

## 2026-12-08 — Reusable form controls for posting jobs

C-02 previously used device-specific date and time inputs and text fields for amounts and counts. Web and mobile now share the calendar and half-hour slot rules and each app draws its own controls. Later screens can reuse those controls. The job payload and payment calculation stay the same. The product limit for workers per job is still open. See [decisions.md](../decisions.md) for the stepper’s technical ceiling.

---

## 2026-12-08 — Clients can post a job

**Had:** a post-a-job screen (C-02) on paper and a jobs table with no way in.
**Have:** a verified client picks a category, describes the job with a start time and place, sets a price and the number of workers, sees the 15% fee and the total, and posts. Jobs in an "Other" or risky category go to review first and the client is told so. Everything else is open to workers straight away. The fee is one setting and one calculation shared by the apps and the server, always in whole cents, halves rounded up.
**Why:** FR-05 is the start of the marketplace: nothing else (applying, hiring, paying) can be built or shown without posted jobs.
**Cost:** the job place comes only from the phone or browser location, because no address-lookup service is chosen. Workers are not told about new jobs and admins are not told about held ones yet (notifications are not built). Retries are protected by an in-memory store that resets when the API restarts. **Saved:** one fee calculation for every screen, and no change to the database or its safety rules.
**Open:** a keyword check on job text (not decided), an address-lookup provider, and a database-backed retry store before more than one API server runs.

---

## 2026-12-08 — Every pull request shows the feature working

**Had:** a pull request was ready once its automated tests, type checks and lint passed and a reviewer read the code. Nobody had to open the app. Several sign-up screens (sign-in, role choice, basic details) were merged that way and have still never been seen on a phone or in a browser.
**Have:** before a pull request opens, someone goes through the changed flow as a user would and attaches the proof: screenshots of each step for web (Playwright or the browser pane) and for mobile (simulator), including error, empty and loading states in light and dark; the requests and responses for API-only work; the migrate, roll back and reapply run plus the access-rule tests for database-only work. Docs-only changes are exempt. When an agent builds the change, the reviewer does the walk-through. Mistakes found are fixed before the pull request opens. Rules in `AGENTS.md`, Walk-through evidence.
**Why:** tests check the pieces the author thought of. A walk-through catches what joins them: screens in the wrong order, a missing state, wiring that never reaches the API, wrong text. Catching these before merge is cheaper than finding them at the sprint review on a real phone.
**Cost:** roughly 10 to 30 minutes per pull request to run the app and API locally and take the screenshots, more for flows with many states. Screenshots live in the pull request, not the repository, so the repository does not grow. **Saved:** fewer broken flows reaching `develop` and the test environment, and less rework after sprint reviews.
**Open:** the screens merged before this rule (#61, #62, #64) have no walk-through yet and need one. Flows that depend on a provider not yet chosen (sign-in, payments) can only be walked with the test stand-ins, which do not prove the real provider works. Evidence is not yet automated: a Playwright test suite run in CI would make it repeatable, and is not built.

---

## 2026-12-08 — New users pick their role before they hold one

**Had:** two docs disagreed. `POST /v1/me/roles` was open to any signed-in user in one table and needed the client or worker permission in another. A brand-new user holds neither, and `GET /v1/me` refused them with 403.
**Have:** a signed-in user with no type can read their own account (`types: []`) and pick their first types on S-04. After that the normal role-switch permission applies. A suspended user cannot change types. The rule sits in the one permission check, not in the endpoint.
**Why:** the role choice screen is the first thing a new user sees, so it must work for someone with no role yet. Keeping the rule in the shared check means every endpoint treats it the same way.
**Cost:** one extra case in the permission check and its tests. **Saved:** no special-case route for first sign-in.
Admin-only staff accounts cannot pick app types themselves (deny by default); a staff member who also uses the app needs that set up separately.

## 2026-12-08 — Test environment on Vercel and Supabase

**Had:** plain PostgreSQL on any managed AWS or GCP service, API in a container, and "not Supabase" (2026-11 row in `decisions.md`). No place to see a change running.
**Have:** web and API on Vercel, the API as a Node function wrapping the existing server. Supabase hosts the PostgreSQL and PostGIS database only. Our three roles, row-level security, dbmate and plain SQL stay. The Dockerfile stays. The test environment follows `develop`. Setup is in `docs/environments.md`.
**Why:** the owner wants a running test environment with the least setup. Keeping the database plain means we can move to AWS or GCP later.
**Rejected:** Supabase Auth, Storage and client APIs (lock-in, and our API owns access rules); AWS or GCP containers for now (more setup).
**Cost:** two hosted accounts and a few secrets. The function wrapper and bundle step are untested on a real deploy. Moving off Vercel later means using the container.
**Open:** the issue says "deploy from `main`", but `main` is production in the branch flow, so the test environment uses `develop`. Owner: founder. Default in force: `develop`.

---

## 2026-12-08 — Local seed data and database row types

**Had.** Local developers had to create sample marketplace records by hand.

**Have.** Issue #50 provides repeatable local fixtures and generates API row
types from the migrated PostgreSQL schema.

**Why.** Developers and tests can start with the same synthetic records. The
tracked types let a clean checkout and CI typecheck without PostgreSQL running.

**Cost.** Schema changes require regenerating the types using the existing
local `psql` client.

**Open.** The founder owns the launch catalogue decision in issue #59. Local
development uses clearly marked placeholder categories until then.
---

## 2026-12-08 — Database checks on pull requests

Migration and policy checks previously ran locally. Issue #45 adds a separate
GitHub Actions job that builds a disposable database, checks the schema dump,
reverses and reapplies the latest migration, and runs the access-policy tests.
This adds a database job to each pull request and catches broken database changes
before they reach a shared environment. The repository owner needs to mark
**Database checks** as required. See the [CI setup](../../.github/workflows/README.md).

---

## 2026-12-08 — Database access rules and an append-only ledger

**Had:** core tables with no access rules. Any connection the API opened could read or change any row, and ledger rows could be edited or deleted.
**Have:** row-level security on users, offerings, jobs, applications, bookings and the ledger (issue #49). The API tells the database who is acting on each request. The database then refuses what that person may not do: a worker hiring themselves, a party marking a booking refunded or completed out of turn, a client changing a booked job's price or start time, a worker setting their own rating, anyone reading another person's payout token or birth date. Funding a booking, refunds and ledger writes are reserved for trusted system code. Ledger rows cannot be updated or deleted, even by the table owner. Phone, surname and exact job address are still readable to signed-in users at the database level; the API decides which of those fields each screen returns.
**Why:** rules 6 and 7 in `AGENTS.md`. A bug in one endpoint should not be able to move money or leak bank details.
**Rejected:** enforcing private fields with database views now (more moving parts before any screen exists); a separate system database role now (moved to issue #181).
**Risk:** until #181 lands, any API code that can run SQL can switch itself to system context. A SQL injection in the API would therefore have full system rights, including funding bookings. The fee amount is checked by the API, not the database.
**Cost:** about 530 lines of SQL and 800 lines of tests to keep current as tables change. Every new table holding money or personal data needs the same treatment.
**Open:** #181 (system role, funding only after a verified hold, ledger currency check, helper speed). Owner: founder. Default in force: API is the only database client and is trusted.
---

## 2026-12-08 — Payment webhook verification

The payment adapter could verify a message in a test. Issue #54 exposes that
check through the API so the team can verify signed messages over HTTP using
the existing fake, without a provider account or credentials for a real service.
The API team still needs to wire a real provider and add transactional event
processing. Until a provider is configured, the endpoint returns HTTP 503.
See the [payment webhook contract](../api.md#payment-webhook).
---

## 2026-12-08 — Branded startup on mobile and web

The starter apps now show the Jeeker mark during startup (issue #168).
Mobile hands over from a static native splash and web serves the mark in
the initial HTML. Each app removes it when the starter is ready and uses
a still mark when the system requests reduced motion. Mobile adds Expo
SplashScreen and React Native SVG. The development team will check the
native handoff and animation on an entry-level Android release build.
See the [brand files](../brand/README.md#startup-mark).

---

## 2026-12-08 — Automated pull request checks

The workspace checks previously ran locally. Issue #44 runs them on GitHub
Actions so every pull request has the same lint, type and test checks. One job
shares the dependency install across all three steps. The repository owner must
enable the required check before GitHub enforces it. See the
[CI setup](../../.github/workflows/README.md).
---

## 2026-12-08 — API container and liveness probe

**Had** an esbuild command that produced a single API file for local use.
**Have** a two-stage Node 22 slim image that runs the bundle as the `node` user,
with a public `/health` probe that checks the HTTP process. Issue #43.
**Why** the same bundle can run without an installed workspace or configured
database and providers.
**Cost** maintaining the container recipe alongside the existing build command.
**Open** deployment is outside Sprint 0 issue #43. The development team builds
and checks the image locally.
---

## 2026-12-08 — Starter theme checks

The three starters use the shared design tokens and follow system appearance.
The existing lint command catches raw hex colours in app source, and the
root test command checks contrast in both palettes. Android appearance
requires Expo SystemUI. The sample web heading uses the display font stack
with a system fallback, and mobile and admin use system fonts. The samples
need no font downloads. Issue #51.

---

## 2026-12-08 — Workspace tooling for the four apps

**Had:** placeholder folders for every app and package. Nothing installed or built.
**Have:** pnpm workspaces where mobile (Expo Router), web (Next.js), admin (React on Vite) and the API (plain `node:http`, bundled by esbuild) all install, type-check and lint. ESLint enforces who may import what. Vitest runs from the root. Issue #42.
**Why:** sprint 0 needs a repo the team can build and test before any feature work.
**Rejected:** an API framework and Turborepo, both more than this size needs today.
**Cost:** none beyond maintaining dev dependencies. **Saved:** import mistakes fail in lint, not in review.
**Open:** none. Default in force: add an API framework only when routing needs it (sprint 1).

---

## 2026-11-18 — Logo animations for loading and error pages

**Had:** a still logo only. Nothing defined what users see while the app starts or on a web error page.
**Have:** a loading animation, where the j's dot winks and the magnifier searches the j, as reference videos in `docs/brand/` for issue #168. A web error logo, `docs/brand/logo-error.svg`, where the dot becomes a red X and the mark melts. Both use the existing mark and colour tokens.
**Why:** the founder wanted the brand to have some character at the two moments users wait or hit a dead end.
**Rejected:** "search comes up empty" as the error logo. The magnifier searches, finds an X and drops. The founder kept the melt.
**Process exception:** this work is committed to the design v2 branch (issue #166) instead of a new branch from `develop`, because `develop` does not have the brand files yet.
**Cost:** the loading screen still has to be rebuilt in code for mobile and web (issue #168). The error logo is a single file, about 6 KB.
**Open:** the error logo is checked in Chrome only as of 2026-11-18, not yet in Safari or Firefox. Owner: founder. Default in force: use it as is.

---

## 2026-11-15 — One token set, no status badges, controls drawn by Jeeker

**Had:** two design documents with different tokens. `docs/design.md` (14 Nov) used ultramarine `#2B3BF5`, Bricolage Grotesque and pill buttons. `DESIGN.md` (15 Nov, from the PR #1 foundation) used `#2563EB`, Plus Jakarta Sans with DM Sans and 12px buttons. `packages/design-tokens` was empty. Status was shown as coloured badges, and nothing said whether form controls were custom or native.
**Have:** one token file, `packages/design-tokens/src/tokens.ts`, with a contrast check beside it. Colour, type and shape follow `docs/design.md`; role names and accessibility rules follow `DESIGN.md`. Status is plain text. Every form control, including the date and time picker, is drawn by Jeeker on top of a real input. Web has a three-column layout. A live component sheet and 99 page designs are on the design canvas as of 2026-11-17: every first-release screen on mobile and on web (41 each, plus the Completed tab of both My bookings screens), the nine admin console screens, and the two later-release screens (Job alerts and Rehire) on both; three mobile pages are also in Stitch. Links in `docs/design/coverage.md`.
**Why:** the founder asked for a social-app feel (X, Instagram, LinkedIn, Indeed), no gradients, no status badges, nothing that looks like a template, and controls that do not fall back to device defaults. Two token sets would have meant two looks.
**Rejected:** `DESIGN.md`'s palette and fonts (generic); a date-picker library (looks different per platform and cannot be themed to the tokens on React Native and web alike).
**Cost:** custom controls are more build and test work than native ones, most of it in the date picker, select and slider, on two platforms. They must be tested with a screen reader and a keyboard. **Saved:** one look across Android, iOS and web, and no restyling later.
**Open:** the designs have not been tested on an entry-level Android phone. Bricolage Grotesque's coverage for languages after English is unchecked. Stitch generation timed out for most screens on 15 Nov, so only Welcome, Confirm hire and For you (mobile) were checked there. Owner: founder. Default in force: the canvas designs are the reference.

---

## 2026-11-15 — Staging, production and versioned releases

**Had:** `develop` and `main` only. A hotfix could go straight to `main`. No record of what shipped.
**Have:** `develop` is where every PR lands, then `staging` (pre-production), then `main` (production), each by promotion PR. Nothing is committed or pushed directly to any of them, hotfixes included. Every push to `main` gets a `vX.Y.Z` tag and an entry in `RELEASES.md`, written once for users in plain language and once for developers.
**Why:** a change is proven in `develop` and `staging` before users see it, and non-technical people can see what changed in each version.
**Cost:** a `staging` branch and environment to run, one extra promotion PR per release, and release notes to write each time. **Saved:** fewer untested changes in production, no surprise releases.
**Open:** GitHub branch protection is off (needs GitHub Pro or a public repo), and the hooks can be bypassed with `--no-verify`. Someone must own writing the plain-language notes.

---

## 2026-11-15 — Adopt the lifeguard-app git workflow

**Had:** one branch per task cut from `main`, no issue tracking rule, no hooks.
**Have:** every task has a GitHub issue in Backlog. Work branches come from `develop`, PRs go into `develop`, and `develop` is promoted to `main` by PR. Git hooks block direct commits and pushes to both.
**Why:** one workflow across the founder's projects, and an audit trail from issue to PR. Protected branches keep `main` releasable.
**Cost:** a `develop` branch to maintain and a promotion PR per release. **Saved:** fewer broken releases.
**Open:** superseded in part by the entry above (staging and tags). `develop` now exists on origin.

---

## 2026-12-08 — Sign-in built on a fake provider

**Had:** a sign-in adapter interface and no way to sign in.
**Have:** phone number and one-time PIN screens on mobile and web, two API endpoints, and a fake provider that accepts one fixed PIN in local development. Production answers "sign-in unavailable" until a real provider is chosen. The phone must be sent a new PIN no sooner than 30 seconds after the last one.
**Why:** the provider is not chosen, and the rest of onboarding (role, details, ID) cannot be built or shown without a signed-in user.
**Cost:** the real provider still has to be added behind the adapter, and nobody outside the team can sign in until then. **Saved:** no lock-in to a provider, and the apps do not change when it arrives.
**Open:** where the web app keeps the session (browser storage now, a cookie later), and a durable (database) store for the PIN attempt cap, which is in memory for now.

---

## 2026-12-08 — Minimum age 18 and the basic details step

**Had:** "minimum age" listed as open, and a basic details screen (S-05) with nothing behind it.
**Have:** after choosing client or worker, a new user enters first name, surname and date of birth. Anyone under 18 is stopped with a clear message and nothing is saved. The age is one setting that can change in one place. Adding a profile photo is not available yet; the screen shows a greyed-out "add a photo" button.
**Why:** FR-02 requires an age check at sign-up, and the founder chose 18 as the working answer.
**Cost:** until a storage provider is chosen nobody can add a photo, and the real database must later allow details to arrive after the account exists. **Saved:** no one under 18 is registered, and the age can be changed without rebuilding screens.
**Open:** 18 is provisional until issue #57 confirms it (legal review). Whether the age needs a guardian route for workers under 18 is not decided.

## 2026-12-12 — ID verification before any transaction

**Had:** the ID gate was an open question, with S-06 built but nothing forcing anyone through it.
**Have:** until a new user's ID is verified they can browse but cannot post a job, apply, review applicants, hire, chat, hold bookings, dispute, review or cancel. Wherever they try, they see "Not allowed yet" and a button to Verify your ID.
**Why:** the permission matrix already treats verification as the line between browsing and transacting, and FR-02 wants it before money moves.
**Cost:** every new user waits for an ID review before their first job or application, which may slow sign-up. **Saved:** unverified people cannot reach or pay each other.
**Open:** how quickly ID reviews are done, since they now block all activity.

## 2026-12-12 — Suspended accounts are locked out completely

**Had:** `suspended_at` existed and the permission matrix limited a suspended user to reading their own data, but no screen could suspend anyone.
**Have:** moderators and super admins suspend or restore an account from the staff console, with a reason that goes into the audit log. A suspended person is refused by every part of the API except the one call that tells the app to show "Your account is suspended". Only a super admin can suspend a staff account, and nobody can suspend their own.
**Why:** a suspension that still lets the person browse, read chats or see bookings is not a suspension, and FR-23 asks for one that works.
**Cost:** a suspended person cannot read their own bookings or messages, and is not told by push or in-app notice. **Saved:** staff can stop a harmful account the moment they act, and there is a record of who did it and why.
**Open:** whether to send a notice, and how a suspended person appeals.

## 2026-12-13 — Support requests are stored and read in the admin console

**Had:** the Help screen (S-17) listed in the screen plan had no way to reach support, and no support channel, mailbox or service has been chosen.
**Have:** Help shows ten common questions that read offline. A signed-in person can send a support request with a category and a message of up to 2000 characters. It is stored and appears in the admin console for support, moderator and super admin staff, open first. Staff close it when handled. Nothing is emailed or sent to another company, and there is no live chat.
**Why:** this meets the issue's "send a support request" without picking a vendor or paying for one, and the data stays in Jeeker's own database.
**Cost:** staff must open the console to see new requests, since there is no alert. The person gets no reply in the app yet. **Saved:** no new service, contract or personal data shared with a third party.
**Open:** which channel staff reply on, whether to notify staff of new requests, and whether the sender should see an answer.

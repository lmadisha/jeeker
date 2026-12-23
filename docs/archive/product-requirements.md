> **Archived 2026-12-23. Replaced by [docs/requirements.md](../requirements.md).** This draft takes payment after the job. The client now pays at hire.

# Jeeker product requirements

**Product outcome.** A young person can find short-term paid work and be considered on the strength of a reusable profile, including when they have no history on the platform. A client can judge fit, book the applicant, and see what they owe after completion.

## What the brief establishes

- Jeeker has three permission roles. Clients post jobs and hire. Workers find jobs, apply and get hired. Admins handle all member queries and view marketplace data across accounts.
- One-time opportunities are the main use case. Clients can also offer recurring work.
- The app should feel like a modern social product for young people. A worker's profile serves as their application across opportunities.
- The client pays after completion. Jeeker adds a 15% fee to the worker’s agreed pay and shows both amounts before hiring. R1,000 of work costs the client R1,150.
- The website and iOS and Android apps support the full marketplace across all cities in South Africa, with ZAR at launch. International expansion follows.
- One profile can span multiple work categories. AI assists both sides. Clients choose their hiring cap and review applicants in swipe or compact list view.

## Proposed first-release experience

**Worker.** Open the app to opportunities in a chosen area. Each feed item shows the date, time, approximate location, client and fixed pay before the worker opens it. Apply using the current profile. Track the outcome under My work and see the booking details, completion request and payment progress in one place.

**Client.** Publish the terms once, then open the applicants for a date. Each preview leads with the person's skills, chosen work samples and completed work. Open their profile, hire up to the stated number of workers and track the booking through payment. A first-time worker appears with their own evidence and an honest empty work history.

**Admin.** Open the support queue to see questions from both clients and workers, including questions about using Jeeker before a booking exists. Read the conversation, look up relevant marketplace records, reply and record a resolution. The member can return to the same thread to see the answer.

### Role permissions

| Action | Client | Worker | Admin |
| --- | --- | --- | --- |
| Post, hire, confirm completion and pay | Own postings and bookings | — | — |
| Discover work, apply and request completion | — | Own applications and bookings | — |
| Ask for help and follow a query | Own queries | Own queries | View and answer all queries |
| Record a query resolution | — | — | All queries |
| View operational data | Own hiring activity and member-visible profiles | Available jobs, member-visible profiles and own activity | Accounts, roles, jobs, applications, bookings, payment and refund summaries across accounts |

Permissions apply per role. One account can enable client and worker capabilities. Jeeker staff provision admin access separately. An admin who also has a marketplace role follows the same ownership rules when acting in that role.

**Social design.** Use tappable profile identities throughout the feed, applications and bookings. Let workers pin a captioned work sample and arrange their portfolio. Make media optional, load thumbnails first and preserve the feed position on return. Follower counts, popularity rankings, a public comment feed and general direct messaging are deferred. During the pilot, a client and their confirmed worker can exchange private messages about their booking.

## Minimum release requirements

| ID | Capability | Acceptance criterion |
| --- | --- | --- |
| R1 | Account and profile | A member can enable the client role, worker role or both. A worker with a display name, area, introduction and at least one category and skill can apply without media, reviews or a CV. Owners can preview the member-visible profile. |
| R2 | Publish work | A client supplies a title, description, area, private meeting details, start and end, time zone, fixed amount and currency. Publication rejects invalid dates and nonpositive pay. Material terms are locked after publication. |
| R3 | Recurring dates | One-time is the default. A client may publish a weekly series with an explicit end and preview all dates in local time. Each date has its own applicants, worker, completion and payment. |
| R4 | Discover | A worker can filter open future dates by city, category, date and skill, clear the filters, and return from details without losing their place. Empty results offer a way to broaden the search. |
| R5 | Apply | A worker reviews the posted terms and submits their profile once per date. They can withdraw before selection. They can see their own application and its status. |
| R6 | Select | The posting client can compare applicants and is the only member who can hire them up to the client’s per-date worker cap. Each hire receives private meeting details immediately. Filling the last place closes intake. |
| R7 | Complete | After work ends, each assigned worker requests confirmation. The client confirms completion or flags an issue. Both see the outcome. A worker can flag an unanswered request for support. |
| R8 | Pay | After confirmation the client can pay the agreed amount. The client sees a receipt on confirmed collection. The worker can distinguish incoming funds from a confirmed payout or a payout issue. |
| R9 | Personal safety and privacy | A member can report a profile or booking. Public-facing surfaces reveal only the area. Payment details, exact locations and reports have restricted access. Support can hide reported content and record its reason. |
| R10 | Work history | A worker may choose to display a confirmed completed booking on their profile. The entry shows the title and completion month. Private addresses, amounts and client contact details stay private. |
| R11 | Multiple categories | Workers can add or remove categories on one profile. A worker offering DJ and cleaning services appears in either relevant search and retains all booking history. |
| R12 | AI assistance | Workers see matching dates and reasons, can edit a suggested application and explicitly submit. Clients see job-related evidence and missing information for each applicant. All applicants remain available for manual review when AI is unavailable or disabled. |
| R13 | Candidate review | Swipe and compact list expose the same shortlist, pass, undo and view-profile actions. A separate confirmation makes the hire. Switching views or devices retains review decisions. |
| R14 | Web and apps | A member can start in a browser, continue on a phone and see the same applications and bookings. The web list supports keyboard navigation and mobile swipe actions have labelled button equivalents. |
| R15 | Hiring cap | A client chooses a positive integer per posting, applied independently to each date. A cap of three permits three distinct workers on each date. Two devices used by the same client cannot fill the same last place. |
| R16 | Refunds and fees | Show per-worker pay, fee, client total and maximum spend at full staffing before publishing. A receipt and any refund itemise work and fee. Each participant can access cancellation and issue reporting. |
| R17 | Query handling | A client or worker can ask a general question without a booking, follow up on an open query and read the answer. An admin can access all queries, reply and record who resolved each one, when and why. |
| R18 | Admin data access | Only provisioned admins can use the cross-account operational views. Revoking membership removes this visibility. Payment and refund views expose amounts and status while keeping provider credentials private. |

## Features by delivery stage

These requirements incorporate the [competitive analysis](../competitive-analysis.md). The later rehire stage depends on evidence that clients are returning to post more work.

| ID and stage | Feature | Acceptance criterion |
| --- | --- | --- |
| R19 · Launch prototype | Pay after travel and schedule fit | Before applying, a worker can use a text-only card to compare the shift’s area, start and finish with their travel area, available hours and confirmed bookings. Flag overlapping bookings. A private R60 return-fare estimate on a R350 shift displays R290 after travel. Without a fare, show the posted R350. The client sees the agreed pay and pays the 15% fee separately. |
| R20 · Launch prototype | Category-specific evidence | A worker tags samples by category and chooses which evidence leads each application. Both swipe and list views distinguish self-declared evidence, independently checked qualifications with issuer and expiry where applicable, and confirmed Jeeker work. An expired qualification is labelled as expired for the shift date. A first-time applicant can submit with self-declared skills. |
| R21 · First pilot | Booking messages and replacement hires | The client and confirmed worker can exchange arrival questions and replies in their own booking. If one of three workers cancels, the client can invite interested shortlisted applicants to that one place. Each sees the terms and can accept or decline. Only client confirmation after worker acceptance books the replacement and releases arrival details. Other invitees receive a filled-place update. |
| R22 · First pilot | Payment follow-up | The worker sees timestamps for completion requested, completion confirmed, payment collected and payout confirmed as each occurs. When a stage stalls, Jeeker sends a reminder to the responsible party or flags a provider delay to an admin. The worker can escalate from the timeline. The admin queue shows the stage and longest wait first. |
| R23 · After repeat demand appears | Rehire a worker or crew by date | A returning client can invite one or more previous workers to new dates at the displayed pay. Each worker privately accepts or declines each date. Confirm hires against each date’s cap. Places remain open to other applicants until booked. |

## Boundaries and measures

Each date has a client-set hiring cap and a fixed fee per worker. Every successful hire gets an independent booking. A proposed series covers up to 12 weekly dates. Applying to one date creates no commitment to another. Cancellation before selection closes the date. After selection either party can report an issue for support resolution. Support handles cancellation and refund requests under the [draft policy](cancellations-and-refunds.md). Open-ended recurrence, hourly timekeeping and bidding are future decisions.

For a pilot, measure **time to first application** from a worker's first complete profile, **fill rate** as dates that reached their hiring cap divided by published dates in a posting cohort, and **completed-to-paid rate** as confirmed bookings with successful collection divided by confirmed bookings. Report payout failures separately. Allow cohorts time to mature, show sample sizes, and compare first-time workers with returning workers. Targets need pilot data.

Design for keyboard and screen-reader use, visible focus, labelled controls, text alternatives for media and legible status text. A worker on a slow connection should be able to discover, apply and check status with images disabled. A connection failure preserves edits and offers a safe retry.

# Jeeker: requirements

Jeeker (Job + Seeker) is a mobile and web marketplace where clients post one-time jobs and young workers win them on the strength of their profile, with AI matching on both sides and payment held until the job is done.

## Scope

Version 1 proves one loop: a client posts a job, a worker is hired from their profile, the job is done, and the worker is paid. Everything outside that loop waits.

**Problem.** Young people can do one-time work but have no CV or formal experience to show. Clients who need someone for a single job have no proof of quality and no payment protection.

**What Jeeker does better.** AI works for both sides. It helps a worker find and apply for suitable jobs, and it helps a client pick from the applicants. A worker can offer several categories from one profile.

**Launch area.** Every city in South Africa from day one, then other countries.

### Goals for v1

- A client can post a job and hire a worker without leaving the app.
- A worker can win a job with a profile alone, with no CV and no cover letter.
- The client pays at hire, the money is held, and the worker is paid when the job is confirmed done.
- Any job type can be posted. A category is configuration, not code.
- A profile builds itself from completed jobs, ratings and media.

### Left out of v1

- A content feed, following and likes. Profiles look social, but a feed needs daily content that one-time jobs do not produce.
- Scheduling for recurring jobs. A client can rehire the same worker instead.
- Agencies or teams applying as one account.
- Ads, subscriptions and promoted listings.

### How success is measured

| Measure | What it shows |
| --- | --- |
| Fill rate | Share of posted jobs that end with a hire |
| Time to first applicant | Whether enough workers are active in a category |
| Completion rate | Share of hired jobs that are confirmed done |
| Repeat hire rate | Whether clients return, or leave the app after the first match |

Targets for these four are not set yet. They belong in the open decisions.

## Users and roles

There are three roles: client, worker and admin. One account can be both client and worker, so a DJ can also hire a photographer without a second login.

| Role | Who they are | What they can do |
| --- | --- | --- |
| Client | A person or small business with a job to fill | Post a job, review applicants, hire, pay into escrow, confirm completion, rate the worker, raise a dispute |
| Worker | A young person offering one or more services | Build a profile, browse and filter jobs, apply, chat with the client, mark work done, get paid, rate the client |
| Admin | Your team | Manage categories and their requirements, review ID and certificate uploads, resolve disputes, suspend accounts, issue refunds |

**A worker profile is the application.** It carries, per category the worker offers:

- Photos and short clips of past work
- Jobs completed in the app, with the client's rating and comment
- Verified badges: ID checked, certificate checked
- Rate, area served and availability

A rating belongs to the category it was earned in. A five-star DJ rating says nothing about the same person's cleaning.

**A new worker has an empty profile.** Until they have completed jobs, the profile leans on ID verification, uploaded certificates and their own media. This is the weakest moment in the product and needs a deliberate design.

## Functional requirements

A requirement marked Must is one the core loop cannot run without.

| ID | Area | Requirement | Priority |
| --- | --- | --- | --- |
| FR-01 | Accounts | Sign up and sign in with an SMS or WhatsApp PIN or an email code, then pick client, worker or both. Email-only accounts verify a mobile number before applying, hiring or paying | Must |
| FR-02 | Accounts | Minimum age enforced at sign-up, and ID verified before a first hire or first payout | Must |
| FR-03 | Profile | Worker profile per category: media, rate, area served and availability. One worker can hold several categories | Must |
| FR-04 | Profile | Certificate upload where a category requires one, approved by an admin | Must |
| FR-05 | Jobs | Client posts a job: category, description, date and time, location, fixed price and number of workers | Must |
| FR-06 | Jobs | Worker browses and filters jobs by category, distance, date and pay | Must |
| FR-07 | Jobs | Job alerts for a worker's categories and area | Should |
| FR-08 | Applying | One-tap apply where the profile is the application, with an optional short note | Must |
| FR-09 | Applying | The client can set a cap on applicants for a job, which closes it to new applications once reached | Should |
| FR-10 | Hiring | Client reviews applicants as profile cards in a swipe view or a compact list, then shortlists and hires. On web the swipe view is card drag or the list layout (NFR-15) | Must |
| FR-11 | Hiring | Instant booking for verified workers, with no application step | Could |
| FR-12 | Hiring | More than one worker hired on a single job | Should |
| FR-13 | Hiring | Rehire a past worker with a direct offer | Should |
| FR-14 | Payment | Client pays at hire and the money is held. The hire is confirmed only once payment succeeds | Must |
| FR-15 | Payment | Worker marks the job done, client confirms, and the worker is paid the full job price. The client pays the 15% platform fee on top | Must |
| FR-16 | Payment | Automatic release when the client does not respond within a set window | Must |
| FR-17 | Payment | Cancellation and refund rules as set out in `docs/cancellation-policy.md` | Must |
| FR-18 | Trust | A dispute from either side freezes the payout until an admin decides | Must |
| FR-19 | Trust | Two-way ratings after completion, revealed to both sides together | Must |
| FR-20 | Trust | Report a user or job (#109) and block a user (#110) | Must |
| FR-21 | Messaging | In-app chat between client and applicant, with contact details available from funded bookings | Must |
| FR-22 | Messaging | Push notifications for a new applicant, a hire, a payment and a message | Must |
| FR-23 | Admin | Console for categories, the verification queue, disputes and suspensions | Must |
| FR-24 | AI matching | A worker sees recommended jobs across all their categories, each with a short reason | Must |
| FR-25 | AI matching | AI drafts the optional note for an application, and the worker reviews and sends it | Should |
| FR-26 | AI matching | A client sees applicants ranked by fit, each with a short reason | Must |
| FR-27 | AI matching | AI only suggests. A person confirms every application, hire and rejection | Must |

Twenty-one Musts is a heavy first release for a small team. Payments, verification, disputes and AI matching make up most of them. The AI rows can ship as rule-based scoring first, with a language model added only for the reasons and the drafted notes.

## Non-functional requirements

The app must work on a cheap Android phone with costly, patchy data, and it must never lose track of money. The numbers below are proposed targets, not measured ones.

| ID | Area | Requirement |
| --- | --- | --- |
| NFR-01 | Devices | Runs smoothly on entry-level Android phones. Proposed floor: Android 8 with 2 GB of RAM. See [floor-device checks](job-list-performance.md#android-floor-device-check-150) |
| NFR-02 | Data use | Images are compressed on the phone or in the browser before upload, clips are capped at 30 seconds, and lists load thumbnails first |
| NFR-03 | Connectivity | Apply, send message and mark done are queued when offline and retried when the connection returns |
| NFR-04 | Performance | The job list shows its first screen within 3 seconds on a 3G connection. See the [measurement procedure](job-list-performance.md) |
| NFR-05 | Access control | A user reads only their own applications, chats and payments. The rule is enforced in the database, not only in the app |
| NFR-06 | Money | Every money movement is recorded in a ledger and is safe to retry. Escrow status changes only on a verified message from the payment provider |
| NFR-07 | Privacy | Personal information is handled under POPIA: collect the minimum, get consent, delete on request, and keep ID documents in private storage |
| NFR-08 | Safety | The exact job address is shown only to the job’s client and to the hired worker during a funded, active booking. Every report, dispute and admin action leaves an audit trail |
| NFR-09 | Recovery | Daily database backups, with a restore tested before launch |
| NFR-10 | Language | English first, with all text kept in language files so other South African languages can be added |
| NFR-11 | Monitoring | Crashes and failed payment messages raise an alert to the team |
| NFR-12 | AI fairness | Ranking uses only job-related signals such as category, distance, availability, rating and completed jobs. It never uses a photo, name, gender or age, and it always shows its reason |
| NFR-13 | AI fallback | Matching still works when the AI service is slow or down, by falling back to rule-based scoring. New workers with no history are not ranked last by default |
| NFR-14 | Other countries | Every price stores its currency and every job its country, and the payment provider sits behind one interface, so a second country does not need a rewrite |
| NFR-15 | Platforms | Client and worker flows are available on web and mobile at launch with the same features. The swipe view on web uses the list layout or card drag. The admin console is web only |

## Decisions

| Decision | Answer |
| --- | --- |
| Name | Jeeker (Job + Seeker) |
| What it does better | AI matching for both sides, and one profile that covers several categories |
| Launch area | Every city in South Africa, then other countries |
| Payment timing | The client pays at hire and the money is held until the job is done |
| Platform fee | 15% for now, paid by the client on top of the job price |
| Applicant cap | Set by the client on each job |
| Cancellation and refunds | Draft rules are in `docs/cancellation-policy.md`, for legal review |
| Logo | Direction 7: two profile cards under a magnifying glass, with the lowercase wordmark |
| Slogan | "Seek. Job. Work." This is a work in progress and may change |

### Still open

- [ ] The minimum age. Provisionally 18 (owner decision 2026-12-08, `MIN_AGE_YEARS`). Open until issue #57 confirms it.
- [ ] The automatic release window. The draft policy proposes 48 hours.
- [ ] Targets for the four success measures.
- [ ] Exceptions to web and mobile parity (NFR-15). Camera capture for ID and job photos still needs a web equivalent or exception. FR-22 push is native only for this release, with the web notification list covered by #115.
- [ ] The browser floor for web. Proposed: the latest two versions of Chrome, Safari, Edge and Firefox.
- [ ] Which AI model provider to use, and which personal data it is allowed to see.
- [ ] Legal review of the draft policy, worker classification, holding client money, POPIA and the AI ranking.

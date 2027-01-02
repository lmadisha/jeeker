# Jeeker: features

Every feature planned for Jeeker, with its requirement ID and priority. The full
wording and the non-functional requirements are in `docs/requirements.md`, the open
questions in `docs/decisions.md`. Web and mobile ship the same features together.

Priorities: **Must** means the core loop cannot run without it. **Should** is
wanted for launch but can slip. **Could** is only built if time allows.

Totals: 28 features. 21 Must, 6 Should, 1 Could.

## The core loop

A client posts a job, a worker is hired from their profile, the client pays and
the money is held, the job is done, and the worker is paid.

## Features

| ID | Area | Feature | Priority |
| --- | --- | --- | --- |
| FR-01 | Accounts | Sign up and sign in with an SMS or WhatsApp PIN or an email code, then pick client, worker or both. Email-only accounts verify a mobile number before applying, hiring or paying | Must |
| FR-02 | Accounts | Minimum age enforced at sign-up, and ID verified before a first hire or first payout | Must |
| FR-03 | Profile | Worker profile per category: media, rate, area served and availability. One worker can hold several categories | Must |
| FR-04 | Profile | Certificate upload where a category requires one, approved by an admin | Must |
| FR-05 | Jobs | Client posts a job: category, description, date and time, location, fixed price and number of workers | Must |
| FR-06 | Jobs | Worker browses and filters jobs by category, distance, date and pay | Must |
| FR-07 | Jobs | Job alerts for a worker's categories and area | Should |
| FR-08 | Applying | One-tap apply where the profile is the application, with an optional short note | Must |
| FR-09 | Applying | The client can set a cap on applicants, which closes the job to new applications once reached | Should |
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
| FR-28 | Accounts | Sign in with Google, added to the one account the person has, and seen and removed in Settings. Signing in and adding are on the web and in the Android app. iPhones come with Apple sign-in (#164) | Should |

## What makes Jeeker different

- The profile is the application. No CV and no cover letter.
- One worker can offer several categories, and a rating belongs to the category it was earned in.
- AI works for both sides: it recommends jobs to workers and ranks applicants for clients, always with a reason.
- The client's money is held from hire until the job is confirmed done.

## Left out of version 1

- A content feed, following and likes
- Scheduling for recurring jobs. A client rehires the same worker instead
- Agencies or teams applying as one account
- Ads, subscriptions and promoted listings

## Gaps to close before sprint 1

| Gap | Why it matters |
| --- | --- |
| Web parity has no exceptions list | NFR-15 promises the same features on web and mobile, but offline queueing, push and camera capture work differently in a browser. Decide which get an equivalent and which are stated exceptions |
| No requirement for registering a payout account | It appears in the permissions and screens only, so it can be missed in planning |
| ID verification timing conflicts | FR-02 says before a first hire or payout. The permission matrix says before posting or applying |
| 21 Musts is heavy for a small team | Candidates to cut back: ship FR-24 and FR-26 as rule-based scoring first, and move FR-12 out of version 1 |

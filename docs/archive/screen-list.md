> **Archived 2026-12-23. Replaced by [docs/screens.md](../screens.md).** The live screens use other IDs, such as W-01 and C-04.

# Jeeker screen list

**First draft · 10 November 2026**

This is the proposed screen inventory for Jeeker, based on the [product requirements](product-requirements.md) and existing product decisions. Each entry describes what the screen helps someone do. Screen IDs are stable references for later discussion.

The inventory covers **48 Jeeker screens**, **2 provider-hosted screens**, and **1 later rehire screen**. These are product surfaces, not a count of routes or separate layouts. A desktop page may present the same content differently from a phone. Navigation, screen relationships, user-flow diagrams, API mapping and detailed layouts will be defined later.

The shared, worker and client experiences support responsive web, iOS and Android. A responsive web workspace is the proposed starting point for admin operations; native admin access remains undecided. All first-release screens below must be accounted for before public launch, including features exercised during the private pilot. Sign-in, credential checks and provider screens retain the dependencies noted in their descriptions.

## Shared screens

These screens serve more than one role. What a person can see and do still depends on their account and relationship to the record.

| ID | Screen | Description |
| --- | --- | --- |
| SH-01 | Welcome to Jeeker | Introduces finding one-time work and hiring people through their profiles. Explains the basic experience and offers account creation or sign-in. The website and app can use different presentations of this introduction. |
| SH-02 | Sign in / create account | Lets someone access or create their account through the chosen sign-in method. Uses one identity for client and worker capabilities. The exact email, phone or other sign-in options are still to be selected. |
| SH-03 | Verify access / recover account | Completes the selected verification or recovery process and explains expired links, failed verification and retry options. Its controls depend on the chosen authentication method. |
| SH-04 | Account setup and role choice | Collects the display name and lets someone enable finding work, hiring people or both. Explains that they can add the other marketplace role later. Admin access is provisioned separately. |
| SH-05 | Worker profile | Presents the worker's introduction, multiple categories, skills, chosen work samples, credentials and opted-in completed work. This is the reusable profile that does the work of a CV. The owner can preview what other signed-in members see. |
| SH-06 | Notifications | Shows relevant application, booking, support and payment updates, including pilot invitations and reminders. Makes the date, affected work and required action clear. Sensitive messages and exact meeting details stay out of notification previews. |
| SH-07 | Account and access settings | Lets the person edit their display name, manage access using the chosen authentication method, enable the other marketplace role and sign out. Provides account privacy and deletion controls. Role switching never grants admin powers. |
| SH-08 | Help and my queries | Explains how to get help and lists the member's own open and resolved questions. Supports asking a general question before any booking exists. Shows the latest reply and whether a response is needed. |
| SH-09 | Support conversation | Shows one private query, the member's follow-ups, staff replies and its resolution. Resolved conversations remain readable. Being the other party to a booking does not grant access to the reporter's private thread. |
| SH-10 | Report a problem | Collects a general description of a booking or profile problem, such as safety, quality, nonpayment, refund or inappropriate content. Makes the affected person/date clear and confirms the report reference. Does not imply that submitting a report automatically grants a refund. |
| SH-11 | Booking conversation | Lets the client and one confirmed worker discuss arrival and that booking's practical details. Each hired worker has a separate conversation. Part of the first-pilot experience, with closed bookings retaining readable history under the agreed retention policy. |
| SH-12 | Terms, privacy and service policies | Presents the applicable terms, privacy information, 15% client fee explanation, cancellation/refund policy and support information. Displays policy versions where relevant. Member-facing legal wording remains subject to counsel review. |
| SH-13 | Delete account | Explains the deletion request, any outstanding bookings or cases, and records that may need retention. Lets the person submit a request and follow its status. The in-app and web experience must accommodate the approved deletion process. |
| SH-14 | Blocked accounts | Lets a member review and remove their own blocks. Explains how blocking affects future contact while preserving existing work, payment obligations and access to support. Exact discovery and hiring effects remain a product decision. |

## Worker screens

The worker experience centres on finding suitable work, showing relevant evidence, keeping track of commitments and understanding when payment has actually arrived.

| ID | Screen | Description |
| --- | --- | --- |
| WK-01 | Set up / edit worker profile | Collects the introduction, city, skills and multiple work categories in one profile. Shows what is still needed before applying. A worker can become ready without media, a CV or previous Jeeker work. |
| WK-02 | Manage portfolio | Lets the worker add captioned samples, tag them by category, arrange their order and control visibility. Shows upload progress, failures and moderation notices. Media remains optional. |
| WK-03 | Qualifications and credentials | Lets the worker record a qualification, issuer, relevant categories and expiry date. Separates self-declared information from an independent check and shows expired evidence honestly. The checking process must be agreed before verified badges are offered. |
| WK-04 | Availability and travel areas | Records when and roughly where the worker wants to work across South African cities. Helps assess schedule and travel fit without exposing the worker's private availability to clients. |
| WK-05 | Find work | A social-style feed of open dated opportunities showing fixed worker pay, approximate area, hours, category and client identity. Supports search/filtering and AI-assisted suggestions with reasons. Remains usable without images or AI and preserves position after viewing a job. |
| WK-06 | Job details | Explains the work, requirements, date, hours, approximate area, pay and available places for one opportunity. Shows schedule clashes and lets the worker privately estimate pay after transport. Exact arrival details become available only after a confirmed hire. |
| WK-07 | Review and send application | Lets the worker choose the profile evidence that leads this application and write or edit a short statement. AI may draft from their actual information. Shows the date and terms before the worker explicitly submits. |
| WK-08 | My applications | Lists submitted, withdrawn, selected and closed applications, with their job/date and current outcome. Provides an application detail view and withdrawal where allowed. Does not reveal the client's private shortlist or pass decisions. |
| WK-09 | My work | Lists the worker's upcoming, active, completed and cancelled bookings. Makes the next commitment and work awaiting confirmation or payment easy to identify. Recurring dates appear as independent commitments. |
| WK-10 | Booking details and payment progress | Shows one confirmed assignment, its agreed pay, accessible arrival information and lifecycle timeline. Lets the worker request completion after the scheduled end, cancel where permitted, report a problem and choose whether completed work appears on their profile. Clearly distinguishes client collection from confirmed worker payout. |
| WK-11 | Payout setup and status | Explains whether the worker is ready to receive payouts and what setup remains. Starts the provider's hosted onboarding and shows pending, ready or action-required status after return. Does not expose bank details on the public profile. |
| WK-12 | Invitations | Lists replacement invitations and shows each date's terms, response and final outcome. Lets the worker accept or decline privately. Acceptance means interest in that date; the worker is hired only after client confirmation. The same surface can later support rehire invitations. |

## Client screens

The client experience centres on publishing clear work, comparing people, filling a chosen number of places and completing each worker's booking separately.

| ID | Screen | Description |
| --- | --- | --- |
| CL-01 | My hiring | Summarises the client's postings and work needing attention, such as new applicants, upcoming bookings, completion requests and unpaid completed work. Offers a clear starting point for posting another job. |
| CL-02 | Create a job | Collects the work description, category, required skills, city/area, private meeting details, fixed pay per worker and number of workers needed per date. Supports a one-time date or a bounded weekly series. Can use several form steps while remaining one logical screen. |
| CL-03 | Review and publish job | Shows the complete posting and every proposed date before publication. Itemises worker pay, the 15% client fee, total per worker and maximum cost at full staffing for each date. Makes clear that published material terms are fixed. |
| CL-04 | Manage posting | Shows the published terms and all dates belonging to a posting. Summarises staffing and booking progress per date, including recurring work. Keeps private meeting details available to the owner without suggesting that published terms can be freely edited. |
| CL-05 | Manage job date | Focuses on one date's worker cap, filled/open places, applicants and hired workers. Makes each worker's booking status visible. Closing applications stops further intake without cancelling already hired workers or other dates. |
| CL-06 | Review applicants | Presents applicants in switchable swipe and compact-list views with the same shortlist, pass, undo and profile controls. Shows relevant evidence and optional AI comparisons with unknowns clearly identified. Every applicant remains available for manual review, and hiring needs an explicit confirmation. |
| CL-07 | Worker booking details | Shows the client's agreement with one selected worker for one date, including pay, fee and progress. Lets the client confirm requested completion, cancel where permitted or raise an issue. Managing one worker does not change the other workers' bookings. |
| CL-08 | Review payment | Shows the completed worker's payable amount, client fee and final total before starting hosted checkout. Explains a support-approved adjustment where applicable. Includes processing, failed and already-collected states so the client can recover safely from an interrupted payment. |
| CL-09 | Receipt and refund progress | Displays the itemised receipt only after collection is confirmed. Shows requested remedies and any approved refund's work/fee split and progress. A refund request, an accepted provider operation and a confirmed refund have distinct labels. |
| CL-10 | Find a replacement | Shows a cancelled worker's vacant place and eligible interested shortlisted applicants for that date. Lets the client send invitations, review responses and confirm one replacement against current capacity. Other invitees see when that place has been filled. |

## Admin screens

These screens are for provisioned staff. They provide operational visibility and explicit support actions. Ordinary client hiring and payment actions still require the relevant marketplace role and ownership.

| ID | Screen | Description |
| --- | --- | --- |
| AD-01 | Support queue | Lists questions and reports from both clients and workers with type, age and open/resolved status. Helps staff identify cases needing a reply and distinguish general questions from booking, safety and payment issues. |
| AD-02 | Support case | Shows the report, authorised conversation and relevant context. Lets staff reply and record a reasoned resolution with their identity and time. Resolving the conversation does not itself change a booking or move money. |
| AD-03 | Member directory | Finds accounts across the marketplace using the permitted operational fields. Shows whether each account has client, worker or admin membership. Does not display authentication or payment credentials. |
| AD-04 | Member record | Presents one member's allowed account, profile and marketplace information for investigation. Keeps operational inspection distinct from the public-facing worker profile. Staff cannot use it to impersonate the member or grant themselves a role. |
| AD-05 | Jobs and dates explorer | Searches published jobs and their individual dates across clients and cities. Shows terms, capacity, intake status and staffing context to help explain a booking or hiring problem. |
| AD-06 | Applications explorer | Shows permitted application and client-review records across job dates. Helps staff investigate missing applications or selection problems. Does not let staff shortlist or hire on behalf of a client. |
| AD-07 | Bookings and payments explorer | Lists bookings across the marketplace with worker/client context and completion, collection and payout status. Supports finding a specific transaction or pattern of stalled work without exposing payment secrets. |
| AD-08 | Booking case and remedy review | Shows the booking's event history, related authorised cases and financial summary. Supports reasoned booking outcomes, approved settlements and refund actions through the separate authorised workflows. Other parties' private report text is not automatically copied into a shared outcome. |
| AD-09 | Payment delays | Presents work awaiting completion confirmation, client payment or provider payout, longest wait first. Shows who needs to act and any blocking dispute. Helps staff follow up without confusing a collected payment with a completed payout. |
| AD-10 | Refunds | Lists requested/approved remedies and pending, confirmed or failed provider refunds with their booking references and work/fee amounts. Helps staff explain the current stage and investigate failures. Post-payout recovery requires the separately agreed provider process. |
| AD-11 | Content moderation | Shows reported profile/work-sample content through authorised review access. Lets staff record a reason for hiding or restoring content and preserve the action history. Moderation flags cannot be cleared by the content owner. |
| AD-12 | Credential review | Supports the agreed process for examining qualification evidence and recording an independent check, its basis and expiry implications. This screen remains provisional until the checking owner, evidence access and permitted outcomes are decided. AI does not verify credentials. |

## Provider-hosted screens

These are part of the end-to-end experience, but the selected payment provider owns their sensitive forms. Jeeker still needs clear handoff, return, cancellation and failure states.

| ID | Screen | Description |
| --- | --- | --- |
| HP-01 | Secure checkout | Collects the client's payment details after completion and the Jeeker payment review. Returns to Jeeker, where the actual payment status is checked. A successful-looking return page alone is not proof of collection. |
| HP-02 | Worker payout onboarding | Collects the identity, beneficiary or banking information required by the selected provider. Returns to Jeeker's payout-status screen. Required fields and any extra checks depend on the provider and eligibility decisions. |

## Later screen

This belongs to the later repeat-demand stage rather than the first release.

| ID | Screen | Description |
| --- | --- | --- |
| LT-01 | Rehire previous workers | Lets a client choose one or more previously hired workers and invite them to newly published dates at the displayed terms. Workers accept or decline each date independently using the invitations experience. Acceptance does not reserve a place or automatically confirm the whole group. |

## Supporting views and states

The following need design attention, but they are not counted as additional main screens. Their eventual presentation as a panel, dialog, sheet or inline section remains open.

| View or state | Description |
| --- | --- |
| Role switch | Changes the active client/worker experience while keeping one account. Clearly identifies the current role. |
| Search and filters | City, category, date and skill choices, active-filter summary and reset. Supports every South African city. |
| Private transport estimate | Lets a worker enter an estimated return fare and see pay after travel. The figure stays on their device and does not change the agreed pay or the client's bill. |
| Work sample / credential detail | Presents one piece of evidence with its category, declaration/check status and expiry where relevant. Avoids implying that uploading a sample proves a qualification. |
| AI assistance | Shows suggested matches, editable wording or applicant comparisons inside the relevant task. Explains supporting facts and unknowns and preserves the manual alternative. A separate general AI-chat screen is not proposed. |
| Application detail and withdrawal | Shows the worker's submitted statement, selected evidence and outcome, with an explicit withdrawal confirmation where allowed. |
| Hire confirmation | Identifies the person, date, per-worker cost and remaining capacity before the client commits to hiring. Shortlisting and swiping never stand in for this confirmation. |
| Completion confirmation | Identifies the worker/date and explains whether the person is requesting completion or accepting completed work. Makes issue reporting available alongside confirmation. |
| Cancel booking / close intake | Uses distinct wording for cancelling one worker's booking and stopping new applications for a date. Explains which work is affected and the applicable policy. |
| New general question | Lets a member ask for help without selecting a job or booking. |
| Block confirmation | Explains the effect on new contact and the continued handling of existing work and payment obligations. |
| Loading, empty, failed and offline | Explains what is happening, preserves drafts and offers a safe retry. Empty feeds and portfolios give useful next steps without penalising first-time workers. |
| Changed or unavailable record | Explains a filled place, withdrawn application, expired invitation, removed content or lost access. Avoids presenting an action as successful before it is confirmed. |
| First-use permissions | Explains optional device permissions when needed. Location can be entered manually, and declining notifications or media access must not prevent ordinary job discovery. |

## Principles for the screen descriptions

- Keep the worker profile central, with category-specific evidence and honest first-time-worker states. Media is optional, and the core information works in text.
- Keep the agreed worker pay distinct from the 15% client fee. A worker's private transport estimate is a personal aid, not a new pay rate.
- Treat each date and hired worker independently. Always make the affected date and person clear before hiring, cancelling, confirming completion or paying.
- Distinguish approximate location before hiring from private arrival details for an active booking. Limit conversations and support records to their permitted audience.
- Use the same account and records across web and the apps. Give swipe actions labelled alternatives and support keyboard, screen-reader and slow-connection use.

Follower feeds, likes, public comments, general direct messages, bidding, an escrow wallet and open-ended recurring schedules are outside this screen inventory. The detailed screen mapping will be a separate document once this list has been reviewed.

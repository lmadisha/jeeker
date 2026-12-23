> **Archived 2026-12-23. Replaced by [docs/decisions.md](../decisions.md) and [docs/launch.md](../launch.md).** Open questions and launch checks are now kept there.

# Review decisions and validation

## Decisions to settle

| Decision | Working proposal | What the answer changes |
| --- | --- | --- |
| Launch market and currency | Launch in all South African cities using ZAR. Consider other countries after a market-specific review. | Listing defaults, provider availability, support coverage and payment onboarding. |
| Age eligibility | Design for young adults first. Set a minimum age and onboarding policy before recruitment. | Whether minors can participate, onboarding, visibility and safeguarding. |
| Account model | Let one account activate client and worker roles. Provision admins separately. Prevent self-hiring. | Navigation, ownership checks and support workflows. |
| Recurring work | Up to 12 weekly dates, each selected and paid independently. | Whether workers can later accept a whole series or reserve future dates. |
| Getting paid | Fixed per-date pay. Require a payout-ready worker at selection and show the requirement before applying. | 15% paid by the client. Confirm tax treatment, provider, payout timing and worker take-home display. |
| Unpaid work and disputes | Show unpaid completed work, enable escalation and give support an auditable resolution path. | Reminder deadlines, remedies for nonpayment, refund authority, chargeback handling and support staffing. |
| Profile visibility | Signed-in member discovery and optional display of completed work. Start with captioned images. | Privacy expectations, moderation, media cost and whether public sharing or video belongs in a later release. |

The first decisions to settle before payment integration are participant eligibility, fee tax treatment and who bears nonpayment risk. The proposed model allows a client to owe money after work is complete. It gives the worker a record of the debt and a route to support. Any payment guarantee would require its own product and funding decision.

## Acceptance walkthrough

| Scenario | Expected observation | Requirement |
| --- | --- | --- |
| First-time worker joins without media or references | They can finish a profile and apply. The client can see their skills and introduction. | R1, R5 |
| A client publishes three weekly dates and retries after losing connection | One posting and three correctly timed dates exist. Booking the middle date leaves the others open. | R2, R3, R6 |
| A worker opens a profile from a filtered feed on a slow connection | Text loads independently of media. Returning restores filters and scroll position. | R4 |
| Two devices select different workers for the last available place | One booking wins. Subsequent reads agree on the filled cap. Remaining applicants can see the date is full. | R6 |
| A worker withdraws while the client selects | Either withdrawal or selection wins under the date lock. Both parties see a consistent outcome. | R5, R6 |
| A member opens another person's application or private meeting link | The service denies access. The selected worker can retrieve arrival details for their active booking. | R6, R9 |
| A worker requests completion and the client contests it | The booking enters review. Checkout becomes available only after recorded completion. | R7, R8 |
| Checkout times out and the client taps pay again | The system resolves the original attempt before offering a fresh charge. Duplicate events yield one receipt. | R8 |
| Provider confirms collection, then payout fails | Client sees a receipt. Worker sees a payout issue. Support can trace the original transaction. | R8 |
| Worker chooses to display a completed booking and later hides it | Other members see the title and month only while visibility is enabled. | R9, R10 |
| Worker adds two categories and edits an AI draft | Both categories lead to relevant results. No application is created until the worker confirms. | R11, R12 |
| Client shortlists on web and opens the phone list | Both views retain the same decision and permit undo. Only an explicit hire uses capacity. | R13, R14, R15 |
| One of three workers cancels before start | One place reopens while the date remains available. Other bookings and payments are unaffected. | R15, R16 |
| R200 work refund on a collected R1,150 bill | The proposed refund is R230 including R30 of the client fee. A repeated event issues one refund. | R8, R16 |
| Client and worker ask unrelated questions | Each sees only their own thread. An admin sees both, can reply and can resolve either. | R17 |
| Staff access is revoked | The account loses cross-account reads and resolution privileges. Existing replies and resolutions retain their authors. | R18 |

## Prototype and pilot checks

| Requirement | Walkthrough | Measure |
| --- | --- | --- |
| R19 | Compare two shifts with images disabled. Enter a fare and identify a conflicting booking. Check that the client view contains neither the fare nor the worker’s private schedule. | Can workers identify an attainable shift and the pay after their fare? Track withdrawals attributed to travel or timing. |
| R20 | Submit a DJ application and a lifeguard application from the same new profile. Check which evidence leads in both client views, including a qualification that expires before the shift. | First-time applicants shortlisted and hired, completed hires, and reports of misleading evidence. |
| R21 | Cancel one of three bookings and have two shortlisted workers accept invitations for the last place. Confirm one. Verify the other two original bookings keep their terms, the unsuccessful invitee receives the outcome, and only the client and the replacement can access the new booking thread. | Time from cancellation to replacement, vacant places at shift start, and arrival-related queries per 100 bookings. |
| R22 | Walk through a client who has not confirmed, a completed booking awaiting collection and a collected payment awaiting payout. Replay a reminder and a provider event. | Time to confirmation, share of completed bookings still uncollected seven days after confirmation, payout delay after collection, and admin resolution time. Include only bookings old enough to observe the full seven days in that share. |
| R23 | Invite last week’s crew for three Saturdays. One worker accepts two dates, another declines, and a new applicant fills an open place. | Compare repeat posting time, acceptance per invited worker-date, completed repeat bookings and first-time-worker hires. |

Review pilot results by city, work category and first-time versus returning workers. Use observed repeat postings to decide when to introduce R23.

## Suggested review order

1. Walk through the requirements as a first-time worker and a first-time client. Decide whether the profile, application and payment screens answer each person's immediate questions.
2. Review the account, recurrence and completion rules against the UML and ERD. Record decisions against the initial SQL migration.
3. Exercise competing selections, permission boundaries and payment retries against a sandbox provider during implementation. Verify receipt and payout separately.
4. Pilot with a small cohort after the eligibility, support and payment policies are agreed. Use the measures in the PRD to decide which part of the journey needs attention first.

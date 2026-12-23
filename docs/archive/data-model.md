> **Archived 2026-12-23. Replaced by [docs/database.md](../database.md).** This describes the first schema draft, which the app does not use.

# Jeeker database model

The [marketplace migration](../../database/001_jeeker.sql) and [role and support migration](../../database/002_roles_and_support.sql) define the physical schema. This diagram follows the main path from a multi-category worker profile to a refund. The database guide lists supporting tables, access rules and service-owned checks.

![Jeeker logical ERD showing multiple workers per date, categories, payments and refunds](diagrams/marketplace-erd.svg)

[Full-size ERD](diagrams/marketplace-erd.svg) · [Editable source](diagrams/marketplace-erd.puml) · [Database guide](../../database/README.md)

| Relationship | Meaning |
| --- | --- |
| Account → client, worker and admin | Client and worker memberships can coexist. A trusted operator grants or revokes admin membership separately. Each worker has one profile and many portfolio items and categories. |
| Account → query → replies | A member can file a general question or a targeted report. Each reply retains its author, timestamp and whether the author acted as an admin. New resolutions require a current admin. |
| Posting → dates | The client sets the category, city, schedule, fixed pay per worker and hiring cap. Weekly dates carry independent capacity. |
| Date → applications → bookings | Each worker applies once per date. Each successful application gets one booking. A composite key guarantees the booking belongs to the application’s date. The number of occupied places cannot exceed the posted cap through the hire command. |
| Booking → payment | Snapshot worker pay, fee rate, fee amount, client total, currency and policy version at hiring. On completion the client pays per worker. A documented partial settlement may reduce the earned portion before checkout. |
| Payment → attempts, events and refunds | One logical collection may have retries. Each refund identifies the booking issue, work amount and fee amount. Pending refunds reserve the remaining refundable balance. |
| Candidate review | An application stores the client’s shortlist or pass decision, independent of the hiring state. Both views read the same record. Worker-approved application text is stored on the application. AI suggestions are generated on demand. |

The member-facing website and apps use the same service API. Read a worker’s private meeting instructions only for that worker’s active booking. The posting client sees review decisions for their own applicants. The admin applicant view includes review state across postings. Public-facing profile projections omit financial, identity-provider, moderation and refund details.

## Data needed for the phased requirements

The ERD above describes the current migrations. The following design changes are planned for the stages in the [product requirements](product-requirements.md).

| Requirement | Existing records to reuse | Data or access changes to design |
| --- | --- | --- |
| R19 · Travel and availability | Posting area, pay, date times and the worker’s confirmed bookings | Capture the worker’s available hours and preferred travel area. Calculate the optional fare estimate privately on the worker’s device. It never changes a booked amount. |
| R20 · Evidence | Worker categories, portfolio items, applications and completed bookings | Associate evidence with relevant categories and preserve the worker’s ordering for each application. Record credential issuer, expiry and independent check details where applicable. Applicant comparisons use the review outcome and evidence the worker chose to share. |
| R21 · Coordination and replacements | Booking participants, shortlisted applications, cancellation and per-date capacity | Tie each message to one booking and its author. Record the invited worker, date, terms, response and final outcome. Enforce a separate conversation for each worker’s booking. |
| R22 · Payment follow-up | Booking transitions, collection and payout timestamps, and booking-linked support queries | Derive the outstanding stage and its age from recorded events. Track reminder delivery by booking, stage and scheduled reminder so retries do not send duplicates. |
| R23 · Repeat invitations | Completed bookings, posting dates, applications and caps | Reuse the invitation design per worker and date. Link the invitation to the completed work that made the worker eligible. Check terms and remaining capacity on confirmation. |

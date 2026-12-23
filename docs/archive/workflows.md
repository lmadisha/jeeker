> **Archived 2026-12-23. Replaced by [docs/pseudocode.md](../pseudocode.md).** These diagrams take payment after the job. The client now pays at hire.

# UML workflows

## Hiring and payment sequence

Read downward to follow one worker’s booking. Arrows identify who takes each action. Both users see the result through their booking screen. The admin handles contested work through a support query. The provider supplies the evidence for a receipt and a worker payout.

![UML sequence from posting and application through selection, completion and payout, with a branch for contested completion](diagrams/hiring-sequence.svg)

[Editable sequence diagram](diagrams/hiring-sequence.puml)

## Booking state machine

A booking begins when a client selects an applicant. It ends as completed or cancelled. Financial events continue on the payment record after completion.

![UML booking state machine with booked, awaiting confirmation, under review, completed and cancelled states](diagrams/booking-states.svg)

[Editable booking state diagram](diagrams/booking-states.puml)

| Record | State rules |
| --- | --- |
| Occurrence | Publication creates an open date. Each hire occupies one place. At the hiring cap the date is full. A client may close intake for the date. Existing bookings require individual cancellation and notice. Past open dates drop out of discovery and reject new applications and selections. Cancelling one booking releases its place on a future date still accepting hires. |
| Application | Submitted can become withdrawn by its worker, selected by the client or closed when the date is cancelled or expires. Withdrawal is final for that date in this draft. |
| Booking | The assigned worker can request confirmation once the scheduled end passes. Under review pauses completion. Support may restore the recorded previous state, record verified completion or cancel, with a reason. |
| Collection | A completed booking shows worker pay plus the 15% client fee due. Starting checkout creates a pending attempt. Definitive failure permits a new attempt. Confirmed collection ends collection retries. |
| Payout | After collection the worker sees payout pending until the provider confirms success or reports a failure. A failed payout stays visible to support. Resolution retries the payout through the provider against the original collection. |

Refunds attach to collected payments. Record the work and fee portions separately. Each worker on a date keeps their own payment and issue history. See the [policy draft](cancellations-and-refunds.md).

A late client response leaves the worker's request visible. The worker can escalate from the booking. A time limit for automatic reminders and a support response commitment are open product decisions. Neither elapsed time nor returning from checkout records money as received.

## Replacement and repeat invitations

A cancellation releases the affected worker’s place for that date. In the pilot, the client can invite shortlisted applicants who still want the work. Each invitee sees the pay, date, hours and approximate area. Accepting signals willingness to work. The client confirms a hire against the remaining capacity. Only then does Jeeker give the newly booked worker the arrival instructions and their own conversation with the client. Previous booking messages stay with their original participants.

For repeat work, the client starts from a completed booking and selects one worker or members of the previous crew. Each new date carries its own terms, invitations, applications and capacity. A worker can accept two Saturdays and decline a third privately. Both invitation paths use the same confirmation step. [Requirements R21 and R23](product-requirements.md)

## When payment stalls

The worker’s timeline shows which action is outstanding and who can take it. Before client confirmation, prompt the client to review completed work. After confirmation, remind the client if collection remains due. Once collection succeeds, route delayed payouts to admin reconciliation. Stop reminders for a stage when it clears, and direct contested work to the issue workflow. Escalation from the timeline attaches the booking and its recorded events to the support query. [Requirement R22](product-requirements.md)

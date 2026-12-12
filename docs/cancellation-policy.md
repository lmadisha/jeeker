# Jeeker: cancellation and refund policy (draft)

This is a draft for legal review, not a final policy. Every number in it is a proposal.

The database checks that all money held for a funded cancellation is accounted
for in the ledger before the booking status changes. An awaiting-payment
booking can be cancelled with an empty ledger.
[Ledger requirements](database.md#money-and-trust)

## When the client cancels

A client can always cancel. What they get back depends on how close the job is, because the worker has turned down other work to hold the slot.

| When the client cancels | Client gets back | Worker receives |
| --- | --- | --- |
| Before hiring anyone | Nothing was charged | Nothing |
| Within 10 minutes of paying | 100% | Nothing |
| More than 24 hours before the start | 100% | Nothing |
| Between 24 hours and 2 hours before the start | 75% | 25% of the job price |
| Less than 2 hours before the start, or the client is not there | 50% | 50% of the job price |
| After the worker has started | No automatic refund. The client raises a dispute | Decided in the dispute |

The values in this table that the app shows live in `CANCELLATION` in `packages/shared/src/constants.ts`. Change them there and here together.

**Platform fee.** The client pays the 15% fee on top of the job price, so it never reduces what the worker earns. The refund percentages above apply to everything the client paid, fee included. Jeeker keeps its fee only on the share the worker receives, so on a full refund Jeeker keeps nothing.

**Rescheduling.** A new date or time needs the worker's agreement. The in-app quote always uses the start time captured at hire so a reschedule cannot reset the notice period.

**In-app quote.** Either party can preview a funded booking before its original start. The funding grace period includes the exact cutoff. Full and partial notice require strictly more than their respective thresholds, so exactly 24 hours is partial and exactly 2 hours is late. The worker’s share of the job price and Jeeker’s share of the fee each round half up to a whole cent. The rest goes to the client. The quote leaves the booking unchanged.

**No charge at all** when the worker does not show up, or when the client cannot go ahead because of a death or hospitalisation.

**Where the numbers come from.** TaskRabbit charges a client who cancels within 24 hours of the task, waives it inside 5 minutes of booking or when the worker does not show, and sets the fee at one hour of the worker's rate ([TaskRabbit policy](https://support.taskrabbit.com/hc/articles/46260411471899)). Jeeker jobs have a fixed price and no hourly rate, so this draft uses a share of the job price instead.

## When the worker cancels

When a worker cancels, the client gets everything back and the job reopens. The worker pays in reputation, not in money.

| When the worker cancels | Client gets back | Effect on the worker |
| --- | --- | --- |
| More than 24 hours before the start | 100% | None. The job reopens to other applicants |
| Less than 24 hours before the start | 100% | A late cancellation is shown on the profile |
| Does not show up | 100% | A no-show is shown on the profile and the account is reviewed |

**Repeat cancellations.** Three late cancellations or no-shows within 90 days suspend the account until an admin reviews it.

**No mark on the profile** when the job was unsafe, was illegal, or differed materially from the post, such as a changed address or extra work.

**Why there is no fine.** Airtasker charges a worker who cancels and deducts it from their next payout ([Airtasker policy](https://www.airtasker.com/au/cancellation-policy)). This draft does not, because a new worker may have no payout to deduct from, and fining workers is a point for the lawyer.

## Disputes, no-shows and refunds

Once a job has started, money moves only by agreement or by an admin's decision. Nothing is refunded automatically.

| Situation | Rule |
| --- | --- |
| Who can raise a dispute | The client or the worker while the booking is funded or marked done, until payment is released |
| Automatic release | 48 hours after the worker marks the job done, if the client has neither confirmed nor disputed |
| Effect of a dispute | The payout is frozen until an admin decides |
| Evidence | In-app chat, photos from either side and the worker's completion photos |
| Decision | An admin releases the payout, refunds the client or splits the amount, within 5 working days |
| Client is not there | The worker waits 30 minutes and reports it in the app. It is treated as a cancellation with less than 2 hours' notice |
| Worker is not there | The client reports it after 30 minutes and is refunded in full |
| How a refund is paid | Back to the payment method the client used. Jeeker does not convert refunds into app credit |
| After the payout is released | No refund through the app. The client contacts support |

Dispute settlements follow the [booking dispute workflow](pseudocode.md#completion-payout-and-disputes). Release pays the full worker price and keeps the fee. A full refund returns the price and fee. A split pays the worker the confirmed amount in whole cents, keeps the fee and refunds the rest of the price.

Refund timing depends on the payment provider and the client's bank, so the policy should promise when Jeeker starts the refund, not when it arrives.

## Questions for the lawyer

The first question decides whether the two tables above can stand as written.

1. Are the 25% and 50% charges "reasonable" under section 17 of the Consumer Protection Act? The Act lets a consumer cancel an advance booking and lets the supplier charge a reasonable fee, judged by the notice given, the chance of reselling the slot and industry practice.
2. Section 17(5) bars any cancellation fee after a death or hospitalisation. Is the wording in this draft enough?
3. Does the cooling-off right in section 44 of the Electronic Communications and Transactions Act apply to a booking paid in the app? If so, how does it sit with the table?
4. Who is the supplier to the client, Jeeker or the worker? The answer decides who owes the client the consumer duties, including quality of service.
5. Are workers independent contractors? Do profile marks and suspensions push the relationship towards employment?
6. Can Jeeker have a client's money held between hire and completion through a payment provider without holding a licence itself?
7. Who carries the payment provider's processing cost when a client is refunded in full?
8. Under POPIA, what is needed for ID documents, for the minimum age, for AI ranking of applicants as automated decision-making, and for sending profile data to an AI provider outside South Africa?
9. Is the name Jeeker free to register as a trade mark and a company name?

## Sources

- [TaskRabbit cancellation policy](https://support.taskrabbit.com/hc/articles/46260411471899), dated 7 May 2025
- [Airtasker cancellation policy](https://www.airtasker.com/au/cancellation-policy), Australia
- [Consumer Protection Act, cooling-off and cancellation](https://mjkinc.co.za/compliance/consumer-protection-act/cooling-off-and-cancellation), a law firm's summary of sections 16 and 17

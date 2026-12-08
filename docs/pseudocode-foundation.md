# Workflow pseudocode

> **Superseded where it disagrees with `docs/pseudocode.md`.** Kept from PR #1. It assumes the client pays after completion and the stack uses Supabase. Current rules: escrow at hire, plain PostgreSQL (see `docs/decisions.md`).

These algorithms describe command behaviour for engineering review. An authenticated session supplies the actor. Each transaction either commits all described changes or rolls them back. For a repeatable command, save its receipt inside the transaction and return the saved result for an identical retry.

## Publish one date or a weekly series

```text
publish(client, terms, requestKey):
  require client role and complete work, place, time and pay fields
  validate city in launch market, category, positive per-worker pay and positive hiring cap
  compute rounded client fee at 1500 basis points and preview per-worker and maximum date total
  derive dates from the local schedule and named time zone
  require 1..12 dates, all future, each with a resolved start before its end
  show the resolved dates and pay and client fee per worker per date for client acceptance
  on acceptance, revalidate schedule and terms on the server
  transaction:
    claim receipt for client, publish, requestKey and accepted terms
    if already committed: return its posting
    insert posting, private meeting details and one open occurrence per date
    save posting ID to receipt
  return posting and dates
```

## Apply and select

```text
apply(worker, occurrenceId):
  require worker role and a complete worker profile
  transaction:
    lock occurrence and load its posting
    require worker differs from posting client
    if application exists for this worker and date: return its current state
    require occurrence accepts applications, has spare capacity and starts in the future
    insert submitted application using unique (occurrenceId, worker.id)
  return application

select(client, applicationId):
  transaction:
    resolve application to its occurrence; lock occurrence and reload application
    require client owns the posting
    if booking exists for this application: return it
    require future date accepting hires, available capacity, submitted application and payout-ready worker
    insert booking; reserve_place consumes one place, selects application and snapshots terms
    keep other applications available; show full when occupied reaches cap
    record booked transition
  return booking
```

Withdraw and cancel also lock the occurrence first. Withdrawal checks the worker owns a submitted application. Closing intake checks posting ownership, closes pending applications and marks the date closed. Notify each affected party separately when cancelling booked work. If two hires compete for the last place, the second sees the full date. A cancelled booking releases one place.

## Completion

```text
requestCompletion(worker, booking):
  transaction:
    lock booking and require worker is the selected applicant
    if already awaiting confirmation: return booking
    require booked and current time at or after scheduled end
    transition to awaiting confirmation and append actor and time

confirmCompletion(client, booking):
  transaction:
    lock booking and require client owns the posting
    if already completed: return booking
    require awaiting confirmation
    transition to completed and append actor and time
  return booking with payment due
```

A participant can report an active booking issue. In one transaction record the report, preserve the previous state and move the booking to under review. Closing the issue requires an admin and a reason. Only the completed outcome makes checkout available.

## Collect payment once and track payout separately

```text
startCheckout(client, bookingId):
  transaction:
    lock booking; require posting owner and completed booking
    get or create the unique payment for that booking
    if already collected: return receipt
    reuse an unresolved attempt, or create one after definitive failure
    bind attempt to approved work amount plus rounded client fee, currency and worker beneficiary reference
  request hosted checkout using the attempt ID as the provider idempotency key
  on timeout: retain pending attempt and schedule reconciliation
  on success: record provider reference without regressing a later state
  return checkout link or current status

receiveEvent(rawBody, signature):
  verify provider signature before accepting the event
  durably insert by provider event ID if new
  acknowledge after durable insert; a background worker consumes pending events

processEvent(event):
  find associated attempt using server-issued reference
  if unmatched: retain pending and retry reconciliation
  fetch authoritative provider collection and payout state
  transaction:
    lock payment and event; return if event already processed
    verify references, expected amount, currency and beneficiary match
    if mismatched: route to support, suppress receipt and payout confirmation
    apply confirmed collection or definitive failure to the matching attempt
    record payout outcome only for the matching collected payment
    prevent older observations reversing confirmed success
    mark event processed atomically with state changes
```

The reconciler also polls old unresolved attempts when no event arrives. It uses the same verification and transition rules. A failed payout opens a support item and preserves the original receipt. Refunds and chargebacks require a separately recorded adjustment and an agreed support process before live payments.


## Assisted applications and candidate review

1. Retrieve eligible dates across the worker’s selected categories and city preferences. Ask the model for reasons grounded in the posted requirements and profile facts.
2. Let the worker review and edit a proposed statement. Only their explicit submit action calls apply. Generate the same manual application if the model is unavailable.
3. On the client side load only this client’s applicants. Offer evidence-based comparisons, a full unranked list and the same reversible review actions in swipe and compact views. Confirm a hire through select.

## Decide and issue a refund

1. Authorise the admin reviewer, capture both accounts and resolve the booking issue. Compute the approved work and corresponding fee portion against the original collection.
2. Create the pending refund and command receipt atomically. The database reserves both balances. Return the original refund on a repeated command.
3. Call the provider with the refund ID as the idempotency key. Keep uncertain requests pending. Record confirmed or definitively failed after provider verification. A definitive failure releases the reservation.
4. Send both parties the decision and update the client receipt. Reconcile any worker payout recovery separately using the provider’s approved process.

## Member queries and admin review

1. Derive the account from the authenticated session. A client or worker opens a general query, or uses the existing report workflow for a specific booking or profile.
2. List queries for the reporter. When the current account has admin membership, return the whole queue and permit read-only lookups across marketplace records.
3. On reply, lock the query, verify that it is open and that the caller is the reporter or an admin. Store the message, author and time.
4. On resolution, check admin membership and record the outcome, resolver and time in one conditional update. Show the resolution to the reporter. Apply any approved booking or financial action through its own command.

## Confirm a replacement or returning worker

1. Verify the posting owner and the worker’s eligibility for the invitation. Record the offered date and terms. A replacement comes from that date’s interested shortlist, and a returning worker comes from the client’s completed bookings.
2. Accept a response only from the invited worker. Record it for that date. Until confirmation, the worker sees the invitation status and approximate area.
3. On client confirmation, lock the date and invitation. Return the existing booking on a retry. Require an accepted invitation, current terms, a future open date and spare capacity. Reuse the worker’s eligible application for that date, or create one from their accepted rehire invitation. Run the ordinary selection command in the same transaction.
4. Publish notifications after commit. When the last place fills, close outstanding invitations for that place and notify the other invitees. Open a separate booking conversation for the confirmed worker.

## Follow up on a delayed booking

For each unresolved stage, derive its start time from the latest relevant booking or payment event. At the configured reminder time, recheck the stage, skip active disputes and completed stages, and deduplicate the reminder by booking, stage and scheduled time. Display stalled bookings in the admin queue by descending wait time. A worker escalation links to an existing open query for that delay or creates one. Only verified lifecycle events advance the money states.

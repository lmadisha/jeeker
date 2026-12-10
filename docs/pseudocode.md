# Pseudocode

## Posting and applying

A job is the listing and a booking is one hire on it, so a job that needs three waiters has three bookings. All of this logic runs in the API, never on the phone.

| Record      | Statuses                                                                        |
| ----------- | ------------------------------------------------------------------------------- |
| Job         | IN_REVIEW, OPEN, FILLED, COMPLETED, CANCELLED, EXPIRED                          |
| Application | PENDING, HIRED, REJECTED, WITHDRAWN                                             |
| Booking     | AWAITING_PAYMENT, FUNDED, MARKED_DONE, COMPLETED, DISPUTED, REFUNDED, CANCELLED |

```
function postJob(clientId, input):
    client = users.get(clientId)
    require can(client, "jobs.post", none)             // client type, level 2
    category = categories.get(input.categoryId)
    require category.isActive
    require input has title, description, startsAt, location, price, workersNeeded
    require input.startsAt > now

    job = jobs.create({ ...input, clientId, status: OPEN })

    if category.needsReview or containsFlaggedWords(input):
        job.status = IN_REVIEW                         // "Other" and risky posts
        notifyAdmins(job)
    else:
        notifyWorkersNear(job)                         // offering this category, in range
    return job
```

```
function applyToJob(workerId, jobId, note):
    require can(users.get(workerId), "applications.create")   // level 2 and above
    note = validateAndTrimOptionalNote(note, maxCharacters: 500)
    job = jobs.getVisibleTo(workerId, jobId)
    require job exists and workerId != job.clientId
    require job.status == OPEN and job.startsAt > now
    require job.acceptingApplications
    require not applications.exists(jobId, workerId)  // withdrawn still counts
    offering = offerings.getActive(workerId, job.categoryId)
    require offering exists

    return applications.create({ jobId, workerId, offeringId: offering.id, note, status: PENDING })
```

FR-09 will auto-close applications when the cap is reached. Issue #79 checks the existing pause flag. Certificate checks, blocked-pair checks and notifications are deferred.

The application stores no CV. The client's applicant list is built from each worker's offering for that category.

## Hiring and escrow

A hire becomes real only when the payment provider confirms the money, not when the client taps Hire. The app is never trusted to say that a payment succeeded.

```
function hireWorker(client, applicationId):
    require can(client, BOOKINGS_HIRE)
    booking = transactionAs(client.id):
        application, job = loadVisibleApplicationAndJob(applicationId)
        require job.clientId == client.id
        require job.status == OPEN
        require application.status == PENDING

        fee = feeCents(job.priceCents)
        insert booking with job, application, parties, price, fee, currency and original start
            status = AWAITING_PAYMENT
            database guard sets expiresAt = now() + money_config.payment_window_minutes
            // Partial unique indexes allow one live booking per job and per application.
        return booking

    checkout = await paymentProvider.createCheckout({
        amount: { cents: booking.priceCents + booking.feeCents, currency: booking.currency },
        reference: booking.id,
        expiresAt: booking.expiresAt,
        idempotencyKey: "checkout:" + booking.id })
    return { booking, checkoutUrl: checkout.url }
```

If checkout fails, the API returns 502 and the booking remains unpaid. The application
stays pending until verified funding. After the sweep cancels the expired booking,
the client can hire the same pending application with a fresh key. The cancelled
booking remains in history. See the [hire contract](api.md#hiring-payment-and-completion).

S-11 opens the existing checkout for a verified client who owns an
awaiting-payment booking before its deadline. Hire and resume call the same checkout helper with
the booking’s stored total, currency and deadline, return URL and `checkout:<booking id>`
key. Only the webhook changes funding state or writes a hold to the ledger.
See [Resume checkout](api.md#resume-checkout).

C-07 reads the current booking state through the [booking API](api.md#hiring-payment-and-completion).
The five-minute waiting timeout controls polling. The booking’s `expires_at`
controls the payment countdown. Only the webhook can confirm the hold.

The [payment webhook](api.md#payment-webhook) verifies the provider signature
before using `jeeker_system`. A booking row lock serializes concurrent
deliveries. The hold and three status updates commit together. One live
booking per job means the first funding fills the job. Other pending
applications stay pending.

```
function onPaymentMessage(rawBody, headers):
    verified = await paymentProvider.verifyMessage(rawBody, headers)
    if !verified.ok: return 400
    event = verified.event
    if event.type == CHARGE_FAILED: return 200

    in one system database transaction (a failure here returns 500):
        lock event.id
        if unmatchedCharges.exists(event.id): return 200      # replay
        if !isUuid(event.reference): recordUnmatched(UNKNOWN_BOOKING)
        booking = bookings.getForUpdate(event.reference)
        if !booking: recordUnmatched(UNKNOWN_BOOKING)
        if booking.status != AWAITING_PAYMENT:
            if ledger.hasHold(event.id, booking.id): return 200   # replay
            if booking.status != FUNDED: recordUnmatched(NOT_PAYABLE)
        total = booking.price + booking.fee
        if event.amount != Money(total, booking.currency):
            recordUnmatched(AMOUNT_MISMATCH)
        if booking.status == FUNDED: recordUnmatched(DUPLICATE_CHARGE)
        if job.status != OPEN or application.status != PENDING:
            recordUnmatched(NOT_PAYABLE)
        result = ledger.append(event.id, HOLD, booking.id, total, booking.currency, transaction)
        if result == CONFLICT: recordUnmatched(DUPLICATE_CHARGE)
        booking.status = FUNDED
        booking.fundedAt = now()
        application.status = HIRED
        job.status = FILLED
    # recordUnmatched inserts one pending row, on conflict do nothing, then the
    # webhook logs the alarm (ids only) and calls refundUnmatched(event.id).
    return 200

function refundUnmatched(eventId optional):      # after the webhook and every 60 seconds
    if live provider and REFUNDS_LIVE != "true": return    # rows stay pending
    for each pending row that is due (for update skip locked):
        try paymentProvider.refund(reference, amount = row.amount, key = row.idempotencyKey)
            mark REFUNDED with the operation id
        on provider error:
            attempts + 1 < 8: stay PENDING, next_attempt_at = now + min(60 * 2^attempts, 3600) seconds
            else: mark FAILED with last_error and log an alarm (ids only)
```

An alarm is logged after the transaction and acknowledged with HTTP 200. An
unexpected database error rolls back the transaction and returns HTTP 500 so
the provider can retry. A charge on a booking already cancelled by expiry
raises `NOT_PAYABLE` and writes no ledger entry. The admin handles refunds
manually until the TradeSafe adapter implements [#225](decisions.md#open).

```
pg_cron every minute: expireUnpaidBookings()            // public.expire_unpaid_bookings()
    select AWAITING_PAYMENT bookings with expiresAt <= now() for update skip locked
    for each selected booking:
        try in its own exception block:
            booking.status = CANCELLED
        on failure: log booking ID and error message, then continue
    // Applications stay pending. No ledger entries are written.
```

PLATFORM_FEE_RATE is 0.15 for now. The client pays the fee on top of the job price, so the worker receives the full price. job.applicantCap is set by the client when posting.

## Completion, payout and disputes

Client confirmation and automatic release use the same database transaction to settle a booking and queue the payout. The API dispatcher sends the payout after the transaction commits. [Ledger requirements](database.md#money-and-trust)

For client confirmation, `release_booking` relies on the API's `can()` and
ownership checks and checks booking state again under lock. A disputed booking
returns `invalid_state`.

```
function markDone(workerId, bookingId, idempotencyKey):
    require can(worker, bookings.mark_done)
    replay only successful requests on this API process
    booking = bookings.getAsUser(workerId, bookingId)
    require booking.workerId == workerId
    require booking.status == FUNDED
    require now >= booking.job.startsAt
    change funded booking to MARKED_DONE as workerId
        database sets marked_done_at to its transaction time
        database guard sets auto_release_at from marked_done_at and money_config.auto_release_hours
    return booking with optional proof photos already uploaded through the proof endpoint
    // The client sees the booking in To confirm. Push notification is tracked in #115.

function confirmDone(clientId, bookingId, idempotencyKey):
    require can(client, bookings.confirm)
    require idempotencyKey
    booking = bookings.getAsUser(clientId, bookingId)
    require booking.clientId == clientId
    require booking.status == MARKED_DONE
    release_booking(bookingId) using jeeker_system
    dispatchPayouts(bookingId)
    return bookings.getAsUser(clientId, bookingId)

function release_booking(bookingId):
    in one database transaction, with the booking locked:
        return already_completed if booking.status == COMPLETED
        return invalid_state if booking.status != MARKED_DONE
        ledger.record(RELEASE, booking.id, booking.price, "release:" + booking.id)
        if booking.fee > 0:
            ledger.record(FEE, booking.id, booking.fee, "fee:" + booking.id)
        booking.status = COMPLETED
        payouts.insertPending(booking.id, booking.price, booking.currency, "payout:" + booking.id)
        pg_notify("payouts", booking.id)

pg_cron every minute (#99): release_due_bookings()        // FR-16
    as the function owner, select every MARKED_DONE booking with autoReleaseAt <= databaseNow
    skip locked bookings
    release each booking separately, warning on a failed settlement and continuing the sweep

pg_cron daily at 03:00 UTC:
    remove the scheduler's run details older than seven days

after successful confirm, on LISTEN payouts, and every 60 seconds:
    dispatchPayouts(optional bookingId)
        leave live rows pending until live payouts and real destinations are enabled
        claim pending rows with next_attempt_at <= databaseNow using FOR UPDATE SKIP LOCKED
        in one transaction per row, hold the lock while calling paymentProvider.releasePayout
        the provider must honour the same payout:<id> key on every attempt
        on success record sent and the provider operation ID
        on provider error increment attempts and record payout_provider_error
        at PAYOUT_MAX_ATTEMPTS (8), record failed
        otherwise keep pending and set next_attempt_at to databaseNow + min(1 minute * 2^(attempts - 1), 1 hour)
        sent and failed are terminal
```

Job-level completion, review windows and worker payout notifications belong to
their follow-up workflows.

```
function raiseDispute(userId, bookingId, reason, evidence):
    booking = bookings.get(bookingId)
    require userId in [booking.clientId, booking.workerId]
    require booking.status in [FUNDED, MARKED_DONE]
    booking.status = DISPUTED                          // this stops the automatic release
    disputes.create({ bookingId, raisedBy: userId, reason, evidence, status: OPEN })
    notifyAdmins(booking)

function resolveDispute(adminId, disputeId, decision): // RELEASE, REFUND or SPLIT
    require can(users.get(adminId), "admin.disputes.resolve", dispute)
    booking = disputes.get(disputeId).booking
    if decision.type == RELEASE: settleDisputedBooking(booking) // future dispute workflow
    if decision.type in [REFUND, SPLIT]:
        in one system database transaction, with the booking locked:
            if decision.type == REFUND:
                refund(booking, booking.price + booking.fee)
            else:
                refund(booking, decision.clientAmount)
                payWorker(booking, decision.workerAmount)  // records release and applicable fee
            booking.status = REFUNDED
    auditLog.record(adminId, disputeId, decision)
```

```
function cancelBooking(userId, bookingId):
    booking = bookings.get(bookingId)
    require userId in [booking.clientId, booking.workerId]
    require booking.status == FUNDED
    hoursLeft = hoursBetween(now, booking.job.startsAt)
    amountBack = cancellationPolicy(cancelledBy: userId, hoursLeft, booking.price + booking.fee)

    in one system database transaction, with the booking locked:
        refund(booking, amountBack)
        record any worker release and applicable fee from the remainder
        booking.status = REFUNDED
    if userId == booking.workerId:
        job.status = OPEN                              // the client can hire someone else
        offerings.addCancellation(userId, job.categoryId)   // shown on the profile

function refund(booking, amount):
    refundId = newId()
    ledger.record(refundId, REFUND, booking.id, amount, booking.currency)
    await paymentProvider.refund({
        amount: { cents: amount, currency: booking.currency },
        reference: booking.id,
        idempotencyKey: "refund-" + refundId })         // reuse this key when retrying this refund
```

```
function cancellationPolicy(cancelledBy, hoursLeft, price):   // price = job price plus fee; returns the client's refund
    if cancelledBy is the worker: return price          // always a full refund
    if hoursLeft > 24: return price
    if hoursLeft > 2:  return price * 0.75               // the worker receives 25%
    return price * 0.50                                  // the worker receives 50%

// Checked before this is called:
//   a full refund within 10 minutes of paying
//   a full refund after a death or hospitalisation
//   hoursLeft counts from the original start time if the client rescheduled inside 24 hours
```

These numbers mirror the draft in `docs/cancellation-policy.md` and change with it. The refund is a share of everything the client paid, fee included. The worker receives the matching share of the job price, and Jeeker keeps its 15% on that share only.

## Reviews and profile stats

A worker never writes their track record. It is computed from completed bookings and published reviews, per category.

```
function submitReview(authorId, bookingId, stars, comment):
    booking = bookings.get(bookingId)
    require booking.status == COMPLETED
    require authorId in [booking.clientId, booking.workerId]
    require now < booking.reviewWindowEndsAt
    require not reviews.exists(bookingId, authorId)

    reviews.create({
        bookingId, authorId,
        subjectId: the other person on the booking,
        categoryId: booking.job.categoryId,
        stars, comment,
        visible: false })                              // hidden until both sides are in

    if reviews.count(bookingId) == 2:
        publishReviews(bookingId)

scheduled daily: closeReviewWindows()
    for each booking where reviewWindowEndsAt < now and reviews are unpublished:
        publishReviews(booking.id)                     // one-sided reviews still count
```

```
function publishReviews(bookingId):
    for each review on the booking:
        review.visible = true
        recalculateStats(review.subjectId, review.categoryId)

function recalculateStats(userId, categoryId):
    offering = offerings.get(userId, categoryId)
    offering.jobsCompleted = count of COMPLETED bookings for userId in categoryId
    offering.rating        = average stars of visible reviews for userId in categoryId
    offering.cancellations = count of bookings userId cancelled in categoryId
```

```
function buildProfile(workerId, viewerId):
    worker = users.get(workerId)
    profile = {
        firstName: worker.firstName,
        photo: worker.photo,
        badges: [ idVerified, approved certificates ],
        offerings: for each active offering of the worker: {
            category, rate, areaServed, availability,
            media,                                     // photos and clips of past work
            jobsCompleted, rating, cancellations,
            recentReviews: latest visible reviews in this category } }

    if bookings.existsFunded(viewerId, workerId):      // hired by this viewer
        profile.surname = worker.surname
        profile.phone = worker.phone
    return profile
```

Revealing both reviews together stops one side from holding a rating hostage or retaliating.

## AI matching

Scoring is plain arithmetic on job-related fields. The language model only writes the reason and drafts the note, and it never decides anything.

```
function scoreMatch(offering, job):                      // 0 to 1, needs no AI model
    if offering.categoryId != job.categoryId: return 0
    if not offering.hasApprovedAll(job.category.requirements): return 0
    if distance(offering.areaServed, job.location) > offering.maxDistance: return 0
    if not offering.isAvailable(job.startsAt): return 0

    score  = 0.35 * closeness(offering, job)             // nearer is better
    score += 0.30 * ratingOrCategoryAverage(offering)    // a new worker gets the category average
    score += 0.20 * experience(offering.jobsCompleted)   // flattens out after a few jobs
    score += 0.15 * reliability(offering.cancellations)
    return score
    // never used: photo, name, gender, age (NFR-12)
```

```
function recommendJobs(workerId):                        // FR-24
    jobs = OPEN jobs in every category the worker offers, within range
    ranked = sort jobs by scoreMatch(the worker's offering for that category, job), highest first
    for each of the first 20: job.reason = explain(offering, job)
    return ranked

function rankApplicants(clientId, jobId):                // FR-26
    job = jobs.get(jobId)
    require job.clientId == clientId
    ranked = sort PENDING applications by scoreMatch(applicant's offering, job), highest first
    if a newcomer applied: keep at least one newcomer in the first five
    for each applicant: applicant.reason = explain(offering, job)
    return ranked                                        // shown as swipe cards or a compact list
```

```
function explain(offering, job):
    facts = { distanceKm, rating, jobsCompleted, certificates, availability }   // no name, no photo
    try:   return languageModel.write("One sentence on why this is a fit", facts)
    catch: return "{jobsCompleted} jobs done, rated {rating}, {distanceKm} km away"   // NFR-13

function draftNote(workerId, jobId):                     // FR-25
    draft = languageModel.write("A short, honest note for this job", offering facts, job.description)
    return draft                                         // the worker edits and sends it (FR-27)
```

The four weights are starting points to tune once real hires exist. Nothing here applies, hires or rejects without a person tapping.

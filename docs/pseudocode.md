# Pseudocode

## Posting and applying

A job is the listing and a booking is one hire on it, so a job that needs three waiters has three bookings. All of this logic runs in the API, never on the phone.

| Record      | Statuses                                                                        |
| ----------- | ------------------------------------------------------------------------------- |
| Job         | IN_REVIEW, OPEN, FILLED, COMPLETED, CANCELLED, EXPIRED                          |
| Application | PENDING, HIRED, REJECTED, WITHDRAWN, CLOSED                                     |
| Booking     | AWAITING_PAYMENT, FUNDED, MARKED_DONE, COMPLETED, DISPUTED, REFUNDED, CANCELLED |

```
function postJob(clientId, input):
    client = users.get(clientId)
    require can(client, "jobs.post", none)             // client type, level 2
    category = categories.get(input.categoryId)
    require category.isActive
    require input has title, description, startsAt, location, price, workersNeeded, and an applicantCap that is empty or at least workersNeeded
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
    require no block between workerId and job.clientId  // 409 blocked
    require job.status == OPEN and job.startsAt > now
    require not applications.exists(jobId, workerId)  // also after withdrawing
    require job.acceptingApplications and not isFull(job)  // counted while the job's row is locked (#81)
    offering = offerings.getActive(workerId, job.categoryId)
    require offering exists
    require an approved certificate for each active requirement of the category  // the database checks it again (#263)
    require verified email for workerId  // in the application transaction

    return applications.create({ jobId, workerId, offeringId: offering.id, note, status: PENDING })
```

The limit counts all applications except withdrawn ones. It is counted when needed and not stored: a stored switch made a cancellation and a withdrawal block each other. The application write checks blocks in the same transaction.

Whenever a job becomes CANCELLED, by its client, by a moderator or by the system, a database trigger sets its PENDING applications to CLOSED in the same transaction. An application also locks its job, so one sent during a cancellation is refused (#351).

The application stores no CV. The client's applicant list is built from each worker's offering for that category.

## Hiring and escrow

A hire becomes real only when the payment provider confirms the money, not when the client taps Hire. The app is never trusted to say that a payment succeeded.

```
function hireWorker(client, applicationId):
    require can(client, BOOKINGS_HIRE)
    booking = transactionAs(client.id):
        application, job = loadVisibleApplicationAndJob(applicationId)
        require job.clientId == client.id
        require no block between client.id and application.workerId  // 409 blocked
        require job.status == OPEN
        require application.status == PENDING
        require verified email for client.id and application.workerId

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

S-11 opens the existing checkout for a client with a verified ID and email who owns an
awaiting-payment booking before its deadline. Hire and resume call the same checkout helper with
the booking’s stored total, currency and deadline, the return URL for the caller's `return_to` (app or web) and `checkout:<booking id>`
key. Only the webhook changes funding state or writes a hold to the ledger.
See [Resume checkout](api.md#resume-checkout).

C-07 reads the current booking state through the [booking API](api.md#hiring-payment-and-completion).
The five-minute waiting timeout controls polling. The booking’s `expires_at`
controls the payment countdown. Only the webhook can confirm the hold.

The [payment webhook](api.md#payment-webhook) verifies the provider signature
before using `jeeker_system`. A lock on the charge ID and a booking row lock
serialize concurrent deliveries. The hold and three status updates commit
together. One live booking per job means the first funding fills the job. Other
pending applications stay pending.

```
function onPaymentMessage(rawBody, headers):
    verified = await paymentProvider.verifyMessage(rawBody, headers)
    if !verified.ok: return 400
    event = verified.event                      // event.id names the charge, not the message
    if event.type == CHARGE_FAILED: return 200

    in one system database transaction:
        lock(event.id)
        if the ledger has a hold with event.id:
            if booking, amount or currency differ: return acknowledgeAlarm(EVENT_COLLISION)
            if its booking.status != AWAITING_PAYMENT: return 200
        else if unmatchedCharges has event.id:
            if reference, amount or currency differ: return acknowledgeAlarm(EVENT_COLLISION)
            return 200

        reason = fund(event)
        if reason:
            if the ledger has no such hold:
                unmatchedCharges.insert(event, reason)      // the refund sweep pays it back
            return acknowledgeAlarm(reason)
    return 200

function fund(event):                           // returns why the charge cannot fund, or nothing
    booking = isUuid(event.reference) and bookings.getForUpdate(event.reference)
    if !booking: return UNKNOWN_BOOKING
    if booking.status not in [AWAITING_PAYMENT, FUNDED]: return NOT_PAYABLE
    total = booking.price + booking.fee
    if event.amount != Money(total, booking.currency): return AMOUNT_MISMATCH
    if booking.status == AWAITING_PAYMENT and (job is not OPEN or application is not PENDING):
        return NOT_PAYABLE

    result = ledger.append(event.id, HOLD, booking.id, total, booking.currency, transaction)
    if result == CONFLICT: return DUPLICATE_CHARGE
    if booking.status == FUNDED: fail           // a paid booking without its hold: roll back
    booking.status = FUNDED
    booking.fundedAt = now()
    application.status = HIRED
    job.status = FILLED
```

An alarm is logged after the transaction and acknowledged with HTTP 200. An
unexpected database error rolls back the transaction and returns HTTP 500 so
the provider can retry: a charge that is not saved never gets a 200. A charge on
a booking already cancelled by expiry is `NOT_PAYABLE`. It writes no ledger entry
and is [paid back by the sweep](#completion-payout-and-disputes).

```
pg_cron every minute: expireUnpaidBookings()            // public.expire_unpaid_bookings()
    select AWAITING_PAYMENT bookings with expiresAt <= now() for update skip locked
    for each selected booking:
        try in its own exception block:
            booking.status = CANCELLED
        on failure: log booking ID and error message, then continue
    // Applications stay pending. No ledger entries are written.
```

PLATFORM_FEE_RATE is 0.15 for now. The client pays the fee on top of the job price, so the worker receives the full price. The client may set `job.applicantCap` when posting, and change or remove it later.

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
    // The status trigger queues job_marked_done email for the client.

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
        booking.status = COMPLETED  // queues job_completed email for the worker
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
        on success record sent and the provider operation ID, queuing payout_released email for the worker
        on provider error increment attempts and record payout_provider_error
        at PAYOUT_MAX_ATTEMPTS (8), record failed
        otherwise keep pending and set next_attempt_at to databaseNow + min(1 minute * 2^(attempts - 1), 1 hour)
        sent is final, failed waits for retryFailedPayment
```

Job-level completion and review windows belong to their follow-up workflows.

```
function raiseDispute(userId, bookingId, reason, evidence):
    require can(user, "disputes.raise", booking) and userId in [booking.clientId, booking.workerId]
    validate reason and the caller's optional photo keys
    in one database transaction, with the booking locked:
        return already_disputed if a dispute exists
        return not_disputable if booking.status not in [FUNDED, MARKED_DONE]
        disputes.create({ bookingId, raisedBy: userId, reason, evidence, status: OPEN })
        after insert: booking.status = DISPUTED and queue dispute_opened email for the other party

function resolveDispute(adminId, disputeId, decision, workerCents?):
    require can(users.get(adminId), "admin.disputes.resolve", {})
    in resolve_dispute, with the booking and dispute locked:
        require an active finance or super admin actor outside the booking
        replay an identical decision from the same actor
        require dispute.status == OPEN and booking.status == DISPUTED
        worker = booking.price for RELEASE, workerCents for SPLIT, or 0 for REFUND
        require 1 <= worker < booking.price for SPLIT
        platform = 0 for REFUND, otherwise booking.fee
        refund = booking.price + booking.fee - worker - platform
        record positive refund, release and fee ledger entries
        booking.status = COMPLETED for RELEASE, otherwise REFUNDED
        queue positive refund and payout amounts
        save the decision, amount and staff actor on the resolved dispute
        queue dispute_decided email for both parties using the decision code
        append the dispute.resolve audit entry
    after commit, dispatch any queued refund and payout using their stored keys
```

```
function cancelBooking(userId, bookingId):
    booking = bookings.get(bookingId)
    require userId in [booking.clientId, booking.workerId]
    require booking.status == FUNDED
    require now < booking.originalStartsAt
    quote = cancellationPolicy(callerSide, now, booking.originalStartsAt, booking.fundedAt, booking.price, booking.fee)
    amountBack = quote.refund_cents

    in one system database transaction, with the booking locked:
        ledger.record(REFUND, amountBack)                      // key "refund:" + booking.id
        ledger.record(RELEASE, quote.worker_cents)             // key "release:", only if above zero
        ledger.record(FEE, quote.platform_cents)               // key "fee:", only if above zero
        booking.status = REFUNDED                              // the database needs the outflows to equal the hold
        queueRefund(booking, amountBack)
        payouts.queue(booking.id, quote.worker_cents)          // only if above zero
    if userId == booking.workerId:
        job.status = OPEN                              // the client can hire someone else
        if now > originalStartsAt - CANCELLATION.fullRefundHours:
            offerings.addCancellation(userId, job.categoryId)   // shown on the profile
        application.status = WITHDRAWN
    else:
        job.status = CANCELLED

function queueRefund(booking, amount):
    // One refund per booking, so the key comes from the booking and a retry is the same refund.
    refunds.queue(booking.id, amount, booking.currency, key = "refund:" + booking.id)   // pending row, same transaction

// After commit, and again on a sweep while the row is pending:
function sendRefund(row):
    await paymentProvider.refund({
        amount: { cents: row.amount, currency: row.currency },
        reference: row.bookingId,
        idempotencyKey: row.key })         // the stored key, reused on every retry
    on success record sent, queuing refund_issued email for the client

// The sweep also empties unmatchedCharges, payments that could not fund a booking:
function sendLatePayment(row):
    await paymentProvider.refundCharge({   // this one charge, in full. The hold of the booking stays
        chargeId: row.providerEventId,
        amount: { cents: row.amount, currency: row.currency },
        reference: row.reference,
        idempotencyKey: row.key })         // "refund-unmatched:" + row.providerEventId
    on success record sent, queuing refund_issued email for the client if the booking is known

// #250: a refund, payout or late payment that failed goes out again only when a person asks for it.
function retryFailedPayment(adminId, kind, id):
    require can(users.get(adminId), "admin.payments.retry", {})
    in retry_failed_payment, with the staff row and the payment row locked:
        require an active finance or super admin actor outside the booking
        return not_failed if row.status != FAILED
        row.status = PENDING, row.attempts = 0, row.nextAttemptAt = databaseNow
        // The amount and the key stay, so that the provider cannot send the money twice.
        append the <kind>.retry audit entry
    // The next sweep sends it. The endpoint calls no provider.
```

```
function cancellationPolicy(by, now, originalStartsAt, fundedAt, price, fee):
    notice = originalStartsAt - now
    if by == worker: band = worker
    else if now - fundedAt <= CANCELLATION.graceMinutes: band = grace
    else if notice > CANCELLATION.fullRefundHours: band = full
    else if notice > CANCELLATION.lateHours: band = partial
    else: band = late

    percentKept = 0 for worker, grace, or full
    percentKept = 100 - CANCELLATION.partialRefundPercent for partial
    percentKept = 100 - CANCELLATION.lateRefundPercent for late
    worker = roundHalfUp(price * percentKept / 100)
    platform = roundHalfUp(fee * percentKept / 100)
    return { band, refund_cents: price + fee - worker - platform, worker_cents: worker, platform_cents: platform }
```

Compare timestamps in the same units as each threshold. The read-only
[cancellation quote](api.md#cancellation-quote) uses this calculation after
checking the booking party, permission, funding status and original start. The
[cancellation policy](cancellation-policy.md) describes exceptions such as death
or hospitalisation that require handling outside this quote.

## Reviews and profile stats

A worker never writes their track record. It is computed from completed bookings and published reviews, per category.

```
function submitReview(authorId, bookingId, stars, comment):
    booking = bookings.lock(bookingId)
    require author is verified and active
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

scheduled hourly: closeReviewWindows()                 // pg_cron (#108)
    for each booking where reviewWindowEndsAt < now and reviews are unpublished:
        publishReviews(booking.id)                     // one-sided reviews still count
```

```
function publishReviews(bookingId):
    lock the worker offering for this booking's category
    set every review on the booking visible in the same transaction
    offering.rating = average visible stars for this offering's worker and category
                      where the subject was the booking's worker

function clientRating(clientId):
    return average visible stars where the subject was the booking's client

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
    remove jobs that have reached their applicant limit (#81)
    remove jobs whose client has blocked the worker or is blocked by them
    ranked = sort jobs by scoreMatch(the worker's offering for that category, job), highest first
    ranked = jobs the worker can apply for now, then those that need a certificate not approved yet (#356)
    for each of the first 20: job.reason = explain(offering, job)
                              job.requirements = each required certificate and its status for the worker
    return ranked

function rankApplicants(clientId, jobId):                // FR-26
    job = jobs.get(jobId)
    require job.clientId == clientId
    ranked = sort PENDING applications by scoreMatch(applicant's offering, job), highest first
    if a newcomer applied: keep at least one newcomer in the first five
    for each of the first 10 pending applicants: applicant.reason = languageModel line, if it passes the checks (one line, 120 characters at most, within 2 s)
    every other applicant, or when the model fails: applicant.reason = rulesReason(strongest score component)   // new_worker, close_by, well_rated, experienced (NFR-13)
    the model sees only application id, category, distance in whole kilometres, rating, jobsCompleted, cancellations; it never changes the order
    return ranked                                        // shown as swipe cards or a compact list
```

```
function explain(offering, job):
    facts = { distanceKm, rating, jobsCompleted, certificates, availability }   // no name, no photo
    try:   return languageModel.write("One sentence on why this is a fit", facts)
    catch: return "{jobsCompleted} jobs done, rated {rating}, {distanceKm} km away"   // NFR-13

function draftNote(workerId, jobId):                     // FR-25, reads only
    require can(users.get(workerId), "applications.create")
    facts = applyChecks(workerId, jobId)                 // same checks as applyToJob, up to the offering
    retryAfterSeconds = draftAllowance.take(workerId)
    if retryAfterSeconds is set: return 429 rate_limited with Retry-After
    facts = { category, jobTitle, jobsCompleted, rating } // no name, address, photo or client info
    try:   note = languageModel.write("A short, honest note for this job", facts)
           require note.trim() is not empty and at most 500 characters, within 2 s
           return { note, source: "ai" }
    catch: return { template(facts), source: "template" }  // never an error because of the AI
                                                         // the worker edits and sends it (FR-27)
```

Recommendations and applicant lists use the same AI reasons allowance for the caller. When it is exhausted, both lists use rules reasons. See [AI reasons allowance](api.md#ai-reasons-allowance).

The four weights are starting points to tune once real hires exist. Nothing here applies, hires or rejects without a person tapping.

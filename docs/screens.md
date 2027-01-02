# Jeeker: screen list

Jeeker has 55 screens: 44 for clients and workers, and 11 in the admin console. Each has an ID so the screen map can refer to it later.

> Client and worker flows are available on web and mobile at launch with the same features (NFR-15). Every shared, worker and client screen below is built for both, with the same ID. The admin console is web only.

Web, mobile and admin screens follow the device or browser colour preference. See [the dark mode rules](design.md#26-dark-mode-rules).


Web and mobile share the [offline content](design.md#offline-content-149) and [queued action](design.md#queued-actions-148) patterns.

## Menu (#361)

Someone who is signed in, has finished signing up and is not suspended has a menu: tabs at the bottom on a phone, and an icon rail or a sidebar on a [wider web page](design.md#42-layout-rules). Both apps take the items and the rules below from `packages/shared/src/navigation.ts`.

| Side | Phone tabs | Rail and sidebar |
| --- | --- | --- |
| Worker | For you, Browse, Bookings, Chats, Profile | For you, Browse jobs, Bookings, Chats, Notifications, Earnings, Profile |
| Client | My jobs, Bookings, Chats, Payments, Profile | My jobs, Bookings, Chats, Notifications, Payments, Profile, and a Post a job button |

- The first item is the first screen after sign-in.
- Someone who is both client and worker sees the menu of one side, and switches on Profile or in the sidebar. A page that only one side has brings up that side, and so does an opened booking. The device remembers the side until sign-out. Without one it starts on the worker side.
- A phone shows the tabs on the screens in the table and on Earnings. Every other page has a Back instead, except the steps of sign-in and sign-up. The number of unread notices is on a bell beside the title of For you and My jobs.
- S-01 to S-06 and C-07 are one centred column without a menu.
- On the web, an unknown address shows Page not found and a link back to Jeeker, without a menu. A page that crashes says so in its place and also has Try again (#357).
- Profile (W-09) has a row for each page that is in no menu, and a gear for Settings.

## Shared screens

Seventeen screens are used by clients and workers alike. Building them once is the biggest saving in the app.

| ID   | Screen          | What it shows and does                                                                                                                                                                                                                                                                                                                                                 | Requirement    |
| ---- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| S-01 | Welcome         | Says what Jeeker is and offers Continue with phone and Continue with email. On the web and in the Android app, where Google sign-in is set up, Continue with Google is between them. A first-time Google sign-in turns the page into “One more step”: phone, email or Continue without Google (FR-28)                                                                                                                                                                                                                                                                                                                | FR-01          |
| S-02 | Phone or email    | Search for a country code or use South Africa (+27), enter a local number with automatic formatting, and choose “Send by SMS” or “Send by WhatsApp” for a one-time PIN. Typing or pasting an international number selects its country when identified. The email choice requests a code using the supplied address. The PIN screen resends through the selected channel. If a channel fails to send, the error suggests the other channel after the 30-second resend wait. Adding a mobile number uses the same choices. When a code limit refuses the request, the screen stays and says too many codes were requested from this connection, or that SMS is paused and to choose another way to get the code (2026-12-22, #323). Account email and admin sign-in show the same messages. | FR-01          |
| S-03 | One-time PIN or code | The phone path labels the field and resend action as PIN. The email path labels them as code on web, mobile and admin. A resend refused by a code limit shows the same message as S-02 and starts no countdown (2026-12-22, #323). After 5 wrong codes, S-02 and S-03 say from what time a new code can be asked for, and the resend button counts down to it, in minutes above 60 seconds (2026-12-27, #353). On the web and in the Android app, after the right code from “One more step”, it asks “Add Google to your account?” before signing in: Add Google or Not now. Android’s Back there is Not now (FR-28) | FR-01          |
| S-04 | Role choice     | Client, worker or both. It can be changed later in settings                                                                                                                                                                                                                                                                                                            | FR-01          |
| S-05 | Basic details   | First name, surname, date of birth and optional profile photo. Web and mobile show the current photo or a placeholder and resize a selected image to a JPEG of at most 1,024 px on its longest side. The screen shows upload progress and explains size, format or upload errors. Mobile opens the system photo picker without requesting library access. Stops anyone under the minimum age. On the web, the date of birth is picked as year, then month, then day (#357). Opened from Profile or Settings, it shows the saved names and says that the date of birth is saved and cannot be changed (#372) | FR-02, NFR-02  |
| S-05a | Email | After S-04 and S-05, users with a role save an email address. On the code step, they can enter the six-digit code, request another one, or choose Do this later. The screen shows a retry-later message when email verification is unavailable. TradeSafe sends payment receipts to this address. Apply, hire and checkout require verification. | FR-01, FR-08, FR-14 |
| S-06 | ID verification | Opened from Profile, and from For you while a worker can still verify. Take or choose a clear ID photo. Shows no submission, pending, approved or rejected with the reason and Upload again. Pending submissions can be refreshed. The screen supports retry after connection or upload errors. Any screen whose API call returns `id_not_verified` (Post job, Apply, Applicants, Shortlist, Confirm hire, Chats, Bookings) shows a shared "Not allowed yet" state, "Verify your ID to do this", with a button to S-06. | FR-02 |
| S-07 | Notifications   | A list of events such as a new applicant, a hire, a payment or a message. Tapping one opens the right screen                                                                                                                                                                                                                                                           | FR-22          |
| S-08 | Chats           | Every chat thread, labelled with the job it belongs to                                                                                                                                                                                                                                                                                                                 | FR-21          |
| S-09 | Chat thread     | Messages with one person about one application. Funded contact details are on S-11                                                                                                                                                                                                                                                                               | FR-21          |
| S-10 | Public profile  | A worker as others see them: photo, badges and categories. Each category shows media, rating (stars, one decimal), jobs done and the latest three reviews with the reviewer's first name, or "No reviews yet"                                                                                                                                                                                                                                                    | FR-03          |
| S-11 | Booking detail | Status, job title, start, area, first name and amounts. Shows the address and a call link when the API releases them. An awaiting-payment client sees the countdown and can reopen checkout until the deadline. The assigned worker can open W-08 once the job starts. Both parties see proof after mark-done. The client can confirm and both parties can see completion. | FR-14, FR-15, FR-21 |
| S-12 | Cancel booking  | Booking detail opens a quote for funded bookings before the original start. Shows the cancellation rule and the client refund, worker share and Jeeker share on web and mobile. Cancel booking asks for confirmation ("You get back R…") and sends the shown refund. If the amounts changed it shows the new quote and asks again. On success it shows that the refund is on its way.                                                                                                                                                                                                                                                                                             | FR-17          |
| S-13 | Raise a dispute | A reason with a character counter, up to five optional photos and confirmation that the payout freezes until Jeeker decides                                                                                                                                                                                                                                                                                      | FR-18          |
| S-14 | Leave a review  | Stars and an optional comment, kept hidden until both sides have reviewed                                                                                                                                                                                                                                                                                                        | FR-19          |
| S-15 | Report or block | Choose a reason and report a user or job. For a user, switch on **Block this person** or switch it off to unblock. | FR-20 |
| S-16 | Settings        | Account, Google (FR-28), role switch, language, notification choices, policies, Sign out and account deletion                                                                                                                                                                                                                                                                  | NFR-07, NFR-10 |
| S-17 | Help            | Common questions and a way to reach support                                                                                                                                                                                                                                                                                                                            | FR-20          |

For #114, **Account** on the mobile Profile opens the test notification
control at `/account`. It shows device registration and sending states, the
accepted device count, no accepted notifications, cooldown and connection
errors. It also links to S-16. The gear on Profile opens Settings at
`/settings` on both platforms.

S-16 (#159, NFR-10) reuses S-04 for roles and S-05 for account details. The
language picker lists the available translations and saves English today.
Optional switches control new in-app and push notices of that type. The
payment and cancellation switches are locked on with a shared explanation.
The screen shows save progress, confirmation, offline retry and access errors.
Configured policies open their URLs. When the cancellation URL is unset,
the Help cancellation summary opens within Settings. Unconfigured terms and
privacy links stay hidden.

S-16 shows the email address and its verification status. Change email opens the
address step of S-05a. When an address is pending, Settings opens its code step
and explains that the current address stays active until confirmation. Verify
email also opens the code step for a saved unverified address.

S-16 has a Google part (FR-28, #165) when Google is on the account. **Remove
Google** asks first and names where sign-in codes go from then on. After a failed
try, **Keep Google** reads the account again and says so if Google is gone all the
same. Adding is on the web and in the Android app: where Google sign-in is set up,
the part also shows without Google, with **Continue with Google**. After Google
comes a code for the account's own number or confirmed address, then “Add Google
to your account?”. The open session stays signed in. Cancelled or failed at Google,
Jeeker says that Google was not added: on the web on a page that leads back to
Settings, in the app under the button. If the account is suspended, the page after
Google says that Google cannot be added, and no code is used.

S-03a (FR-01, FR-08, FR-14) opens when applying, hiring or checking out requires
the caller to add a verified mobile number. The user enters a phone number and
its SMS PIN, then returns to the originating action. When the worker needs to
add a number, hire and checkout show that requirement to the client.

S-16 account deletion (#160, NFR-07) requires a connection and asks the user to
confirm before sending the request. It shows an explanation for open bookings
and keeps the original request key for retries after a lost response or pending
cleanup. While deletion is unresolved, the apps show recovery status and pause
ordinary screens and queued writes. Once cleanup is verified, the apps clear
the session, saved reads and queued writes and show that deletion is complete.

On S-07, a successful refresh shows the latest first page. Load more fetches
older notifications from the refreshed list.

S-10 and W-09 show media by category. Clips play inline on web and open in the phone's browser on mobile.

S-10 is the most important screen in the product, because the profile replaces the CV. It needs a deliberate design for a new worker who has no completed jobs yet.

S-08 opens at `/chats` from Chats in the menu. Each row shows the
other person's first name and photo or initial, the job title, and the most
recent message and time. S-09 opens at `/chats/[applicationId]` from a row
or the Message action in C-04, W-04/W-05 or the worker's S-11. The thread
shows messages oldest first, with your messages on the right, and opens at the
newest. On mobile the newest message stays in view when the keyboard opens, and
on the iPhone the title and Report give way to it (#370). Offline messages
show as waiting in the thread and send on reconnect. A refused queued send
shows the reason above the screen. Rejected, withdrawn and closed threads show a read-only
notice. Both screens refresh on focus and poll while visible.

## Worker screens

Fifteen screens take a worker from finding a job to being paid. All are in the first release except W-15.

| ID   | Screen          | What it shows and does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Requirement  |
| ---- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| W-01 | For you         | The worker's first screen, at `/for-you`. The list shows jobs across active offering categories, best fit first. While a worker can still verify, a Verify your ID link stands above it. Rows open W-04. The mobile feed refreshes when you return to it. Each row has the title and pay, then "Urgent" for a job within 24 hours, the local start, rounded distance and suburb (#362). The last line is one reason: the AI's, labelled "Suggested", or a plain reason from the rules (close to you, or matches your category) when the AI is off or fails. A job that needs a certificate the worker does not have approved comes after the others. It names each one with its status, Needed or Pending, and has its own link to W-12 (#356). An empty feed links to Add a category and Browse jobs. | FR-24 |
| W-02 | Browse jobs     | Workers open `/browse` from the menu. The screen requests location and shows open jobs ordered urgent first and then nearest. Rows are as on W-01, with the category in place of the reason (#362). Search by title or description and use Load more to continue. Loading, no results, location unavailable and request failures have distinct states, with retry for failures. On mobile, a refused permission offers the phone's settings, and a phone that has no location says so. On Android, someone can allow the location but decline Google's Location Accuracy: the app then uses GPS or the last known position, and asks again only when it finds neither (#367). Select a row to open W-04                                                                                                           | FR-06        |
| W-03 | Filters         | The Filters toggle below search shows the active count. Choose one category or All, Any distance or 5/10/25/50 km, Any date, Today or Next 7 days, and an optional minimum in whole rand. Apply or Clear starts again at the first page and keeps the search text                                                                                                                                                                                                                                                                                              | FR-06        |
| W-04 | Job detail      | `/browse/{id}` shows title, category, urgency, description, local start, suburb when available, approximate distance, pay, workers needed and the client rating placeholder. It has loading, location and request retry states, an unavailable message for jobs that are no longer open, and a link back to Browse. Apply opens W-05. It stays in view at the bottom while the page scrolls, or in the right-hand column under the pay on the web from 1024 px (#362). If the worker has applied, the screen shows Already applied. When the job has reached its applicant limit, it says that applications are closed, without Apply (#81). When the category has active requirements, a Certificates this job needs block lists each as Approved, Pending or Needed, with a link to W-12 (#72)                                                                                                                                            | FR-06, FR-08, FR-09 |
| W-05 | Apply           | `/browse/{id}/apply` shows the job title, pay, local start and suburb, then the worker’s first name, offering rate, completed jobs and rating (or No reviews yet). An optional note accepts up to 500 characters. Send stays in view like Apply on W-04, and a failed send scrolls to its message (#362). It is unavailable without a matching active offering, while any requirement is not approved (the same block as W-04 and a message explain why), or while the request is sending. The screen reports an existing application or that applications are closed, confirms a successful send, and offers retry for location and transient request failures. The back link returns to job detail. After success or if the job is missing, it returns to Browse. While the note is empty, Draft a note fills it with a suggestion (AI, or a template when the AI is unavailable) marked Suggested until the worker edits it; it shows loading and failure states. When the worker reaches the draft limit, a message asks them to try again later and they can still write a note. The worker taps Send to confirm. An offline application shows as waiting and sends on reconnect. | FR-08, FR-09, FR-25, NFR-03 |
| W-06 | My applications | Opened from Profile, at `/applications`. Shows Pending, Hired, Rejected, Withdrawn and Job no longer available, hiding empty sections. The last one holds applications that closed because the job was cancelled or removed (#351). Rows open job detail or the booking for a hired application with a booking. Confirming withdrawal moves the row to Withdrawn. Covers loading, empty, offline and error states with retry. | FR-08 |
| W-07 | My bookings | Upcoming, Awaiting confirmation, Completed and Disputed tabs. Unpaid bookings are hidden. Rows show the job price and link to S-11. | FR-15 |
| W-08 | Mark job done   | The assigned worker can upload optional proof photos and confirm. Offline confirmation waits for a connection. After acceptance, S-11 shows the release countdown, date and time.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | FR-15, FR-16 |
| W-09 | My profile      | Rows to the pages that are in no menu, a gear for Settings and, for a worker, the public profile with prompts for what is missing. A client sees their first name instead of a public profile. Someone who is both sees the rows of both sides and a switch. A failed load can be retried. On mobile, the profile refreshes when people return to it.                                                                                                                                                                                                                                                                                                                                                                                   | FR-03        |
| W-10 | Add a category  | The worker picks a category. Each row names the certificates it needs and says if the team checks its jobs first (#355)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | FR-03, FR-04 |
| W-11 | Edit offering   | Rate, area served and availability for one category. A category the worker has not saved yet also names the certificates it needs and says to add them in W-12 after saving (#355). After saving the offering, workers can add or remove photos and short clips                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | FR-03        |
| W-12 | Certificates    | Open Certificates from My categories. Upload a photo for a requirement, check for pending, approved or rejected status, and upload again after rejection.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | FR-04        |
| W-13 | Earnings        | Money sent, on its way and still held. Three totals and a row per booking, from the worker's ledger rows and their payouts. A payout that failed says so, and its amount stays under On its way (#266). Empty state "No earnings yet". In the menu from 640 px. On a phone, opened from Profile (#101)                                                                                                                                                                                                                                                                                   | FR-15        |
| W-14 | Payout account  | Bank details, which go to the payment provider and are not stored by Jeeker. Built in #100 for web and mobile: a form, then the saved state "Payout account saved" with Replace. Opened from Profile                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | FR-15        |
| W-15 | Job alerts      | The categories and area the worker wants alerts for. Later release                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | FR-07        |

W-01 uses a compact list that works with a handful of jobs. Distances come from the offering’s base location, so the feed can load without asking for device location.

W-01 and W-02 request just the fields visible in each job card. Browse reopens the last loaded cards offline and hides Load more. W-04 loads the full description separately and can reopen offline once the worker has viewed it. Job posts have no photo or clip attachments, so their cards show text only. W-11 accepts offering clips up to 30 seconds.

## Client screens

Eleven screens take a client from posting a job to confirming it was done. All are in the first release except C-11.

| ID   | Screen                | What it shows and does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Requirement         |
| ---- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| C-01 | My jobs               | The client's jobs grouped as Open, In review, Filled and Completed, with a Post a job action that also shows while the list loads or fails. Until the client's ID is verified, Verify your ID is the filled button. From 640 px that action is in the menu. This is the client's first screen, and the post success screen links to it. Cancelled and expired jobs are omitted                                                                                                                                                                                                                                                                   | FR-05               |
| C-02 | Post a job            | Four steps: category, then details with a date picker, half-hour start times and place, then a rand amount, a workers-needed stepper and an optional applicant limit (#81), then a summary. The price step shows the 15% fee and the total. The place includes an address, an optional public Area (suburb), and "use my current location", which supplies the coordinates. A title, description or area that repeats the address is refused before the next step (#285). The same area field is available when editing. Built in #73 on mobile (`/post-job`) and web (`/post-job`), opened from My jobs and from the web menu | FR-05, FR-09        |
| C-03 | Job detail            | Status, schedule, place, price breakdown, workers needed and an applicant count that opens C-04, including at zero, and the applicant limit if there is one, with a note when it is reached (#81). An open job without a live booking can be edited, or cancelled after confirmation. After an expired payment, or when a worker cancels a paid booking, both actions are back (#352). A job in review can be edited. The edit reuses the posting details and price steps with category read-only. Edit job can raise, lower or remove the limit. After a retryable load error, Try again reloads the job and clears the error when the job loads (#153). | FR-05, FR-09, FR-10        |
| C-04 | Applicants            | Verified clients switch between the compact List and ranked Cards for their own job. The device remembers the choice. Both show a photo or initial, first name, ID verification, rate, completed jobs, rating, one reason line (rules text such as "Has finished 3 jobs", or AI text under a "Suggested:" label) and optional note. List keeps the shortlist and hire actions. After the job is cancelled or removed, applicants who were pending show the status Job closed, without those actions (#351). Cards shows one pending applicant at a time with Shortlist and Reject. Reject removes the card immediately and gives five seconds to undo it before saving. Leaving, switching layout or rejecting another card saves any pending rejection. A failed write restores the card and shows the error. Loading, empty, offline, retry and ID-verification states are available. The end of the deck links to C-05 and the list. | FR-10, FR-26, FR-27 |
| C-05 | Shortlist             | Shortlisted pending applicants in C-04 order with Hire and Remove on each card. Changes are saved by the API. The screen has loading, offline and retry states, plus an empty state that links to C-04. Mobile refreshes on focus. | FR-10               |
| C-06 | Confirm hire          | The worker’s name and photo, job price, 15% fee, the total in large figures and the cancellation summary. The button says the amount, for example Pay R1,725, and opens provider checkout. It stays in view like Apply on W-04, and a failed hire scrolls to its message (#362). The screen shows loading, unavailable-applicant, retryable connection, hire conflict and checkout failure states (#91)                                                                                                                                                        | FR-14               |
| C-07 | Payment               | Provider checkout followed by a waiting screen with the payment countdown. Payment is confirmed when the API reports funding (#92, #95).                                                                                                                                                                                                                                                                                                                                                                                                                                                       | FR-14               |
| C-08 | My bookings | Upcoming, To confirm, Completed and Disputed tabs. Rows show the client total and link to S-11. | FR-15 |
| C-09 | Confirm job done      | The worker's proof photos, the automatic release countdown and a two-step payment confirmation in S-11. Either party can open S-13 while the booking is funded or marked done.                                                                                                                                                                                                                                                                                                                                                                                                                                               | FR-15, FR-16        |
| C-10 | Payments and receipts | Every charge and refund, with a receipt for each. Rows show a Charge or Refund badge, the amount, the job and the date, and open the receipt. On mobile the title scrolls with the list. The receipt shows number, date, job, worker first name, booking, service fee (charges) and the amount, and web has Print receipt. Loading, empty, offline and error states. In the client's menu, and linked from My bookings. Routes `/payments` and `/payments/[id]` on both platforms                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | FR-14               |
| C-11 | Rehire                | A direct offer of a new job to a worker the client has hired before. Later release                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | FR-13               |

The card view and the compact list are one screen with two layouts, not two screens. They share the same data and the same actions.

On web, dragging must never be the only way in. Cards has visible Shortlist and Reject buttons, live announcements, Right Arrow to shortlist, Left Arrow to reject, and Ctrl/Cmd+Z to undo.

## Admin console screens

Eleven web screens let your team verify people, review jobs, settle disputes and send failed payments again. They can stay plain, because only the team uses them.

| ID   | Screen         | What it shows and does                                                                           | Requirement   |
| ---- | -------------- | ------------------------------------------------------------------------------------------------ | ------------- |
| A-01 | Sign in        | Admin accounts only                                                                              | FR-23         |
| A-02 | Overview       | How many items wait in each queue, plus any alert from the daily payment check                   | FR-23, NFR-06 |
| A-03 | Verifications  | ID documents and certificates waiting for a decision, with approve and reject. The ID part is built (#66): queue, image, approve, reject with a reason. Certificates are decided here too (#72): each row is labelled ID document or Certificate with its requirement and category, and the image and decision use the certificate endpoints | FR-02, FR-04  |
| A-04 | Jobs in review | Posts held back for review, with release and remove. Built (#117): reached from the Jobs in review tile, a list, then a detail with Release and Remove with a reason. View job on a report (A-06) opens the same detail for a job in any status, with the status shown. There, an open job can be removed, unless it has a live booking (#351) | FR-23         |
| A-05 | Disputes       | Each dispute with evidence and its money trail, and a decision to release, refund or split. Finance and super admins open the oldest-first queue from Open disputes. Detail shows the booking, evidence, chat and money trail. Release, Refund and Split show each recipient’s amount before confirmation | FR-18         |
| A-06 | Reports        | Reports about users and jobs, with action and dismiss. Built (#111): reached from the Open reports tile, an oldest-first list, then a detail with the reporter, reason, details, target id and open count, and Action or Dismiss with an optional note. On a report about a job, View job opens the job (A-04), so that it can be removed before or after the decision (#351). On a report about a person, View account opens the account (A-07) in the same way, to suspend it (#354). Taking action does not suspend anyone or remove a job by itself | FR-20         |
| A-07 | Users          | Search for a user, see their history, suspend or restore the account. Built (#118): "Find a user" on the overview opens a search by exact phone or name prefix. A result opens the account (masked phone, roles, levels, ID verified, status, history counts). It also opens from a report (A-06) and a support request (A-10), with a way back there (#354). Moderators and super admins enter a reason and Suspend, or Restore; staff targets need a super admin. Loading, empty, error, offline and retry states | FR-23         |
| A-08 | Categories     | Create and edit categories and what each one requires. Built (#119): super admin only, from the overview. A list of every category, active or not, with Add a category, an edit form (name, checked by staff, shown in Post a job and Add a category) and, per category, its requirements to add, rename, stop requiring or require again. Nothing is deleted. Per-area categories are out of scope | FR-23         |
| A-09 | Audit log      | Every admin action and money movement, in order. Built (#120): super admin only, from the overview. The log loads 50 at a time with a type filter, above a Staff list to grant, change or remove an admin level or add staff by user ID | NFR-08        |
| A-10 | Support requests | Messages users sent from Help, open first, with Close. Built (#161): reached from the overview for support, moderator and super admin. Staff cannot close a request they sent | FR-20 |
| A-11 | Failed payments | Refunds and worker payouts that could not be sent, oldest first, with the amount, the job, the booking, the attempts, the error code and the time. A late or wrong payment that must go back (#218) also shows its reference, its payment ID and the reason. Send again asks for a confirmation and then puts the payment back in the queue. The amount and the person cannot be changed. Built (#250): finance and super admins, from the overview. Payments of their own bookings are not in the list | FR-23, NFR-06 |

A-01 offers both phone and email using the same code endpoints as S-02 and S-03.
The console checks staff access after sign-in and on reload, keeps the approved
session in the browser tab, and clears it on sign-out. Non-admin and suspended
accounts see “This console is for Jeeker staff only” on A-01.

A-02 shows the admin’s first name and level, and a tile each for Jobs in review
and Open disputes. It shows zero counts for empty queues, and Retry after a
connection or server error. Finance and super admins can open **Payment alerts**
to see the latest checked date and difference count. The details show the UTC
period and each affected booking reference with its ledger and provider amounts.
The screen also shows when the check is loading, has never run, found no
differences, or failed. Connection and server errors offer Retry (#121). They also
see how many payments could not be sent under **Failed payments**, which opens
A-11 (#250). The overview actions have spacing and wrap onto new rows when needed (#155).

## Where web and mobile differ

The features are the same. These are the places where the way of doing it changes, so each needs its own design.

| Screens                | Mobile                             | Web                                                             |
| ---------------------- | ---------------------------------- | --------------------------------------------------------------- |
| C-04                   | Compact List or swipe Cards with Shortlist, Reject and Undo buttons. The applicant’s profile link offers Shortlist and Reject as screen-reader actions. | Compact List or pointer-drag Cards with buttons, keyboard shortcuts and live announcements |
| S-06, W-08, W-11, W-12 | Take a photo with the camera       | Upload a file, or use the camera where the browser allows it    |
| W-02                   | Location from the phone            | Browser location, with a typed area as the fallback             |
| C-07                   | Provider checkout inside the app   | Provider checkout in the browser                                |
| S-07                   | Push notifications                 | Decided in #115: web uses the in-app list, no web push          |

C-07 uses `/bookings/[id]/payment` on both platforms. Web returns there from
provider checkout. Mobile opens checkout in an in-app browser that closes itself when the
provider returns to the app (#220), and checks the booking while checkout is open. Checks run every 3 seconds, with a **Check
again** action after 5 minutes. The last status stays visible if the connection
drops. A confirmed payment or a closed window gives the client a way back to
the job. After confirmation the client can also open S-11. C-07 and S-11 show
**Pay within {time left}** while awaiting payment. At expiry both show
**Cancelled** and **Payment window ended. You can hire again from the
applicant list while the job is open.** S-11 hides checkout.

S-11 uses `/bookings/[id]` on both platforms. Clients see price, fee and total.
Workers see the job price. S-11 labels the other person as Client or Worker.
The address row shows a pending message while payment is open. After completion,
the client still sees the address and the worker's address row is hidden. When the API shares contact
details, **Contact** shows the other person's first name and a phone link that opens
the dialer. Otherwise the screen says contact details appear once the booking is
paid. The web My bookings link
opens `/bookings`. Mobile has a back button and keeps the stack gesture.
For an awaiting-payment client, **Continue to payment** requests the existing
checkout session. The button is disabled while checkout opens, and any error
appears beside it. Web opens the provider page, which returns to C-07. Mobile
opens the provider in an in-app browser, which closes itself on return, then opens C-07.

For a funded booking, the worker sees the job start time and can open W-08
once that time arrives. W-08 is a separate view within the booking route on
web and mobile. Before confirming, the worker can add up to five optional
photos and see each upload as a thumbnail. Web uses a file picker with camera
capture where supported. Mobile offers the camera and the photo library.
Confirm is disabled during an upload or confirmation. Offline, photo upload
requires reconnecting and the confirmed completion shows as waiting in S-11.
After the API accepts the completion, S-11 updates with **Marked done**, **Releases automatically in {time left}**
and the payment release date and time (#102). The client sees **Marked done**, the proof photos and **Releases automatically
in {time left}**. **Confirm** opens the question **Release {amount} to
{first name}?**. **Release payment** is disabled while sending or offline.

On S-11 and C-09, **Raise a dispute** opens S-13 at `/bookings/[id]/dispute`
on web and mobile while the booking is funded or marked done. Enter a reason,
add optional photos and select **Review dispute**. **Submit dispute** follows a
confirmation that the payout freezes until Jeeker decides. A failed request keeps
the draft and uses the same request key on retry. Both parties see **Dispute open.
Jeeker will decide within 5 working days.** on a disputed booking.

S-11 shows **Completed** for both parties after manual or automatic settlement.
S-11 and the completed C-09 flow link to **Leave a review** during the
14-day review window if the viewer has yet to submit. S-14 at
`/bookings/[id]/review` has a labelled 1–5 star picker, an optional comment
with a 500-character counter, and a retryable submit action. The author can
see a pending review. Both reviews appear after the other party submits.
If the deadline passes first, a job that runs every hour publishes a review
that is alone (#108). Until then S-14 shows the closed state and tells the
author that the review is still private.
The client keeps the price, fee and total. The worker sees **Paid {amount}**
when the API reports a sent payout. Pending and failed payouts have their own
status text.

W-07 and C-08 share `/bookings`. Worker and Client options come from the
account’s current roles and its booking history. The status tabs scroll
horizontally when space is limited.
Marked-done bookings appear under **To confirm** for clients and **Awaiting confirmation** for workers. The Completed tab includes cancelled and refunded bookings.

## States every screen handles

Each screen, on web and mobile, needs five states designed, not only the one where everything works. On a weak connection users will see the other four often.

Web, mobile and the staff console use shared presentation for loading, empty, offline, error and eligibility states. Screens provide the retry and the next action for their context. A read can expose the server message and use the refusal details to route someone to ID verification when it is required. Browsers use online and offline events as well as API reachability. Mobile uses API fetch failures. The offline notice (#153) accompanies [last-loaded content](design.md#offline-content-149) and [queued actions](design.md#queued-actions-148).

Mobile screens recheck eligible actions when the user returns from a prerequisite screen. Apply refreshes the category and certificate status while keeping the worker's note. Earnings reloads after the worker returns from ID verification (#153).

| State           | What the user sees                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Loading         | Grey placeholders in the shape of the content, not a spinner on a blank page                                                                      |
| Empty           | One line saying why there is nothing yet, and a button for the next step                                                                          |
| Offline         | The last content that loaded, a small banner, and actions that queue until the connection returns: an application, a chat message and Mark done, on web and mobile (#148) |
| Error           | The message from the API in plain words, with a retry button                                                                                      |
| Not allowed yet | What is missing, such as ID verification or a certificate, with a button that goes straight to it                                                 |

### Help (S-17, #161)

On web (`/help`) and mobile (`help`), **Help** on Profile and the mobile Account screen opens ten expandable questions, then a **Contact support** form. The questions live in `packages/i18n` and are bundled with the app, so they read offline. Numbers in the answers (fee, release delay, refund percentages) are filled from `packages/shared` constants. The form has a category (account, payment, booking, safety, other) and a message of up to 2000 characters, and sends `POST /v1/support-requests`. Offline, the questions still show and the form shows the offline state with a retry. A failed send keeps the typed text and the same retry key. Someone not signed in sees the not-allowed state with a link to sign in. There is no live chat, and no optional booking picker yet (the API accepts a `bookingId`). Staff read the requests in A-10 in the admin console.

### Reporting (S-15, #109)

On web and mobile, **Report** on a public worker profile, a Browse job or a
chat header opens `/report?targetType=…&targetId=…`. The chat link targets the
other participant, including in an empty thread. Details allow up to 500
characters. Sending disables editing, and an offline retry keeps the draft.
Confirmation reads “Thanks, our team will look at this”.

For a person, **Block this person** loads the caller’s saved setting. The
switch changes immediately and is disabled while saving. If the save fails,
it restores the previous value and shows the error. An offline user can tap
the switch again to retry. A job report has no block switch.

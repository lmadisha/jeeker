# Jeeker: screen list

Jeeker has 52 screens: 43 for clients and workers, and 9 in the admin console. Each has an ID so the screen map can refer to it later.

> Client and worker flows are available on web and mobile at launch with the same features (NFR-15). Every shared, worker and client screen below is built for both, with the same ID. The admin console is web only.

## Shared screens

Seventeen screens are used by clients and workers alike. Building them once is the biggest saving in the app.

| ID | Screen | What it shows and does | Requirement |
| --- | --- | --- | --- |
| S-01 | Welcome | Says what Jeeker is in one line, with a button to start | FR-01 |
| S-02 | Phone number | Search for a country code or use South Africa (+27), enter a local number with automatic formatting, and request a one-time PIN. Typing or pasting an international number selects its country when identified. | FR-01 |
| S-03 | One-time PIN | The user enters the PIN, with a resend option after a short wait | FR-01 |
| S-04 | Role choice | Client, worker or both. It can be changed later in settings | FR-01 |
| S-05 | Basic details | First name, surname, date of birth and optional profile photo. Web and mobile show the current photo or a placeholder and resize a selected image to a JPEG of at most 1,024 px on its longest side. The screen shows upload progress and explains size, format or upload errors. Mobile requests photo library access when tapped. Stops anyone under the minimum age | FR-02, NFR-02 |
| S-06 | ID verification | The user photographs an ID document and sees its status: pending, approved or rejected | FR-02 |
| S-07 | Notifications | A list of events such as a new applicant, a hire, a payment or a message. Tapping one opens the right screen | FR-22 |
| S-08 | Chats | Every chat thread, labelled with the job it belongs to | FR-21 |
| S-09 | Chat thread | Messages with one person about one job. Phone numbers stay hidden until a hire is funded | FR-21 |
| S-10 | Public profile | A worker as others see them: photo, badges and categories. Each category shows media, rating, jobs done and reviews | FR-03 |
| S-11 | Booking detail | The status, the amounts and the other person. Once funded it adds the address and contact details. Its buttons change with role and status | FR-14, FR-15 |
| S-12 | Cancel booking | Shows what cancelling now would refund and pay, then asks for confirmation | FR-17 |
| S-13 | Raise a dispute | A reason and photos, with a note that the payout is frozen until an admin decides | FR-18 |
| S-14 | Leave a review | Stars and a comment, kept hidden until both sides have reviewed | FR-19 |
| S-15 | Report or block | A reason for the report and a switch to block the user | FR-20 |
| S-16 | Settings | Account, role switch, language, notification choices, policies and account deletion | NFR-07, NFR-10 |
| S-17 | Help | Common questions and a way to reach support | FR-20 |

S-10 is the most important screen in the product, because the profile replaces the CV. It needs a deliberate design for a new worker who has no completed jobs yet.

## Worker screens

Fifteen screens take a worker from finding a job to being paid. All are in the first release except W-15.

| ID | Screen | What it shows and does | Requirement |
| --- | --- | --- | --- |
| W-01 | For you | Jobs the AI recommends across all the worker's categories, each with a one-line reason. This is the worker's home screen | FR-24 |
| W-02 | Browse jobs | Workers open `/browse` from signed-in home on web and mobile. The screen requests location and shows open jobs ordered urgent first and then nearest. Each row shows title, category, local start, pay, rounded distance and any Urgent label. Search by title or description and use Load more to continue. Loading, no results, location unavailable and request failures have distinct states, with retry for failures. Select a row to open W-04 | FR-06 |
| W-03 | Filters | The Filters toggle below search shows the active count. Choose one category or All, Any distance or 5/10/25/50 km, Any date, Today or Next 7 days, and an optional minimum in whole rand. Apply or Clear starts again at the first page and keeps the search text | FR-06 |
| W-04 | Job detail | `/browse/{id}` shows title, category, urgency, description, local start, suburb when available, approximate distance, pay, workers needed and the client rating placeholder. It has loading, location and request retry states, an unavailable message for jobs that are no longer open, and a link back to Browse. Below the rating, Apply opens W-05. If the worker has applied, the screen shows Already applied | FR-06, FR-08 |
| W-05 | Apply | `/browse/{id}/apply` shows the job title and pay, then the worker’s first name, offering rate, completed jobs and rating (or No reviews yet). An optional note accepts up to 500 characters. Send is unavailable without a matching active offering or while the request is sending. The screen reports an existing application, confirms a successful send, and offers retry for location and transient request failures. The back link returns to job detail. After success or if the job is missing, it returns to Browse. AI drafting is deferred to FR-25 | FR-08, FR-25 |
| W-06 | My applications | Applications grouped as pending, hired, rejected and withdrawn, with a way to withdraw | FR-08 |
| W-07 | My bookings | Bookings grouped as upcoming, awaiting confirmation, completed and disputed. Each opens S-11 | FR-15 |
| W-08 | Mark job done | The worker adds photos and confirms. Shows when the payment will be released | FR-15, FR-16 |
| W-09 | My profile | The worker's own profile with edit buttons and prompts for what is missing | FR-03 |
| W-10 | Add a category | The worker picks a category and sees what it requires | FR-03, FR-04 |
| W-11 | Edit offering | Rate, area served, availability, photos and clips for one category | FR-03 |
| W-12 | Certificates | Upload a certificate for a requirement and see whether it was approved | FR-04 |
| W-13 | Earnings | Payouts received and amounts still held | FR-15 |
| W-14 | Payout account | Bank details, which go to the payment provider and are not stored by Jeeker | FR-15 |
| W-15 | Job alerts | The categories and area the worker wants alerts for. Later release | FR-07 |

W-01 is where the AI either earns its place or does not. On day one it has little to rank, so it must still look useful with only a handful of jobs.

## Client screens

Eleven screens take a client from posting a job to confirming it was done. All are in the first release except C-11.

| ID | Screen | What it shows and does | Requirement |
| --- | --- | --- | --- |
| C-01 | My jobs | The client's jobs grouped as Open, In review, Filled and Completed, with a Post a job action. Reach it from the signed-in home and the post success screen on web and mobile. Cancelled and expired jobs are omitted | FR-05 |
| C-02 | Post a job | Four steps: category, then details with a date picker, half-hour start times and place, then a rand amount, a workers-needed stepper and an optional applicant cap, then a summary. The price step shows the 15% fee and the total. The place includes an address, an optional public Area (suburb), and "use my current location", which supplies the coordinates. The same area field is available when editing. The applicant cap is not built yet. Built in #73 on mobile (`/post-job`) and web (`/post-job`), reached from the signed-in home for clients | FR-05, FR-09 |
| C-03 | Job detail | Status, schedule, place, price breakdown, workers needed and an applicant count that opens C-04, including at zero. Unbooked open jobs can be edited or cancelled after confirmation. Unbooked in-review jobs can be edited. The edit reuses the posting details and price steps with category read-only | FR-05, FR-10 |
| C-04 | Applicants | Verified clients see a compact list for their own job on web and mobile. Each card shows a round profile photo with an initial fallback, first name, ID verification when present, offering rate when set, completed jobs, rating, optional note and status. The list is oldest first, with loading, empty, offline, retryable error and ID-verification states. Swipe and reject (#83), shortlist (#84), ranking and reasons (#125), profile links (#70) and Hire (#91) follow | FR-10, FR-26, FR-27 |
| C-05 | Shortlist | The shortlisted applicants together, with a hire button on each | FR-10 |
| C-06 | Confirm hire | The worker, the job price, the 15% fee, the total and a short summary of the cancellation rules, with a pay button | FR-14 |
| C-07 | Payment | The payment provider's checkout page inside the app, then a waiting state until the payment is confirmed | FR-14 |
| C-08 | My bookings | Bookings grouped as upcoming, to confirm, completed and disputed. Each opens S-11 | FR-15 |
| C-09 | Confirm job done | The worker's photos, a confirm button, a dispute button and the time left before the payment releases on its own | FR-15, FR-16 |
| C-10 | Payments and receipts | Every charge and refund, with a receipt for each | FR-14 |
| C-11 | Rehire | A direct offer of a new job to a worker the client has hired before. Later release | FR-13 |

The card view and the compact list are one screen with two layouts, not two screens. They share the same data and the same actions.

On web, dragging must never be the only way in. Every card also has visible shortlist and reject buttons and keyboard shortcuts, so the screen works with a trackpad, a keyboard or a screen reader.

## Admin console screens

Nine web screens let your team verify people, review jobs and settle disputes. They can stay plain, because only the team uses them.

| ID | Screen | What it shows and does | Requirement |
| --- | --- | --- | --- |
| A-01 | Sign in | Admin accounts only | FR-23 |
| A-02 | Overview | How many items wait in each queue, plus any alert from the daily payment check | FR-23, NFR-06 |
| A-03 | Verifications | ID documents and certificates waiting for a decision, with approve and reject | FR-02, FR-04 |
| A-04 | Jobs in review | Posts held back for review, with release and remove | FR-23 |
| A-05 | Disputes | Each dispute with its chat, evidence and money trail, and a decision to release, refund or split | FR-18 |
| A-06 | Reports | Reports about users and jobs, with action and dismiss | FR-20 |
| A-07 | Users | Search for a user, see their history, suspend or restore the account | FR-23 |
| A-08 | Categories | Create and edit categories and what each one requires | FR-23 |
| A-09 | Audit log | Every admin action and money movement, in order | NFR-08 |

## Where web and mobile differ

The features are the same. These are the places where the way of doing it changes, so each needs its own design.

| Screens | Mobile | Web |
| --- | --- | --- |
| C-04 | Compact list. Swipe follows in #83 | Compact list with keyboard navigation. Card drag follows in #83 |
| S-06, W-08, W-11, W-12 | Take a photo with the camera | Upload a file, or use the camera where the browser allows it |
| W-01, W-02 | Location from the phone | Browser location, with a typed area as the fallback |
| C-07 | Provider checkout inside the app | Provider checkout in the browser |
| S-07 | Push notifications | Open decision: web push, or email and the in-app list |

## States every screen handles

Each screen, on web and mobile, needs five states designed, not only the one where everything works. On a weak connection users will see the other four often.

| State | What the user sees |
| --- | --- |
| Loading | Grey placeholders in the shape of the content, not a spinner on a blank page |
| Empty | One line saying why there is nothing yet, and a button for the next step |
| Offline | The last content that loaded, a small banner, and actions that queue until the connection returns. Whether web queues actions is an open decision |
| Error | The message from the API in plain words, with a retry button |
| Not allowed yet | What is missing, such as ID verification or a certificate, with a button that goes straight to it |

# Decisions

The rules that hold today, by topic, each with its reason. Check here before you invent a rule. If the answer is not here, ask.

- **To change a rule, change its line.** For a new one, add a line under its topic. Do not keep the old text or add a dated row: Git and the pull request keep the history.
- The brackets at the end of a line name the issues, or the date of a decision without one. **Owner** means that the owner decided it: ask before you change it.
- A question without a final answer is only in [Open](#open), with the rule that holds until then. Other documents link here and keep no list of their own.
- How things were decided before 25 December 2026 is in [the old log](archive/decisions-log.md).

Topics: [Open](#open) · [Product and launch](#product-and-launch) · [Accounts and sign-in](#accounts-and-sign-in) · [Worker profiles and categories](#worker-profiles-and-categories) · [ID checks and certificates](#id-checks-and-certificates) · [Jobs and search](#jobs-and-search) · [Applications and hiring](#applications-and-hiring) · [Bookings, payments and payouts](#bookings-payments-and-payouts) · [Cancellation, refunds and disputes](#cancellation-refunds-and-disputes) · [Reviews](#reviews) · [Chat, notices and email](#chat-notices-and-email) · [Safety and staff console](#safety-and-staff-console) · [AI suggestions](#ai-suggestions) · [Design and app behaviour](#design-and-app-behaviour) · [API and database](#api-and-database) · [Hosting and checks](#hosting-and-checks) · [How we work](#how-we-work)

## Open

The owner answers these questions. When one is answered, delete its row and write the rule under its topic.

| Question | Until then | See |
| --- | --- | --- |
| Does a lawyer approve the cancellation policy, the status of workers, holding client money, privacy (POPIA) and the AI ranking? | The app follows the refund rules of the draft [cancellation policy](cancellation-policy.md). Marks for no-shows and automatic suspension are not built | [Questions for the lawyer](cancellation-policy.md#questions-for-the-lawyer), #56, #133 |
| Which web addresses do the terms, privacy and cancellation pages get? | Settings hides terms and privacy. Settings and Help show a summary of the cancellation rules | #159 |
| Which targets do the four success measures get? | None | #57 |
| Is the slogan final? | "Seek. Job. Work." | |
| Which browsers must the web app support? | Proposed: the latest two versions of Chrome, Safari, Edge and Firefox | #57 |
| Which differences between web and mobile are acceptable (NFR-15)? | Push is mobile only (#114). Both queue the same actions offline (#148). With "Take a photo" on the web, the browser decides between the camera and a file dialog | #57 |
| Does the web show job and profile pages without sign-in? It would help search, but anyone could see the details | No | #57 |
| Is Next.js the final choice for the web app? | The web app uses Next.js | |
| What is the minimum age? | 18 (`MIN_AGE_YEARS`), the owner's provisional answer | #57 |
| When does the web session token move to an httpOnly cookie? The API and the web app need a shared domain for it | The token is in `localStorage`, where any script on the page can read it. The move matters before launch. Mobile uses the secure store | |
| Is ID verification required before posting and applying, or only before the first hire or payout, as FR-02 says? | Before posting, applying and everything else that needs level 2 (#67) | #57 |
| Which categories are there at launch, and which certificates do they need? | The local categories are placeholders | #59 |
| When do we delete files that nothing uses any more: replaced photos, removed clips and uploads without a record? | They stay until the account is deleted | #211 |
| May clips play inside the mobile app? That needs a new package | The phone's browser opens them | #69 |
| Which words hold a job post for review, who keeps the list, and does a match block the post or only flag it? | Only the category (`needs_review`) holds a post | |
| Which service turns a typed address into coordinates? | Coordinates come only from the device: `expo-location` on mobile, the browser on the web | #73 |
| If a job needs several workers, is the price for the whole job or for each worker? How many workers are allowed? | The screens show price plus fee once, and any number is accepted | #87, #88 |
| Do clients see late cancellations and no-shows of a worker, and do three in 90 days suspend the account? The draft policy says yes | No. The profile leaves cancellations out (#70). They only lower the worker's score, for applicants and for recommended jobs (#122, #125) | #56 |
| What does TradeSafe answer? Fees per payment method, minimum and payout fees, VAT, and what the fee is based on. Whether it accepts by itself when `daysToInspect` ends, and whether 48 hours is possible. Whether Jeeker as the agent can decide a dispute and pay out or refund a part. Security, retries and events of its callbacks. Sellers under 18 and FICA checks. How long a `checkoutLink` works. Rate limits and a test account | There is only the fake test provider, and live payments are off | #225 |
| How does the TradeSafe adapter end the checkout when the payment window ends, and pay back one single charge? | Only the test provider pays late payments back. Live payments are off | #218, #225 |
| Is 48 hours the right time before the automatic release? | 48 hours (`AUTO_RELEASE_HOURS`) | #57 |
| Which provider do we use for live chat? | The apps ask the API for new messages | #112 |
| May support staff read chats? | No. Only the client and the applicant can. In a dispute, finance and super admins see the chat of that booking | #57, #106 |
| Do we need all four staff levels at launch? | All four exist. The founders can start as super admins | #57 |
| Where does the staff console run in production? | Nowhere yet. It runs locally | #116 |
| How long do we keep payment records, audit entries, disputes, support requests, private uploads, and the copies that providers hold? | Account deletion removes [what it can](database.md#account-erasure). Nothing else has a time limit | #135 |
| Which AI provider do we use, and which personal data may it see? | None. Rules write every reason. The AI interface has no field for personal data, but it passes job titles as the client typed them | #57, #304 |
| What does the logo look like in small sizes, below about 24 to 32 px? | The normal logo | |
| Bricolage Grotesque has every letter of Afrikaans, Sepedi and Setswana, but not ḓ, ḽ, ṅ, ṋ and ṱ of Tshivenda. What do we do when Tshivenda comes? | English only. A missing letter shows in the system font | #366 |
| Where the app differs from its boards without a written reason, or `screens.md` and `design.md` disagree, which one holds? Which things do we build that only the boards show? | The app stays as it is. The lists and a proposal are in [the comparison](design/coverage.md#comparison-with-the-app-27-december-2026) | #363 |
| How does the staff console look? | Built: the same tokens, headings in Bricolage Grotesque, buttons and fields at least 48 px high. The design boards show the system font throughout, 40 px buttons and 44 px fields | |
| When do repeated requests get a shared store? They need one before the API runs on more than one instance | Each API process remembers its own, except for sign-in codes. A retry that reaches another process, or comes after a restart, can post a second job | #73 |
| Which service tells the team about crashes, failed requests and failed payment messages (NFR-11)? | None. The API writes them to its log, but nobody is told | #458 |
| Must every write carry an `Idempotency-Key`? | Sign-in, picking types, basic details and posting, editing or cancelling a job accept one. The payment webhook needs none. All other writes require one | |
| Do field names in the API use `snake_case` or `camelCase`? | Both exist. Jobs, applications, bookings and earnings use `snake_case`. Payments, certificates and the staff console use `camelCase` | #101 |
| Is it right that the test environment follows `develop`? The issue said `main` | It is set up to follow `develop`, but [not deployed yet](environments.md#not-verified) | #46 |

## Product and launch

- The name is Jeeker, from Job and Seeker. (Owner, 2026-11)
- Jeeker launches in every South African city first and goes abroad later. (Owner, 2026-11)
- Version 1 is for one-time jobs. It has no recurring jobs: a client can hire the same worker again instead. (Owner, #332)
- Jeeker differs from its competitors in AI matching for both sides, and in one profile that covers several categories and replaces the CV. (2026-11)
- Clients and workers get the same features on web and mobile, and both launch together. The swipe view on the web may use the list layout or card drag. The staff console is web only. (Owner, NFR-15, #204)

## Accounts and sign-in

- People sign in with a six-digit code, sent to a phone number by SMS or WhatsApp, or to a verified email address. They pick the channel, and SMS is the default. (#306, #307, #317)
- Jeeker makes and checks every code itself, because neither TextBee nor WAHA does. So one rule holds for every channel: a code lasts 10 minutes, and a new code replaces it. (Owner, #307, #317)
- After 5 wrong codes, the person needs a new code from the next 10-minute window. Asking earlier or through another channel does not reset the count, because guessing would then have no limit. The message names the time from which a new code can be asked for, on both screens. (#309, #317, #353)
- People can also sign in with Google, on the website and in the Android app. On the iPhone it comes together with Sign in with Apple, because Apple asks for a second service (#164). Google stays switched off for users until the owner switches it on for both. Jeeker keeps only the number of the Google account. On a phone Google always sends the email address, name and picture too: Jeeker neither reads nor keeps them. Settings shows whether Google is on the account, and an email to the confirmed address says when it is added or removed, also at a first sign-in with Google. (Owner, #163, #165)
- Removing Google in Settings needs no code, because one tap must not lock out somebody who no longer gets codes. Every other device that came in with Google is signed out, but not the one in use. There is no rule against removing the last way in: an account always has a phone number or a confirmed email address. (Owner, #165)
- The first time, Google alone is not enough. The person signs in with the usual code and then confirms that Google is added. So one person keeps one account, and on a shared computer nobody gets a stranger's Google account without being asked. It works only within 15 minutes after a sign-in with a code. Adding Google in Settings therefore always takes a new code first, to the phone number or confirmed email address that the account already has. Staff sign in with codes only: an account with Google that becomes staff loses it and is signed out. (Owner, #163, #165)
- A small Android piece of our own, in Kotlin, opens Google's phone sign-in (`apps/mobile/modules/google-sign-in`). The free package keeps personal data on the phone, and the other one costs money. (Owner, #163)
- SMS goes through TextBee, with Twilio as the fallback. If TextBee refuses a message or has not reported it sent after 6 seconds, Twilio sends the same code: that TextBee accepts a message does not prove that its phone sent it. 6 seconds keeps the worst case under the API's 30-second limit. (Owner, #322)
- WhatsApp goes through WAHA. A channel that is not set up answers `503 sign_in_unavailable` and does not start the resend wait, so the other channel still works. (Owner, #317)
- One internet connection can ask for 10 codes an hour over all channels, and everyone together for 200 SMS codes. WhatsApp and email go on when SMS is full. SMS stays open to every country, because the aim is to limit the SMS bill without shutting out foreign numbers. (Owner, #323)
- The phone field lists every country, South Africa first. `libphonenumber-js/min` applies the number rules in both apps, and the country names are in the language file. (Owner, #210)
- Applying, hiring and paying need a verified email address and a verified mobile number, because TradeSafe asks for both on every party. A hire checks the worker's too. After sign-in everyone enters an email address, but they can browse before it is verified. (Owner, #306, #307)
- TradeSafe gets the person's real email address, not a Jeeker relay address, so that its receipts arrive directly. (Owner, #306)
- An email address is one plain ASCII mailbox of at most 254 characters, stored trimmed and in lower case. International addresses are refused for now. With a looser rule, two accounts could verify the same inbox. (#306, #309)
- Only a verified address must be unique (`409 email_taken`). Several accounts may save the same unverified one, so that nobody can block or test someone else's address by saving it. (#306)
- When someone changes a verified email address, the old one stays until the new one is confirmed, so that they can still sign in. (#307)
- An account can exist before its details do: first name, surname and date of birth are saved together later. The date of birth is set once, because changing it would defeat the age check. Names may change, so Edit details opens with both of them filled in. It says that the date of birth is saved and does not show it, because the API never returns it, not even to its owner. (Owner, #192, #372)
- Age counts in whole years on the server's UTC date, and the birthday counts as the new age. For the minimum age, see [Open](#open). (Owner, #57)
- A new account picks client, worker or both with `POST /v1/me/roles`. Later changes need `roles.switch`. Suspended and staff-only accounts cannot pick. (2026-12-08)
- `GET /v1/me` answers every signed-in account, so that the app can send each one to the right screen. A new account has no types yet, and a staff account only its staff permissions. (#63)
- Only workers can reach level 3 (payout-ready). Clients reach level 2 at most. (#63)
- People can delete their account. Suspended and staff accounts ask support, because a person must first check open matters. An active booking or unsettled money blocks the deletion. (Owner, #160)
- Deleting ends all sessions and removes personal content, but the ledger and the audit log stay ([exceptions](database.md#account-erasure)). Only `open` and `in_review` jobs become cancelled, so that job history still agrees with the ledger. The same person can sign up again as a new account. (Owner, #160)
- Deleting removes Jeeker's copy of the payout destination and does not call TradeSafe, which keeps its record under its own rules. (Owner, #160)

## Worker profiles and categories

- A public profile shows the first name, photo and ID-verified mark and, for each category that the worker has not paused, the rate, jobs done, rating, latest reviews, photos and clips. It leaves out surname, phone, date of birth, location, availability, cancellations, staff level and payout data: clients see what helps them choose and nothing private. (#70, #108)
- In the database, the request of an active signed-in person can read the first name, the photo's path and the ID mark of every account, but no surname and no phone number. Those two come only from functions that check who asks: the person themself, the other side of a paid booking (the phone number only), and staff in their search. Closing the first three to everyone without an application or a booking was rejected: an active worker's profile is open to every active client and worker anyway, and a photo opens only with a link that the API signs. (Owner, #214)
- An unknown ID, a suspended account and an account that is not a worker give the same `404`, so that nobody learns which accounts exist. (#70)
- A worker without completed jobs in their active categories shows as "New on Jeeker", not as zeros. (#70)
- Workers see their own profile through the public endpoint, so they see exactly what clients see. (#70)
- Availability is a list of weekdays, and a worker picks at least one. An offering without a list counts as every day. Hours can be added later without a migration. (#68, #125)
- Workers type their rate in rand, and the app turns the text into whole cents without floats. A missing rate never shows as R0, because that would misstate it. (#68, #79)
- The highest rate and the longest travel distance are constants in `packages/shared`. (#68)
- An offering holds up to 8 photos and clips. The apps save a photo as JPEG at quality 0.7 with at most 1,600 px, and the API takes up to 4 MiB. A clip is MP4 or QuickTime, up to 12 MiB and 30 seconds, and the API reads its length itself. It stores a QuickTime clip as it is, but with the type `video/mp4`: Chrome 150 on Android downloads `video/quicktime`, and plays the same file as `video/mp4`. (#69, #151, #452)
- Photos and other uploads are in one private Google Cloud Storage bucket in `africa-south1`. The API takes them in and gives out links that work for 10 minutes, so it controls who sees them. Links to IDs and certificates last 5. (#66, #211)
- Every photo and clip loses its hidden data before the API stores it: the place, the device, the time and everything else that is not needed to show it. Phones write the place into their files, so a clip filmed at home would tell everyone who opens it where the worker lives. The code lists what stays, because a list of what goes would miss the next phone's format. A file that cannot be read is refused. Encoding again on the server was rejected: it costs quality and needs a native program in the container. (#419)
- Profile photos are JPEG at quality 0.8, at most 1,024 px on the longest side, on web and mobile. (#211)
- Without storage, profiles load without photos, and uploads answer `503 storage_unavailable`. (#211)
- Only super admins change categories and requirements. They never delete one, they switch it off, and jobs, offerings and certificates that use it stay. An inactive category leaves Post a job and Add a category. (#119)
- Category names are unique, whatever the capitals. A requirement name may repeat in another category, and a requirement never moves to another category. (#119)
- The API and the apps never cache the category list, so that a change shows the next time someone opens it. Nobody gets a notice about it. (#119)

## ID checks and certificates

- Everything from level 2 up needs an approved ID ([permissions.md](permissions.md)). Whether that stays so for posting and applying is [open](#open). (#67)
- When only the ID check is missing, the answer is `403 id_not_verified`. Otherwise it is `permission_denied`. So the app can tell "verify your ID" from "not for your role". (#67)
- Every submission is kept. A person has at most one pending ID, and a worker at most one pending or approved certificate per requirement. So earlier decisions stay, and two uploads cannot compete. (#65, #71)
- People see the status, the date and a rejection reason of their own ID or certificate, never the image or a link. Moderators and super admins open the images of others through a link that lasts 5 minutes: long enough for one review, short enough if it leaks. (#65, #66, #71)
- An ID photo keeps up to 2,048 px on the longest side, so that the text stays readable. (#65)
- ID photos and certificates have their own private folders and random names, with the formats and the 4 MiB limit of profile photos. (#65, #71)
- A decision on an ID or certificate is saved in one transaction with its audit entry and its notice, so that nobody is approved without a record. Approving an ID also sets the ID-verified mark. (#66, #72)
- A moderator who repeats their own decision gets the same answer, because a retry can reach another API process. Any other second decision is `409 already_decided`. (#66, #72)
- IDs and certificates share one queue. All staff see how many wait, and only moderators and super admins see the documents. (#66, #72)
- Only an approved certificate meets a requirement. After a rejection the worker can upload again. An approval blocks new uploads until expiry and renewal are built. (#71, #72)
- Workers see what each of their categories requires, also a paused one, so that they can prepare. They open it from My categories. Every signed-in active account may read the requirements. (#71)
- Applying without a required certificate answers `409 requirement_missing` with the names, checked in the transaction that saves the application. The job page shows what is missing, and Send stays off until everything is approved. The database refuses it too, so a mistake in the API cannot let one through. (#72, #263)

## Jobs and search

- Posting a job needs a client with an approved ID. A new job is `in_review` if its category needs a review, otherwise `open`. (Owner, #73)
- Text limits and the highest price are constants in `packages/shared`. The highest price is only technical: it keeps the fee calculation a safe integer. (Owner, #73)
- Browsing shows the distance, and the page of a job also the suburb that the client typed. Neither shows the address. (#75, #76)
- A post or an edit is refused when its title, description or area repeats the private address: the number with its street, or the street of an address without a number. The form says so before the next step, and the API checks the saved job together with the change. It catches a copy typed by mistake, not an address that is reworded, nor the name of a building without a number. A post from before this rule is checked at its next edit. (Owner, #285)
- Other people's places are measured from a public point on a grid of 0.01 degrees, about 1 km, and shown as whole kilometres. When someone browses, the filter, the order and the page cursor use that value too. The score of applicants and of recommended jobs uses the distance from the public point before it is rounded. Measured from the exact point, repeated searches gave a job's place to 12 m and a worker's home to 1 m, however the result was rounded. A place in the middle of a cell can still lie near the public point, and a job just outside a worker's range can be recommended, or one just inside left out. (Owner, #286, #287, #404)
- Browsing shows open jobs of other clients that have not started. Jobs that start within 24 hours come first, then the nearest. The page of a job follows the same rules. (#75, #76)
- Without a filter there is no distance limit, so that early users see jobs everywhere. The choices are 5, 10, 25 and 50 km, and the API allows up to 100 km. (#75, #76)
- Pay filters by a minimum only: workers set the lowest amount that they consider. (#76)
- The device works out date choices such as Today, so that they follow the local day. (#76)
- Search finds the typed text anywhere in the title or description, whatever the capitals. It gets a search index when the number of jobs makes it slow. (#75)
- Browsing returns 20 jobs at a time by default and 100 at most. The apps ask for shorter answers, to save data. (#75, #151)
- A client can edit a job that is open or in review, and cancel an open one, unless it has a live booking. After an expired payment, or when a worker cancels a paid booking, the job is open to workers, so the client can change everything again, also the price and the start. The old booking keeps its own price, fee and start. The category cannot change. (Owner, #74, #352)
- In My jobs and the applicant list, a job of another client answers `404`, so that ownership and private details stay hidden. (#74, #82)
- Recommended jobs are open jobs in the worker's active categories that suit their days and range and that they have not applied to. Jobs of a client on either side of a block are left out, because the worker cannot apply for them. There are up to 20, best fit first, then the earliest start. A job that needs a certificate the worker does not have approved yet comes after all the others and names it, with a link to Certificates. Leaving it out was rejected: a worker would not learn which certificate brings more work. (Owner, #122, #356)
- Their distance counts from the base of the matching offering, because that is the area the worker serves in this category. The worker's own base is exact, the job's place is the public point. (#122)
- Recommended jobs are the worker's first screen, and My jobs is the client's. (#122, #361)
- Every signed-in person can read the category list. It has no row in the permission matrix, because nobody can be refused it. (#73)

## Applications and hiring

- A worker applies once per job, also after withdrawing. (#79, #80)
- Applying needs an active offering in the job's category (`409 offering_missing`), because the client needs a profile for that kind of work. (#79)
- The note is optional and has at most 500 characters, so that the profile stays at the centre. Before sending, the worker sees the first name, rate, jobs done and rating that the client will see. (#79)
- Applying to your own, an unknown or a hidden job answers `404`. So does withdrawing someone else's application. (#79, #80)
- A client can limit how many people may apply to a job, and can change or remove the limit later. All applications except withdrawn ones count, so a refusal frees no place. A full job leaves Browse and For you, and an old link says that applications are closed (`409 applications_closed`). The limit is at least the number of workers needed. The applications are counted when the number is needed: a stored switch made a cancellation and a withdrawal block each other. (Owner, #81)
- A worker can withdraw a pending application, but not while the client is paying for it (`409 booking_pending`): the payment would land on a withdrawn application. The worker writes to the client instead. (#80)
- When a job is cancelled, by its client or by staff, its pending applications close. The worker reads "Job no longer available" and the chat becomes read-only, because Withdrawn or Rejected would say that a person decided. An edit leaves applications pending. Workers get no notice of either. (Owner, #74, #351)
- Workers see their last 100 applications grouped by status, also for closed jobs, with only the public details of the job. (#80)
- Clients see applicants as a list or as swipe cards. The list is the default, and the device remembers the choice. (Owner, #83)
- An applicant card shows the first name, photo, ID-verified mark, rate, jobs done, rating and note, but no surname or phone. (#82, #211)
- Withdrawn applications are left out. Pending ones come first by score, then hired, then rejected, then closed ones, each from oldest to newest. (#82, #125, #351)
- The score is 35% closeness, 30% rating, 20% experience and 15% reliability ([formula](pseudocode.md#ai-matching)): plain arithmetic with the same result every time. A worker without a rating gets the average of the category, or 4, so that new people are not buried. (#125)
- If no newcomer is among the first five pending applicants, the best one moves to place five. A newcomer has no completed jobs in this category. (#125)
- Weekdays are read in South African time. (#125)
- A shortlist request says on or off, so that a retry does not switch it back. Only pending applications on the client's own job can be shortlisted. (#84)
- A rejected card waits 5 seconds, so that the client can undo it. It is sent at once when they leave the screen, switch the layout, reject another card or put the app in the background. If the app is force-closed before that, the rejection is lost. (#83)
- Rejecting an application again succeeds and changes nothing. A rejection also clears the shortlist mark. (#83)
- A job and an application each have one live booking. Cancelled and refunded ones do not count: if a payment expires, the client can hire the same applicant again. (#91, #95)
- During the payment the application stays pending. The verified payment marks it as hired and the job as filled. The other applications stay pending, because a person confirms each rejection. (#91, #93)
- Without a payment provider, hiring answers `503 bookings_unavailable` and saves nothing. Otherwise the booking could never be paid and would block the job. (#91)

## Bookings, payments and payouts

- The client pays when hiring. The money is held, and the worker is paid when the job is done. This protects both sides. (2026-11)
- Jeeker's fee is 15% of the job price. The client pays it on top, so the worker gets the full price. (Owner, 2026-11)
- `feeCents()` in `packages/shared` is the only place that calculates the fee, rounded half up to a cent. The database refuses a booking with another rate. (#73, #207)
- TradeSafe is the payment provider, because it is a true escrow: it holds the money itself. Jeeker joins each transaction as the agent and gets its fee that way. It replaced Paystack. (Owner, #224)
- All payment code is behind `PaymentProvider` in `packages/payments`. Today it has only a fake provider for tests. The TradeSafe adapter is not built yet. It will turn TradeSafe's rand amounts into whole cents. (#52, #224, #225)
- TradeSafe does not sign its callbacks. So the adapter must ask TradeSafe for the state before it funds a booking. (#224)
- The client has 30 minutes to pay. The database sets the deadline at hire, and every minute it cancels the unpaid bookings that are past it, so that the job can be hired again. (#95)
- The checkout is made after the booking is saved, with the key `checkout:<booking id>`. Opening it again uses the same key, so that a booking never gets a second hold. (#91, #95)
- The provider gets the booking's deadline and must end its checkout by then. (#95, #225)
- Only a verified, successful charge for exactly price plus fee, in the booking's currency, funds a booking. The booking must await payment, the job must be open and the application pending. A failed charge or a repeated message changes nothing. (#93, #181)
- A successful charge that does not fit raises an alarm and is kept in its own list, `unmatched_charges`. The ledger takes only one hold for a booking, and only while it awaits payment. (Owner, #218)
- Jeeker pays such a charge back in full by itself, with the next refund sweep and without a person's yes, because the money belongs to the client. If the booking is known, the client gets the refund email, and cannot delete the account while the money waits. A payment that comes in after the deletion is paid back too, without an email. (Owner, #218)
- One charge funds a booking or is paid back, never both and never twice. If a known charge ID comes with another booking, amount or currency, Jeeker raises an alarm and moves no money, because the ID can belong to a paid booking. (#218)
- The webhook does not check the payment deadline. While the booking awaits payment, the money counts. Otherwise a client who pays in the last seconds would lose the hire. (#218)
- Triggers in the database check the state of the booking and the amount again, for every role. (#181)
- Funding saves the hold, the booking, the hire and the filled job in one transaction. (#93)
- After paying, the client returns to the web app (`WEB_ORIGIN`) or through `jeeker://` to the mobile app. A request says only `app` or `web`, and the API builds the address. Links on our own domain wait until that domain exists. (#92, #220)
- The payment screen asks for the result every 3 seconds and stops after 5 minutes. Then the client can start it again. (#92)
- The fake checkout page is only for local tests and listens on the own machine only. (#92)
- After payment, the worker sees the exact address, and both see each other's phone number. Once the job is completed, the worker no longer sees the address, but both still see the phone numbers. After a cancellation or refund the booking shows neither. (#49, #113, #158)
- Workers see the job price. Clients see the total in the list, and the price, the fee and the total on the booking. (#97)
- Cancelled and refunded bookings are under Completed with their real status. One that expired unpaid shows only to the client. A booking stays visible with its start time even if its job is hidden. (#97)
- The worker can add up to 5 photos as proof. Only the two people on the booking can open them, and staff in a dispute, through links that work for 10 minutes. (#98, #106)
- When the worker marks the job done, the client finds it under To confirm and gets an email. If the client neither confirms nor disputes it for 48 hours, the database releases the money. It sets that time and checks every minute. (#98, #99, #310)
- A release settles the ledger and queues the payout in one step in the database. Only then does the API call the provider, always with the same key. It tries 8 times, 1 minute to 1 hour apart. (#99)
- A refund or payout that still has not gone out after that is failed, and at once if its amount is invalid. Finance staff and super admins see it in the console and can send it again, as often as needed. That starts 8 new tries with the next sweep, with the same amount, the same person and the same key, so that the provider cannot send the money twice. Nobody sees or sends a payment of their own booking, and the audit log says who asked. (Owner, #232, #250)
- Real refunds, of late payments too, need `REFUNDS_LIVE=true`, and real payouts `PAYOUTS_LIVE=true`. The owner sets them when the adapter is proven. Real payouts stay off even then, until they go to the worker's own account (#225). In test mode both go out at once, late payments with the next sweep. (#99, #104, #218)
- The provider's message that a payout arrived comes with the TradeSafe adapter. (#99, #225)
- Bank details go straight to the payment provider. Jeeker keeps only its token, and the API can write it but not read it back, so no endpoint can leak it. (#100)
- Only an active worker can save or replace their payout account, or see whether one is saved. (#100)
- A provider error is logged only by its type, and retries are matched by a keyed hash, because a message or a plain hash could reveal bank details. Nothing is saved, and the same key can be tried again. (#100)
- When a real adapter can reject an account, that needs its own `422` error. Today every provider error is a `502`. (#100)
- A saved payout account has no effect yet: payouts go to a fixed test destination, and the account does not count towards level 3. (#100, #225)
- The API writes to the ledger as `jeeker_system`, over its own connection (`SYSTEM_DATABASE_URL`). Apart from that, only the database functions for the automatic release and for disputes write to it. (#94, #106, #181)
- Ledger amounts are positive whole cents, and the type (hold, release, fee, refund) gives the direction. (#94)
- The API gives every ledger row a retry key, so that a repeated write cannot count twice. The database requires one for every release, fee and refund, and for the hold that funds a booking. A booking has at most one hold, one release and one fee, and any number of refunds. (#94, #207)
- A paid booking can be completed or refunded only when the ledger accounts for the whole hold. (#207)
- Earnings come from the ledger, and the payout says whether the money is gone. Workers see what was sent, what is on its way and what is held, always their own share without the client's fee. Nothing is called Sent while its payout is waiting, failed or not known. A failed payout says "Payout could not be sent", and its amount stays under On its way. A booking without a ledger entry is not listed. (#101, #266)
- Everything is in rand for now. Earnings skip a booking in another currency and log its ID, so that one odd row does not hide the rest. (#101)
- The client's payments come from the ledger too: a hold is a charge, a refund is a refund. A charge receipt shows the fee. A refund receipt does not, because the ledger does not say how the fee was treated. (#96)
- A receipt number is `JK-` and the first eight characters of the ledger ID in capitals. It needs no counter and shows no provider ID. (#96)
- The web can print a receipt, mobile cannot. Tax invoices and PDF files are out of scope. (#96)
- At 02:17 UTC a job compares the ledger with the provider for the day before, by booking, type and currency. A refund or payout counts on the day it was sent, or on the day of its ledger entry while it is not sent. A payment that funded no booking is compared too, with its refund. The job runs once `RECONCILIATION_API_URL` is set. A period has one result. A failed run is recorded as failed, but does not replace a complete result. (#121, #218, #431)
- Finance and super admins see the differences in the console. Nothing is corrected by itself. An entry around midnight can show up twice, because the two sides use different clocks. So can a transfer whose answer got lost and that was tried again on a later day. (#121, #250, #431)
- The payment webhook reads at most 1 MiB and needs no `Idempotency-Key`: a charge that is already saved changes nothing. Its alarms may name event and booking IDs, if they are valid UUIDs, so that operators can find them. (#54, #158, #218)

## Cancellation, refunds and disputes

- The hours and percentages of the [cancellation policy](cancellation-policy.md) are in `CANCELLATION` in `packages/shared`, so that the rules and the text on the screens cannot differ. (#103)
- If the worker cancels, the client gets everything back. So does a client who cancels within 10 minutes after paying. After that the notice decides: exactly 24 hours counts as the partial refund, and exactly 2 hours as the late one. (#103)
- The worker's share of the price and Jeeker's share of the fee are each rounded half up to a cent. The client gets the rest, so that every cent is accounted for. (#103)
- Only a paid booking can be cancelled, and only before its original start. From then on the answer is `409 not_cancellable`, and problems become disputes. Notice counts from the original start too, so that moving a job does not reset it. (#103)
- To cancel, the app sends the refund that the person saw. If it has changed, the API answers `409 quote_changed` with the new amounts and changes nothing. So people confirm only amounts that they have seen. A retry with the same key gets the same answer, and a new request after a cancellation gets `409 not_cancellable`. (#103, #104)
- The ledger rows, the new status, the refund and, if the worker gets a share, the payout are saved in one transaction. The refund then goes out like a payout, with the same key for every try. (#104)
- If the worker cancels, the job opens again and the application is withdrawn. It counts against the worker only with less than 24 hours' notice. If the client cancels, the job ends. (#104)
- When one person cancels, the other gets a notice. (#104)
- `jeeker_system` can only insert payouts and refunds of a booking that the ledger already shows, in the currency of the booking, and only reopen or cancel a job without a live booking. (#104, #426)
- A booking of other people answers `404`, so that nobody learns that it exists. (#103, #105)
- Either person can open one dispute per booking while it is paid or marked done, also after the 48 hours if the release has not run yet. They must be active and ID-verified. (#105)
- A dispute needs a reason of 10 to 1,000 characters and can have 5 photos. The photos are private, and the API checks that this person uploaded them for this booking. (#105)
- A dispute freezes the payout in the same transaction. A booking can become disputed only through a dispute, so that every freeze has a reason on record. (#105)
- Finance and super admins decide a dispute, never one of their own, and a refund records who decided. The screens promise a decision within 5 working days. They see the chat of the booking, the photos and the ledger. Phone numbers in the text are hidden. (#105, #106)
- Release pays the worker the full price, and Jeeker keeps the fee. A refund returns the price and the fee. A split pays the worker the entered amount, keeps the whole fee and refunds the rest of the price. (#106)
- After a release the booking is completed. After a refund or a split it is refunded, even if the worker got a part. (#106)

## Reviews

- Both people have 14 days after completion to review. Both reviews appear when the second one is in, so that nobody can read the other's first. A database job that runs every hour publishes a lone review after the 14 days. (#107, #108)
- Only the two people on the booking can review it, once each. They must be active and ID-verified, and the database checks that too. For anyone else the booking answers `404`. (#107)
- A review has one to five stars and an optional comment of up to 500 characters, so that it is quick to give on a phone. (#107)
- A worker has an average for each category, and a client has one over all reviews by workers. So different services and roles do not mix. (#107)
- A profile shows the latest three reviews per category with stars, comment and the author's first name, without any IDs. (#108)

## Chat, notices and email

- Each application has its own chat from the start, so that a conversation stays with one job. The client and the applicant can write while it is pending or hired. After that they can only read. (#80, #112)
- A message is plain text of up to 2,000 characters. (#112)
- The apps ask for new messages every 3 seconds in an open chat, and every 15 seconds in the list. A live chat provider can replace that later without a new API. (#112)
- These events give a notice in the app and a push: a new application, a hire, a confirmed payment, a chat message, a cancellation, and staff decisions about an ID, a certificate or a job. (#66, #72, #104, #115, #117, #351)
- A notice is saved in the same transaction as its event, so that nobody hears of something that did not happen. If the notice or the push fails, the event still goes through, because money and hiring come first. (#115)
- A push shows the same text as the list. It names the job, but never adds chat text, a phone number or an address, because lock screens are public. A title that repeats the private address is refused when the job is posted or edited (#285), but an older title or a reworded address can still show there. (#115)
- A chat gives one unread notice, however many messages follow, until the person reads it. (#115)
- The database lets people create a notice only for the other person in their own event, so that nobody can fill a stranger's list. A staff decision gives one notice, and only from the person who decided. (#72, #115, #117)
- The apps ask for the number of unread notices every 30 seconds while they are visible. The same request notices a suspension or an ended session, and the person then sees that instead of the page. A tapped push opens only screens inside the app. (#115, #361)
- People can switch off each kind of notice except payments and cancellations, which they need to hear about. A missing choice means on. (#159)
- Push goes through Expo Push Service, which is free and needs only HTTPS. Push is mobile only, and the web has the list and the bell. (#114, #115)
- The app asks for push permission once, after sign-in. Signing out removes the device, so that a former phone gets no notices. Without a connection the person stays signed in and can try again. If the session has already ended, the next sign-in puts it right. A phone whose session has ended in any other way gets no notices either. (#114, #468)
- A device that Expo calls not registered is removed when we send to it. Delivery receipts are not read yet. (#114)
- 15 events send an email: hired, booking cancelled, job marked done, job completed, payment received, payout released, refund issued, dispute opened, dispute decided, report decided, account suspended, restored or deleted, and Google added or removed. (Owner, #310, #165)
- An email follows the person's notice switch if the event has one. All others are always sent. Only a verified address gets them. (#310)
- Only the client gets the payment receipt, for price plus fee, because they paid it. (#310)
- Suspension and restoration are emailed, because the person may be signed out. (#310)
- The person who reported gets a general outcome, without details of the decision. (#310)
- Deleting an account is confirmed by email. The old address is kept only until that email is sent or has finally failed. (#310)
- After an email is sent or has finally failed, its address and content are cleared. Kind, recipient ID and times stay, for status and against duplicates. (#310)
- Resend sends codes and security notices from `auth.jeeker.co.za`. Brevo sends payment emails from `payments@notify.jeeker.co.za` and all others from `updates@notify.jeeker.co.za`. Separate subdomains keep codes apart from bulk email. Zoho Mail only hosts our inboxes. (Owner, #317)
- Brevo is used over SMTP, because the owner's setup has SMTP access. SMTP needs TLS except on the own machine. Replies go to `support@jeeker.co.za`. (Owner, #309, #320)

## Safety and staff console

- A suspended account is refused everywhere with `403 account_suspended`, in one place in the API. Only `GET /v1/me` works, so that the app can say why, and removing a push device, so that signing out works. (#114, #118)
- Moderators and super admins suspend and restore accounts, never their own. Only a super admin can do it to staff. (#118)
- Workers cannot see or apply to the open jobs of a suspended client. The jobs are not cancelled, so that a restore brings back those that have not started. Applications stay pending meanwhile, and existing bookings go on. (Owner, #351)
- The screen asks for a reason. The API does not require one, so that a script or a restore can leave it out. (#118)
- Staff find a person by the exact phone number or the first two or more letters of a name. They get at most 20 results with a masked phone number and the first letter of the surname, so that nobody can collect numbers. (#118)
- Staff see a person's history only as counts. (#118)
- Any active account can report a person or a job, also without an ID check. There are six reasons. Details are optional up to 500 characters, but needed for "Other". (#109)
- If someone reports the same target again, they get their open report back. Nobody can report themselves or their own job. (#109)
- A job can still be reported after it closed. A refusal says only that the job is your own or does not exist. (#109)
- Profiles, job pages and chats lead to the report screen. (#109)
- People see only their own reports. All staff can read reports, and nobody can edit or delete one. (#109)
- Moderators and super admins act on a report or dismiss it, once, with an optional note. That suspends nobody and removes nothing. They suspend an account, or remove a job, on its own page, which the report opens. (#111, #351, #354)
- The queue shows the 100 oldest open reports with the first name or job title, the reason and the date. The report itself adds its text, the reporter's first name and the number of open reports about the same target. (#111)
- Staff never decide a case of their own: their ID or certificate, their job, their dispute, or a report that they made or that is about them. (#66, #106, #111, #117)
- A block works in both directions. It stops new applications, messages, hires and additions to the shortlist (`409 blocked`). Old chats and bookings stay readable. (#110)
- Every active account can block someone, also before the ID check. Only the person who set a block can see it. (#110)
- If saving a block fails, the switch goes back to the saved state. (#110)
- For a job that they may decide on, moderators see the title, description, category, start, pay, area, status and the client's first name, never the address. (#117, #351)
- Releasing a held job opens it. Removing it cancels it and needs a reason, which is only in the audit log. A held job whose start has passed can only be removed (`409 job_expired`). (#117)
- An open job can be removed in the same way, and its client gets the same notice. A job with a live booking cannot (`409 job_not_open`), because someone is paying for it or was hired: that is a cancellation or a dispute. (#351)
- Releasing a job does not tell workers, because job alerts do not exist yet. (#117)
- Every staff action saves its audit entry in the same transaction, so that no action is without a record. Most run in one database function per action. (#66, #106, #111, #117, #118, #119, #120)
- Nobody can change or delete an audit entry. It holds IDs, the action and details such as the reason, the new staff level or the amounts, never a file path or a link. Only super admins read the log. (#66, #120)
- The database checks how the name of an audited action is written, not a list of names. So a new action needs no migration for it, unless the API writes the entry itself instead of a database function: then the insert policy must name the action. (#120)
- The log also shows the money movements, 50 entries per page, newest first. (#120)
- Staff accounts are separate from app accounts (`409 not_staff_account`). Only super admins give a staff level, never to themselves. (#120)
- Staff sign in with the same codes. Other accounts and suspended ones are refused before the token is saved. The token is in `sessionStorage`, so the session ends with the tab. (#116)
- The overview shows all staff how many cases wait. (#66, #72, #116)
- Support requests are saved in our database and shown in the console. No email and no other service is involved until a support channel is chosen. (#161)

## AI suggestions

- AI only suggests. A person confirms every application, hire and rejection, for trust and for legal safety. (2026-11)
- Everything works without the AI: a rule or a template stands behind each text, and the AI never changes an order. (#123, #124, #126)
- The AI gets no names, contact details, addresses, photos, ID data or client details. Job titles go to it as the client typed them. What it gets is in the API contract for [notes](api.md#drafting-an-application-note), [applicants](api.md#listing-applicants) and [recommended jobs](api.md#recommended-jobs-fr-24). (#123, #124, #126)
- An AI answer counts only if it comes within 2 seconds and fits: one line of at most 120 characters for a reason, at most 500 for a note. AI text is untrusted. (#123, #124, #126)
- The AI writes reasons for the first 5 recommended jobs and the first 10 pending applicants. All others get a rule's reason. (#123, #126)
- Without the AI, an applicant's reason is "new" for someone without completed jobs, otherwise the strongest part of the score. "Well rated" needs at least 4 stars. (#126)
- A drafted note is only a start: the worker edits and sends it. (#124)
- A person gets 10 drafts an hour, counted for all API processes, and 60 AI calls for reasons an hour in each API process. After that a draft answers `429`, and the lists show the rule's reasons. (#277, #382)
- A test with fixed data checks the ranking: name, photo, gender and age change nothing, a newcomer reaches the first five, and the order is the same with the AI on, off or failing. (#126)
- Gemini was tried on one computer, in December 2026, and is not used. A reply took 1 to 2.4 seconds, so about half came too late for the 2-second limit. With 4 seconds, 8 of 12 came in time. Whatever provider we choose, give it numbered items instead of long IDs: that cut a reply from 4.9 seconds to about 1. A new trial needs another model, because Google retired `gemini-2.5-flash` on 2026-12-01. On its free plan Google may use what we send and people may read it, so real users' data must never go there. (Owner, #304)

## Design and app behaviour

- There is one set of tokens, in `packages/design-tokens`. Colour, type and shape follow [the design guide](design.md): ultramarine, Bricolage Grotesque with the system font, pill buttons and true black. (Owner, 2026-11-15)
- Web, phone and the staff console carry the files of Bricolage Grotesque themselves, so no request goes to an outside font service. On the web, text shows at once in a system font and stays readable if the files never arrive. (#366)
- There are no badges, gradients or template looks. A status is a line of text, with colour and an icon only when it needs attention. (Owner, 2026-11-15)
- Jeeker draws every form control itself, on top of a real input, so that it looks the same on every phone and browser. No browser or system pickers. Only choosing a file or a photo opens the window of the device. (Owner, 2026-11-15, #357)
- The web has three columns from 1024 px, an icon rail from 640 px and bottom tabs below that. The right-hand column holds the pay and the main button of Job detail and Apply, and the amounts and the button of Confirm hire. On other screens it is still empty. (Owner, 2026-11-15, #361, #362)
- A job row has the title and the pay, then one line with the start, the distance and the suburb. The last line is the category in Browse and the reason in For you. "Urgent" comes first in the middle line. The boards leave it out, but Browse lists urgent jobs first, and without the word nobody sees why. (Owner, 2026-12-27, #362)
- An amount shows cents only when it has any: R1,150 and R172.50. (#362)
- [The menu](screens.md#menu-361) has the items of the Design v2 boards. My applications is not among them, because the boards put it on Profile. (Owner, 2026-12-25, #361)
- Someone who is both client and worker sees the menu of one side at a time, because the two together need more than five tabs. No board shows such a person. (Owner, 2026-12-25, #361)
- On a phone, only the main screens and Earnings have tabs. Job detail, Apply and Confirm hire need the bottom of the screen for their main button. When a send fails, the page scrolls to the message, because the button is always in view and the message may not be. (Owner, 2026-12-25, #361, #362)
- For you links to Verify your ID while a worker can still verify. Otherwise a new worker hears of the check only when an application is refused. (Owner, 2026-12-25, #361)
- The web loads the menu's pages ahead and keeps them for 24 hours, as long as saved reads last, so that the menu works offline. This uses two experimental Next.js settings, `staleTimes` and `useOffline`. The page for an unknown address uses a third, `globalNotFound`. Check all three when Next.js is updated. (#149, #361, #357)
- A disabled control has a quiet fill and readable text, not 40% opacity. (2026-11-15)
- All three apps follow the light or dark setting of the device. `pnpm test` finds colours that bypass the tokens. (#51, #154)
- The logo shows two profile cards under a magnifying glass, with the name in lower case. (Owner, 2026-11)
- While the app starts, the dot of the j winks and the magnifier passes over it. It stops when the first screen is ready. (Owner, #168)
- A web error page plays `logo-error.svg` once and then holds the last picture. With reduced motion it stays still. The owner preferred it to a magnifier that searches and finds nothing. An unknown address shows Page not found at once, also to someone who is not signed in. (Owner, 2026-11-18, #357)
- Shared controls are in the `src/components/` of each app, and the calendar and time helpers in `packages/shared`. Money and numbers use `NumberField`, counts use `Stepper`. (2026-12-08)
- Offline, an application, a chat message or "mark done" is saved on the device, and the open app sends it with its first key when the connection is back. There is no background service. (#148)
- All other writes are off while offline. Most lists and pages that were loaded stay readable for 24 hours per sign-in. ID checks, payout accounts, receipts, categories and staff data are never stored. (#149)
- Browsers notice a lost connection by their own events and by failed requests. Mobile uses failed requests only, which saves a package. (#153)
- A mobile screen that depends on another step, such as the ID check, loads again when the person comes back to it. (#153)
- A retry button passes no arguments, because a tap event could otherwise end up as an option. (#153)

## API and database

- The API uses PostgreSQL through the `pg` driver with plain SQL, without an ORM or a query builder. (#192)
- What a person asks for runs in a transaction that names them. Row-level security limits the rows, and the API decides which fields leave it. Sign-in, sessions, account deletion and sending to devices run as `jeeker_system`. No setting gives a request the rights of the system. The name counts only with a proof that the API makes for that one transaction, because any SQL in a request can change a setting. A session token in the setting was refused: it stays valid after the request. (#49, #192, #206, #403)
- The database is plain PostgreSQL with PostGIS and can move to another host. Supabase is only the host. (Owner, #46)
- `jeeker_app` serves people's requests, `jeeker_system` handles money, sign-in and account deletion, and `jeeker_readonly` reads only catalogue data until a reporting view is agreed. (#49, #181, #206)
- `jeeker_system` cannot change price, fee, currency, the two people or the time when a job was marked done. (#181)
- A trigger that also runs for `jeeker_system` must check the role before it calls `current_api_actor()`, which that role cannot call. (#104)
- Deadlines on bookings and reviews run in the database with pg_cron, next to the data. The database host must allow that extension. (Owner, #95, #99, #108)
- GitHub Actions starts the nightly payment check, and every 5 minutes the sending of waiting emails, by calling the API with its own secret and a retry key. So the machine is separate from staff sessions. The API also sends emails by itself. (#121, #310)
- An API process remembers answers to repeated requests for up to 24 hours. Answers of the code endpoints go after 10 minutes, the life of a code, because they can hold a sign-in token. Each of its stores holds 10,000 and drops the oldest first. For a longer or shared memory, see [Open](#open). (#314, #288)
- Two requests with the same key at the same moment do the work once in an API process: the second waits for the first. (#73)
- When a database connection breaks off, only the request that uses it fails, with a `500`. The API does not try the work again by itself: if the answer to a commit is lost, it cannot know whether the work was saved. (#418)
- `can()` gets the owner and the parties of a record. A permission for "own" records without a record is refused. (#63)
- Reading your own records needs no new permission: notices use `account.manage`, and earnings and payments use `bookings.view`. So the permission matrix stays short. (#96, #101, #115)
- An error's `message` is English for developers. The apps show their own text for its `code`, from the language files. (#63)
- A request that fails unexpectedly (`500`) writes one line to the log: the method, the route with `{id}` for each ID, and the name and code of the error, such as `DbError 57P01`. Never its message, because a database error can repeat a phone number or a name. A refused request (`4xx`) writes nothing. (#458)
- Every `429` is `rate_limited` with `Retry-After`, so that callers can treat all limits the same. (#158)
- An account can send 120 requests a minute that change something (`ACCOUNT_WRITES_PER_MINUTE`), counted in the database for all API processes. Reading is not counted. The payment provider's messages and the scheduled tasks have no limit, because a refused payment message could leave a paid booking unfunded. The firewall limits requests per connection from the first deployment on (#406). (Owner, #382)
- API code is grouped by feature in `apps/api/src/<feature>/`, with service, repository, fake and routes. Shared parts stay in `src/`. There are no base classes and no dependency injection framework. (Owner, #192)
- The API uses Node's own HTTP server without a framework. Admin is React on Vite, ESLint checks the import rules, and Vitest runs the tests. An API framework or Turborepo comes only when it is needed. (#42)
- The repository is one pnpm workspace, so that types and the permission matrix are shared. (2026-11)
- Account IDs are random and say nothing about the phone number, because other people see them. (#113)
- Local test data is made up, and running the seed again updates it. The test numbers are `+27000000001` (client) and `+27000000002` (worker), and there is a test super admin. Database types are generated and committed. (#50, #116)
- PostgreSQL cannot remove a single enum value. An old one stays, and nothing writes it, such as `closed` in `report_status`. (#111)
- When `audit_log` or `notifications` is live, a changed check needs a migration without a transaction, with `NOT VALID` first and `VALIDATE` after it. In one transaction it would lock the table. (#72, #117)

## Hosting and checks

- Vercel hosts the web app and the API, and Supabase the database, without its sign-in, storage, realtime or client features. The owner chose this for the test environment, as the fastest way to a running one. It is [not deployed yet](environments.md#not-verified). (Owner, #46)
- The API runs as a Vercel function, and the Dockerfile stays so that it can move. The function never reads `request.body`, because the payment webhook needs the original bytes. (#46)
- The container runs one bundled file on Node 22 as the user `node`. `GET /health` needs no sign-in and checks no other service. (#43)
- Every pull request needs two checks: `PR checks` (lint, types, tests) and `Database checks` (migrations, schema, access rules). Both use fixed versions of their tools. (#44, #45)
- EAS signs the Android app and keeps the key. A build goes to Google Play's internal test track first. (#136)

## How we work

- Write each thing down once: what changed and why in the pull request and its commit, what users notice in `RELEASES.md`, and what was decided here, in the line of that rule. (Owner, #348, #350)
- The files in `docs/` are the source of truth. The Claude Doc is an older copy. (Owner, #332)
- A document that another one replaces moves to `docs/archive/`, with a line on top that names its replacement. (#330)
- Claude plans and reviews, Codex builds, and a pull request needs a Codex review before it is merged. A notice about the usage limit is not a review. The rules for all agents are in `AGENTS.md`. (Owner, #338)
- Every change goes from an issue branch to `develop`, then to `staging` and `main`. Nobody pushes to those directly, and there is no shortcut for urgent fixes. (2026-11)
- Issue branches are squash-merged, so that one revert takes a task back. Promotions get a merge commit: after a squash, Git no longer sees what was promoted, and the next promotion conflicts. (Owner, #346)
- Every push to `main` makes a version tag, with release notes for users and for developers. (2026-11)
- Every pull request shows a walk through the change, with screenshots, requests or database output. One that changes only documents says that none was needed. Tests had passed for screens that nobody had opened. (Owner, #195)
- No tool formats code by itself. Most files were never formatted, so a small edit rewrote whole files. Formatting everything waits until no big branch is open. (#344)
- A guard checks the shell commands of agents. It allows only local databases and blocks when it cannot run. It stops mistakes, not a determined agent, so the Git hooks stay. (#328)
- The guard may read one setting from an env file, the database address that `dbmate` would use, and never shows it. Agents do not read `.env` themselves. (Owner, #336)
- We work in two-week sprints, 0 to 12, with the smallest working version of the whole app first. (2026-11)

# Screen coverage and review status

**11 November 2026 · design specification updated; screen consolidation in progress**

[DESIGN.md](../../DESIGN.md) is the current design direction: white/blue light mode and black/blue dark mode. Existing Stitch exports predate that decision. Export availability below is not approval, theme alignment or implementation evidence. New local consolidation scripts are draft work; their output has not completed visual review.

38 of 48 first-release logical screens currently have an exported HTML layout. Dark-mode screen validation is pending.

| Screen | Purpose | Scope | Exported layout | Current design status |
| --- | --- | --- | --- | --- |
| SH-01 | Welcome to Jeeker | first-release | mobile | Needs revised-theme consolidation |
| SH-02 | Sign in / create account | first-release | mobile | Needs revised-theme consolidation |
| SH-03 | Verify access / recover account | first-release | mobile | Needs revised-theme consolidation |
| SH-04 | Account setup and role choice | first-release | mobile | Needs revised-theme consolidation |
| SH-05 | Worker profile | first-release | mobile | Needs revised-theme consolidation |
| SH-06 | Notifications | first-release | mobile | Needs revised-theme consolidation |
| SH-07 | Account and access settings | first-release | mobile | Needs revised-theme consolidation |
| SH-08 | Help and my queries | first-release | mobile | Needs revised-theme consolidation |
| SH-09 | Support conversation | first-release | Pending | Design pending |
| SH-10 | Report a problem | first-release | Pending | Design pending |
| SH-11 | Booking conversation | first-release | Pending | Design pending |
| SH-12 | Terms, privacy and service policies | first-release | Pending | Design pending |
| SH-13 | Delete account | first-release | Pending | Design pending |
| SH-14 | Blocked accounts | first-release | Pending | Design pending |
| WK-01 | Set up / edit worker profile | first-release | mobile | Needs revised-theme consolidation |
| WK-02 | Manage portfolio | first-release | mobile | Needs revised-theme consolidation |
| WK-03 | Qualifications and credentials | first-release | mobile | Needs revised-theme consolidation |
| WK-04 | Availability and travel areas | first-release | mobile | Needs revised-theme consolidation |
| WK-05 | Find work | first-release | mobile | Needs revised-theme consolidation |
| WK-06 | Job details | first-release | mobile | Needs revised-theme consolidation |
| WK-07 | Review and send application | first-release | mobile | Needs revised-theme consolidation |
| WK-08 | My applications | first-release | mobile | Needs revised-theme consolidation |
| WK-09 | My work | first-release | mobile | Needs revised-theme consolidation |
| WK-10 | Booking details and payment progress | first-release | mobile | Needs revised-theme consolidation |
| WK-11 | Payout setup and status | first-release | mobile | Needs revised-theme consolidation |
| WK-12 | Invitations | first-release | mobile | Needs revised-theme consolidation |
| CL-01 | My hiring | first-release | mobile | Needs revised-theme consolidation |
| CL-02 | Create a job | first-release | mobile | Needs revised-theme consolidation |
| CL-03 | Review and publish job | first-release | mobile | Needs revised-theme consolidation |
| CL-04 | Manage posting | first-release | mobile | Needs revised-theme consolidation |
| CL-05 | Manage job date | first-release | Pending | Design pending |
| CL-06 | Review applicants | first-release | mobile | Needs revised-theme consolidation |
| CL-07 | Worker booking details | first-release | mobile | Needs revised-theme consolidation |
| CL-08 | Review payment | first-release | Pending | Design pending |
| CL-09 | Receipt and refund progress | first-release | Pending | Design pending |
| CL-10 | Find a replacement | first-release | Pending | Design pending |
| AD-01 | Support queue | first-release | desktop | Needs revised-theme consolidation |
| AD-02 | Support case | first-release | desktop | Needs revised-theme consolidation |
| AD-03 | Member directory | first-release | desktop | Needs revised-theme consolidation |
| AD-04 | Member record | first-release | desktop | Needs revised-theme consolidation |
| AD-05 | Jobs and dates explorer | first-release | desktop | Needs revised-theme consolidation |
| AD-06 | Applications explorer | first-release | desktop | Needs revised-theme consolidation |
| AD-07 | Bookings and payments explorer | first-release | desktop | Needs revised-theme consolidation |
| AD-08 | Booking case and remedy review | first-release | desktop | Needs revised-theme consolidation |
| AD-09 | Payment delays | first-release | desktop | Needs revised-theme consolidation |
| AD-10 | Refunds | first-release | desktop | Needs revised-theme consolidation |
| AD-11 | Content moderation | first-release | desktop | Needs revised-theme consolidation |
| AD-12 | Credential review | first-release | desktop | Needs revised-theme consolidation |
| HP-01 | Secure checkout | provider | desktop | Needs revised-theme consolidation |
| HP-02 | Worker payout onboarding | provider | desktop | Needs revised-theme consolidation |
| LT-01 | Rehire previous workers | later | desktop | Needs revised-theme consolidation |

## Checks completed

- The earlier review gallery's screen search, role filter, keyboard-opened preview, note retention and JSON export were exercised in the browser. This does not validate Jeeker product interactions.
- A reviewer checked 36 exported layouts for material product-copy issues. Earlier fixes to fixed pay, private travel input, application-footer overlap, completed-work privacy, profile access and access-versus-identity verification were confirmed at that cutoff.
- The same review found further hiring, provider, privacy and timing claims needing consolidation. Do not use the raw generated copy as a product or implementation contract.
- DESIGN.md YAML, its eight canonical sections and token references were checked. The [contrast calculation record](token-contrast.json) checks 45 proposed opaque colour pairs. Rendered accessibility and native-device testing remain pending.

## Design v2, 15 November 2026

This pass supersedes the sections above for visual direction. Tokens were consolidated (see `docs/design.md`) and the pages were redrawn without badges, gradients or native controls. All people, jobs and photos are fictional fixtures; the one photo is AI-generated.

**Design system canvas (Claude Design):** https://claude.ai/artifact/TMrE7Ve5vDfZipvKDX8p33 (private to the owner until shared)

| Page | Board | What it holds |
| --- | --- | --- |
| Design system | Foundations | Colour roles in both themes, type, space, shape |
| Design system | Buttons | Variants, sizes, six states, icons, bottom bar |
| Design system | Text fields | Text, phone, PIN, search, money, select, long text |
| Design system | Selection controls | Checkbox, radio, switch, segmented, chips, tabs, stepper, slider, stars |
| Design system | Date and time picker | Working calendar: web popover and phone sheet |
| Design system | Rows, navigation, money, feedback | Job and applicant rows, status text, price block, toast, banners, skeleton, tab bar, sidebar |
| Screens | Mobile (14) | S-01 Welcome, S-03 One-time PIN, W-01 For you, W-04 Job detail, W-05 Apply, S-10 Public profile, C-01 My jobs, C-02 Post a job (date sheet), C-04 Applicants (swipe), C-06 Confirm hire, S-11 Booking detail, S-09 Chat thread, W-13 Earnings, S-16 Settings |
| Screens | Web (14) | The same 14. C-04 is the compact list with a preview; S-09 is shown with the S-08 chat list beside it |
| More mobile screens | Sign-up and shared (11) | S-02 Phone number, S-04 Role choice, S-05 Basic details, S-06 ID verification, S-07 Notifications, S-08 Chats, S-12 Cancel booking, S-13 Raise a dispute, S-14 Leave a review, S-15 Report or block, S-17 Help |
| More mobile screens | Worker (10) | W-02 Browse jobs, W-03 Filters, W-06 My applications, W-07 My bookings, W-08 Mark job done, W-09 My profile, W-10 Add a category, W-11 Edit offering, W-12 Certificates, W-14 Payout account |
| More mobile screens | Client (6) | C-03 Job detail, C-05 Shortlist, C-07 Payment (waiting state), C-08 My bookings, C-09 Confirm job done, C-10 Payments and receipts |
| More web screens | All 27 above | The same screens in the web layout: sidebar, centre column, and a right-hand column holding the actions and a summary. S-02, S-04 to S-06 and C-07 use the centred single column, like S-03 |
| Admin console | Sign in and overview (2) | A-01 Sign in, A-02 Overview (queue counts, the daily payment check alert, disputes by due date) |
| Admin console | Queues (4) | A-03 Verifications (ID documents and certificates), A-04 Jobs in review, A-05 Disputes (claims, evidence, chat, money trail, and a release, refund or split decision that works out the amounts), A-06 Reports |
| Admin console | Manage (3) | A-07 Users, A-08 Categories, A-09 Audit log |
| Later release | Mobile (2) and web (2) | W-15 Job alerts (an on/off switch, the worker's categories, area and distance, and a one-line summary), C-11 Rehire (a direct offer to Lerato, copied from her last job, with the price worked out) |

Every screen board has a light/dark tweak.

**Stitch project:** https://stitch.withgoogle.com/projects/2550011816836064594

| Screen | Stitch screen ID | Checked |
| --- | --- | --- |
| S-01 Welcome, mobile | `68c02a1a94474ec5a9785e0f7cae0940` | Reviewed. Two faults: an empty gap between the wordmark and the photo, and the logo mark is a plain blue square |
| C-06 Confirm hire, mobile | `b5adeba2c3a94e5ba43c9d8615e665ac` | Reviewed. Two faults: the title repeats in the top bar, and amounts are in a monospace font |
| W-01 For you, mobile | `3edb47b6ab854627bdaa92b176e6a80e` | Reviewed. Two faults: the spark icon renders as broken text ("RK"), and the selected tab is an outlined heart, not a filled home icon |

Ten more generation requests (S-03, W-04, S-10, C-02, S-11 mobile and W-01 web, some twice) timed out in the Stitch connector. They may exist in the project but could not be listed or fetched, so they are unchecked.

**Not designed yet in v2:** as of 17 Nov 2026 every screen in `docs/screens.md` has a board, on mobile and web, including the admin console and the two later-release screens. The five states (loading, empty, offline, error, not allowed yet) are drawn as components, not per screen.

**Copy that depends on open decisions:** the refund percentages on Confirm hire and the 48-hour auto-release on the web Booking detail come from the draft cancellation policy, which is pending legal review. On A-05 Disputes, the split keeps the fee only on the worker's share, as `docs/cancellation-policy.md` says. The admin console's look is still an open decision (`docs/design.md` section 12): the boards use its default, the same tokens with the system font throughout. The reasons a job post is held for review are not decided; the three on A-04 are examples. The category names on A-08 are placeholders, like the seed list. C-11 Rehire says nothing is charged until the worker accepts, and the client then pays to confirm the hire; when a direct offer is paid for is not decided, and this default follows FR-14 (the hire is confirmed only once payment succeeds). Whether an offer expires is not decided either, so the board doesn't say.

**Checked on 16 Nov 2026:** all 34 canvas boards were rendered in a desktop browser from a local copy (the canvas runtime plus the board files) and inspected: the 6 component boards in light and dark, every screen in light, and three screens in dark. Five faults were found and fixed: link-styled buttons and rows picked up the link colour, uneven spacing on status lines, a doubled space in two button labels, a clipped tab label on mobile My jobs, and an orphaned word in the web Welcome headline. Known and left: a selected card or calendar icon fills to a solid shape and loses its inner lines.

**Checked on 16 Nov 2026, second batch:** the 27 "More mobile screens" boards were rendered the same way at 390 × 844 in light. Four faults were found and fixed: a doubled space in the Add a category button, the Add tile on Edit offering hidden under the bottom bar (the photo grid is now four across), the refund amount on Payments and receipts wrapping onto two lines, and a date splitting across lines on Payment. The second batch was not checked in dark.

**Checked on 17 Nov 2026, web batch:** the 27 "More web screens" boards were rendered at 1440 × 900 in light, and three of them (Payments and receipts, ID verification, Confirm job done) in dark. Fixed before publishing: a repeated title on Notifications, a second search box on Help, a context column on Report that did not say who was being reported, and phone wording on ID verification and Payment ("photograph", "screen") changed for the web.

**Checked on 17 Nov 2026, admin batch:** the 9 admin boards were rendered at 1440 wide in light, and Sign in, Overview, Verifications and Disputes in dark. The dispute split was tried with a valid and a too-large amount, and the Verifications tabs were switched. Fixed before publishing: an invalid split amount showed R0.00 to the worker and a full refund (it now shows dashes), a client in Users' booking history who was also the reporter, the audit log's bottom row cut off, and the certificate preview pushing the decision bar off the board.

**Checked on 17 Nov 2026, later-release batch:** the 4 boards were rendered at 390 × 844 and 1440 × 900, both web boards in dark. Turning job alerts off was tried. Fixed before publishing: a two-line rating line on Rehire with the star out of line, the date cut off in the two-column web Rehire form (now one column), and no disabled look on the area picker, the distance slider and the switch labels (added to the shared styles).

**Checked on 17 Nov 2026, mobile in dark:** all 43 mobile boards were rendered in dark at 390 × 844 and looked at, and a script measured the contrast of every piece of text against what is behind it (746 text elements). None fell below WCAG AA (4.5:1, or 3:1 for large text), and no board has a colour written in by hand except the white parts of the logo. No faults were found. Not measured: text drawn over photos.

**Job history:** the worker's and the client's My bookings (W-07, C-08) each have a Completed tab, the client's My jobs (C-01) has one too, and Earnings (W-13) lists past payouts. As of 17 Nov 2026 the Completed tab of both My bookings screens is drawn on mobile and web (canvas version 64, at the end of the worker and client rows). The worker sees each past job with the client, "Paid" and the stars the client gave, or a link to leave a review while that is still open. The client sees each past job with the worker, the stars they gave and a Hire again button to C-11. Hire again belongs to C-11, which is a later release, so the button stays hidden until then. Both were checked in light and dark.

**Not verified:** the boards were not viewed inside the canvas page itself (it needs the owner's sign-in). Nothing here was tested on a device, with a screen reader, or on an entry-level Android phone.

### Comparison with the app, 27 December 2026

Every built screen was put beside its board, in light and dark: the web app in Chrome at the size of its board, the mobile app on an Android 16 emulator at 390 × 844. The app was `develop` with the pull requests 383 (own pickers) and 385 (job rows, fixed button), with test data only. (#363)

**Result:** all 43 views are built, and none looks fully like its board. The dark theme has one fault of its own: on mobile, a switch that is off loses its knob (#396). The numbers count the differences, without those that the app keeps for now (the lists "on purpose" and "no reason is written down"). The pictures are in [docs/evidence/363](../evidence/363), one per view: web on the left, mobile on the right, dark below, and in each pair the board comes first.

| Screen | Web | Mobile | What differs most | Issues |
| --- | --- | --- | --- | --- |
| [S-01](../evidence/363/s-01.jpg) Welcome | 6 | 5 | No logo and no photos, a smaller headline | #390 |
| [S-02](../evidence/363/s-02.jpg) Phone number | 4 | 3 | Web: a wide form in the middle of the window. Mobile: the button is not at the bottom | #390, #388 |
| [S-03](../evidence/363/s-03.jpg) One-time PIN | 7 | 6 | One wide field instead of six boxes, and the number is not shown | #390, #388 |
| [S-04](../evidence/363/s-04.jpg) Role choice | 5 | 4 | Cards instead of rows to choose from | #390, #389, #388 |
| [S-05](../evidence/363/s-05.jpg) Basic details | 7 | 7 | The photo comes last. Mobile: the date of birth is typed | #390, #388 |
| [S-06](../evidence/363/s-06.jpg) ID verification | 4 | 4 | Which documents count and what makes a good photo is missing | #390, #387, #388 |
| [S-07](../evidence/363/s-07.jpg) Notifications | 6 | 6 | Rows do not reach the edge, dates in the old form | #395, #387, #389, #386 |
| [S-08](../evidence/363/s-08.jpg) Chats | 6 | 5 | "Messages" as the title, rows do not reach the edge | #394, #389, #386 |
| [S-09](../evidence/363/s-09.jpg) Chat thread | 8 | 7 | The title names no person and no job. Web: the message field moves away, and the list is gone | #394, #387, #386 |
| [S-10](../evidence/363/s-10.jpg) Public profile | 7 | 7 | A small photo, categories one below the other, a Back button after each one without reviews | #391, #387, #396 |
| [S-11](../evidence/363/s-11.jpg) Booking detail | 11 | 13 | Plain lines, "Funded", and "Action unavailable" on a healthy booking | #393, #387, #389, #388, #386, #396 |
| [S-12](../evidence/363/s-12.jpg) Cancel booking | 9 | 9 | "Cancellation quote" as the title, no large amount, a blue button | #393, #387, #389, #388 |
| [S-13](../evidence/363/s-13.jpg) Raise a dispute | 5 | 6 | Photos without tiles, no person and no job under the title | #393, #387, #388 |
| [S-14](../evidence/363/s-14.jpg) Leave a review | 6 | 7 | Small outlined stars, the title names nobody | #393, #387, #388, #386 |
| [S-15](../evidence/363/s-15.jpg) Report or block | 7 | 10 | Does not name the person, and the switch comes first | #395, #387, #389, #388, #396 |
| [S-16](../evidence/363/s-16.jpg) Settings | 7 | 5 | Grey boxes with buttons in the middle instead of rows | #395, #387, #389 |
| [S-17](../evidence/363/s-17.jpg) Help | 3 | 3 | Grey boxes instead of rows | #395, #387, #389 |
| [W-01](../evidence/363/w-01.jpg) For you | 3 | 2 | Web: an empty right-hand column | #391 |
| [W-02](../evidence/363/w-02.jpg) Browse jobs | 3 | 2 | The search field has a wide button of its own | #391 |
| [W-03](../evidence/363/w-03.jpg) Filters | 3 | 3 | Web: lists instead of chips. Mobile: no tick on a chosen filter | #391, #388 |
| [W-04](../evidence/363/w-04.jpg) Job detail | 6 | 6 | Plain lines instead of rows with icons | #391, #387 |
| [W-05](../evidence/363/w-05.jpg) Apply | 6 | 5 | What the client will see is four grey lines | #391, #387 |
| [W-06](../evidence/363/w-06.jpg) My applications | 6 | 5 | No price in the rows, dates in the old form | #391, #387, #389, #386 |
| [W-07](../evidence/363/w-07.jpg) My bookings, [Completed](../evidence/363/w-07-completed.jpg) | 8 | 8 | Status words instead of what comes next. Mobile: the tabs do not fit | #393, #389, #386, #396 |
| [W-08](../evidence/363/w-08.jpg) Mark job done | 8 | 8 | No summary of the job, and not what happens next | #393, #387, #388 |
| [W-09](../evidence/363/w-09.jpg) My profile | 6 | 5 | The menu rows come before the photo and the name | #391, #389 |
| [W-10](../evidence/363/w-10.jpg) Add a category | 6 | 6 | Cards that choose at the first tap | #391, #387, #388 |
| [W-11](../evidence/363/w-11.jpg) Edit offering | 7 | 8 | A number field instead of the slider, no photo tiles | #391, #387, #388, #395, #396 |
| [W-12](../evidence/363/w-12.jpg) Certificates | 3 | 3 | Grey boxes, no introduction | #391, #387, #389, #396 |
| [W-13](../evidence/363/w-13.jpg) Earnings | 2 | 3 | Rows without a date and with small amounts | #393, #387, #389 |
| [W-14](../evidence/363/w-14.jpg) Payout account | 2 | 2 | The button stands in the page | #393, #387, #388 |
| [C-01](../evidence/363/c-01.jpg) My jobs | 5 | 5 | Cards on one long page instead of rows under tabs | #389, #388, #386 |
| [C-02](../evidence/363/c-02.jpg) Post a job | 4 | 5 | No progress bar and no way to close it | #392, #387, #388 |
| [C-03](../evidence/363/c-03.jpg) Job detail | 8 | 8 | No large price, plain lines, a blue "Cancel job" | #392, #387, #389, #388, #386 |
| [C-04](../evidence/363/c-04.jpg) Applicants | 6 | 6 | Web: cards instead of rows. Mobile: a small picture and small buttons | #392, #387, #389, #388 |
| [C-05](../evidence/363/c-05.jpg) Shortlist | 6 | 5 | Tall cards instead of rows | #392, #387, #389 |
| [C-06](../evidence/363/c-06.jpg) Confirm hire | 6 | 6 | The job is not named. The large total came later (#362) | #392, #387, #389 |
| [C-07](../evidence/363/c-07.jpg) Payment | 5 | 4 | Nothing moves while it waits | #392, #389 |
| [C-08](../evidence/363/c-08.jpg) My bookings, [Completed](../evidence/363/c-08-completed.jpg) | 8 | 8 | Status words instead of what comes next, no pictures. Mobile: the tabs do not fit | #393, #389, #386 |
| [C-09](../evidence/363/c-09.jpg) Confirm job done | 8 | 8 | The title does not ask the question, and the time limit is one grey line | #393, #387, #389, #388, #386 |
| [C-10](../evidence/363/c-10.jpg) Payments and receipts | 5 | 4 | The fee is not split. Web: the receipt is not beside the list | #393, #389, #386 |

W-15 Job alerts and C-11 Rehire are a later release and not built. Built without a board: the email step of sign-up (S-05a), sign-in by email, Add a phone number, Account on mobile, My categories, and one receipt. The headline typeface came later (#366) and is not counted. The staff console was not compared.

**The app differs on purpose.** The board is older than the rule. Merging the pull request of #363 confirms this list.

| Screen | The app keeps | Rule |
| --- | --- | --- |
| S-01 | "Seek. Job. Work.", and "Continue with phone" or "Continue with email". On the web and in the Android app also "Continue with Google", and "One more step" after a first Google sign-in | `docs/decisions.md`, `docs/screens.md` |
| S-02 | A choice of country code, and of SMS or WhatsApp | `docs/screens.md` |
| S-02 to S-05 | No way back in the steps of sign-in and sign-up | `docs/screens.md`, Menu |
| S-05 | Does not say that others see the first letter of the surname | `docs/decisions.md` (#70): they do not see it |
| S-06 | One photo, not front and back, the current status, and Back instead of "Do this later" | `docs/screens.md`: it is not a step of sign-up |
| S-07 | The number of unread notices in the menu | `docs/plans/2026-12-25-2119-feat-app-navigation-plan.md`, R6 |
| S-08, S-09, C-04 to C-07 | First names only | `docs/screens.md`, `docs/api.md`; for applicants `docs/decisions.md` (#82, #211) |
| S-09 | No attachments. A Report link | `docs/decisions.md` (#109, #112) |
| S-10 | No place and no rating over all categories. A Report link | `docs/decisions.md` (#70, #107, #109) |
| S-12 | Shows what Jeeker keeps | `docs/screens.md` |
| S-13 | The reason is a text of 10 to 1,000 characters. That the payout is frozen stands on the second step. Does not say that the other person is told, because a dispute sends no notice | `docs/decisions.md` (#105, #115), `docs/screens.md` |
| S-14, S-15 | A counter at the text field | `docs/design.md`, 8.4 |
| S-15 | Six other reasons, and the switch blocks at once | `docs/decisions.md` (#109), `docs/screens.md` |
| S-16 | Account details and email, roles on a page of their own, one switch per notice, a Google part that on the web and in the Android app can also add Google. No choice of light or dark | `docs/screens.md`, `docs/decisions.md` (#51, #154) |
| S-16, S-17 | No links to the terms and the privacy policy | `docs/decisions.md`, Open: they have no web address yet (#159) |
| S-17 | Its own questions, and the form on the page | `docs/screens.md` |
| W-01 | No spark before a reason that comes from a rule | `docs/design.md`: the spark is for AI |
| W-02 | The category in the row, not the number of applicants | `docs/screens.md`, `docs/decisions.md` (#362) |
| W-04 | No photo | `docs/screens.md`: a job post has none |
| W-04, W-05 | The menu marks Browse jobs | `docs/screens.md`, Menu |
| W-05 | The preview shows first name, rate, jobs done and rating | `docs/decisions.md` (#79) |
| W-07 | "Awaiting confirmation" | `docs/screens.md` |
| W-09 | The whole public profile, and rows for My categories, Payout account and Help | `docs/screens.md` |
| W-10 | What a category needs stands in its row | `docs/screens.md` (#355) |
| W-11 | The area served, and a category can be paused | `docs/screens.md`, `docs/decisions.md` (#70) |
| W-12 | An upload for each certificate, and no expiry date | `docs/screens.md`, `docs/decisions.md` (#71, #72) |
| W-13 | "Released to you", and two totals | `docs/decisions.md` (#101), `docs/screens.md` |
| W-14 | A form for the bank details instead of a page of the provider | `docs/screens.md` (#100) |
| C-02 | Also a description, an address and the current location | FR-05, `docs/screens.md` |
| C-03 | Three price lines | `docs/screens.md` |
| C-04 | Rate, note and a Message button | `docs/decisions.md` (#82), `docs/screens.md` |
| C-07 | "Check again" after five minutes, and until when to pay | `docs/decisions.md` (#92), `docs/screens.md` |
| C-08 | The total with the fee | `docs/screens.md` |
| C-09 | The first button says "Confirm", because the question with the amount comes after it. "Raise a dispute" is not red | `docs/screens.md`; `docs/design.md`, 8.1: red is for cancelling and deleting |

**Planned, not built yet:** job alerts (W-02, #9) and "Hire again" (C-01, C-08, #15).

**No reason is written down.** The app stays as it is until the owner decides.

- Links to the terms, the privacy policy and the cancellation policy on S-01, S-02 and S-12. Proposal: add them before the launch, as soon as these pages have a web address (`docs/decisions.md`, Open, #159). NFR-07 asks for consent.
- Finding jobs: "Filters" opens in the page with "Apply" and "Clear", one category at a time, and fixed steps for distance and date (W-02, W-03). About the client W-04 shows only the rating, and W-05 nothing: no name, photo or number of jobs. W-04 does not say why the job fits. A start time and no end time (W-04, C-02).
- Lists: headings instead of tabs in My applications, one list instead of tabs in Earnings (W-06, W-13). The link to payments above the tabs of the bookings (C-08).
- People: no bio, no join date and no total of jobs on a public profile (S-10). An applicant's distance only when it is the reason (C-04).
- Other: an ID photo is sent as soon as it is chosen (S-06), each message shows its time and there is no button to call (S-09; the number is on the booking), nobody is asked why they cancel (S-12), a dispute has no list of reasons to choose from (S-13), Help has no search (S-17).

**Two documents disagree.** The owner decides; the app follows the first one.

| Screen | One says | The other says | Proposal |
| --- | --- | --- | --- |
| C-04 | `docs/screens.md`: "Reject". The API sends a distance only as the reason | `docs/design.md`, 4.3: "Skip", and the distance in every row | Correct `docs/design.md` |
| C-05 | `docs/screens.md`: "on each card" | `docs/design.md`, 1.2: rows, and cards only for the swipe deck and for media | Rows. Correct `docs/screens.md` |
| W-07, C-08 | `docs/screens.md`: "Completed". `docs/decisions.md` (#101): not "Paid", because the payout can still be on its way | `docs/design.md`, 8.2: "Paid" | Correct `docs/design.md` |
| C-10 | `docs/screens.md`: a badge "Charge" or "Refund" | `docs/design.md`, 1.3: no badges | Text, as on the board |

On S-01, web, the board has two columns and `docs/screens.md` says one centred column. Proposal: the board, for Welcome only.

**In a design document or only on the boards.** No requirement and no issue asks for these, so they are not in the issues above. The owner decides:

- Described in a design document, proposed to build: the steps of a booking from paid to released (S-11; `docs/design/brief.md`, `docs/api-foundation.md`), and the stars given or a link to leave a review on past bookings (W-07, C-08; Job history above).
- Only on the boards, proposed to build: "Open in maps" and a link to the chat for the client (S-11; the worker has one), "You hired Lerato" in the chat (S-09), "Waiting on you" beside My jobs (C-01, web), and when you applied (W-06; the API sends it).
- Described in a design document, proposed to leave out: that an applicant is free on the day (C-04; `docs/design.md`, 4.3), because a worker's days stay private (`docs/decisions.md`, #70), and the board of W-11 says so too.
- Only on the boards, proposed to leave out: a filter button and category chips on For you (W-01), the count above the list (W-02), status, number of applicants and age of a job for workers (W-04, W-06), that a worker is shortlisted (W-06), what a job needs beside certificates (W-04), "Save for later", sharing and a "…" menu (W-04, C-03, S-11), "Show older jobs" (W-07), categories you already have in the list to add, and a line about each (W-10), "4 new since yesterday" (C-03), sums beside the bookings (C-08), marks for unread and delivered messages (S-08, S-09; a new message gives a notice already), the application and its actions on a public profile (S-10).

**Limits:** one browser, Chrome, and one emulator. No iPhone and no real phone. Parts below the first screen height on mobile were read from the code. A script compared each light picture with its dark one for parts that disappear. The test data has no refund, no reviews with text and no photos of past work, so those rows were not compared.

## Remaining work (v1 notes, superseded by the section above)

Apply the current specification to the consolidated layouts, finish missing exports/pages, verify the revised copy and both themes, then present the completed visual pack for owner review. Exact colour values and fonts are proposed; navigation/API mapping remains a separate stage.

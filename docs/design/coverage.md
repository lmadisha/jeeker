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

## Remaining work (v1 notes, superseded by the section above)

Apply the current specification to the consolidated layouts, finish missing exports/pages, verify the revised copy and both themes, then present the completed visual pack for owner review. Exact colour values and fonts are proposed; navigation/API mapping remains a separate stage.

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

## Remaining work

Apply the current specification to the consolidated layouts, finish missing exports/pages, verify the revised copy and both themes, then present the completed visual pack for owner review. Exact colour values and fonts are proposed; navigation/API mapping remains a separate stage.

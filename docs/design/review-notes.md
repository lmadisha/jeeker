> **History, 11 November 2026.** These first screens and rules are out of date. For example, they take payment after the job. The current designs are under [Design v2 in coverage.md](coverage.md#design-v2-15-november-2026), and the design rules are in [docs/design.md](../design.md).

# Jeeker design review

**Review draft · 11 November 2026 · awaiting owner approval**

Open [the visual gallery](review.html) to review the proposed pages. The [coverage register](coverage.md) distinguishes first-release, hosted-provider and later screens, and mobile versus desktop views. The gallery supports screen notes and an overall note, saved in that browser only; **Export review notes** downloads a portable JSON copy. Screen approval records design feedback only.

## Direction to review

The current confirmed direction is **white and blue in light mode, black and blue in dark mode**, specified on 11 November 2026. See [DESIGN.md](../../DESIGN.md) for the approach, tokens and component rules. It supersedes the earlier warm-light/citrus exploration. Existing exported screens remain layout drafts and have not yet been brought into full alignment with both revised themes. Exact blue shades and typography remain proposals for visual review.

Start with finding work (WK-05), job details (WK-06), a worker profile (SH-05), applying (WK-07), reviewing applicants (CL-06), publication costs (CL-03), payment review (CL-08), booking progress (WK-10), and the support queue (AD-01). Compare every available mobile/desktop variant before marking that screen approved.

## Product rules the design must preserve

- One profile supports several categories. Media, CV files and previous Jeeker work are not prerequisites for applying.
- Clients cap the **number of workers hired per date**. Applicants, shortlists and invitations do not consume hired places. Every worker/date booking is independent.
- Pass, undo and shortlist are separate from reviewing and confirming a hire. A swipe never hires someone automatically.
- AI helps draft, find and compare job-related evidence. People submit applications and confirm hires. There is no inferred personality score or ranking by protected traits.
- R1,000 agreed worker pay plus a R150 client fee equals R1,150 paid by the client after completion confirmation. The 15% platform fee is added to client costs.
- Completion requested, completion confirmed, client payment collected and worker payout confirmed are separate states. There is no promised payout deadline or payment guarantee.
- Exact meeting details appear only in a confirmed active booking. Optional public completed-work history contains only the job title and completion month.
- Travel estimates are optional manual input kept on the worker's device. They do not change agreed pay or go to the client.
- Credentials are self-declared unless an independent check with provenance exists. Account-access verification is not identity verification.
- Support threads are private between the reporter and support staff; booking conversations are between the individual worker and client.

## Open product decisions

1. **Visual approval:** confirm the layout, typography, accent colours and balance between profile media and text. Earlier exported colours are superseded; the revised light and dark themes need a visual confirmation pass.
2. **Authentication:** email entry/code screens illustrate a proposed flow. Provider, methods, session/recovery rules and code timing are not yet selected.
3. **Payment provider:** hosted checkout and payout setup are concepts. Required fields, methods, provider checks and actual processing behaviour must come from the selected provider.
4. **Credentials and eligibility:** decide the independent-check process and eligibility requirements before introducing check badges. Youth-oriented does not itself define a minimum working age.
5. **Legal language:** cancellation, refund and consent text remains subject to the planned lawyer review. Generated copy does not amend the policy draft or create a service guarantee.

## Provenance and verification

Screens were generated and revised through Google Stitch in [Jeeker — Product design review](https://stitch.withgoogle.com/projects/13730198092916696104). PNG and HTML exports are stored locally in `stitch/screens/`; prompts, source screen IDs and response descriptions are retained in `stitch/batch-*.json`. The gallery and documentation are local consolidation work. All example people, photos, equipment, jobs and histories are fictional design fixtures, not customer evidence or launch claims.

The original six-screen batch is preserved under `stitch/initial/` for provenance and is **superseded**. It is excluded from the gallery. Later correction batches take precedence over earlier versions. Unsupported payment, identity, legal-entity and support guarantees found during review were sent back for correction. The verification record and unresolved findings are in [coverage and checks](coverage.md).

Stitch's project listing did not enumerate the generated screens during this session. Successful generation responses and downloaded assets provide the export record. Failed large requests returned no usable screen IDs; focused requests were used to recover the missing design work. Browser access to the remote project requires the connected account's sign-in; the local gallery is independent of that login.

## Limits of this review

These are static design concepts, not implemented web or native app screens. Raw exported HTML is illustrative and may depend on external fonts and Tailwind's CDN. It is not an approved application scaffold. Static review does not establish keyboard behaviour, screen-reader semantics, working gestures, offline recovery, real authentication, persistence, payment integration or native-device accessibility. Buttons shown inside screenshots are not live business actions.

Every logical screen also needs loading, empty, failure, permission and successful-action states during detailed flow design. Financial and irreversible actions need a final confirmation and recovery after interrupted requests. Navigation, screen-to-API mapping and engineering implementation remain the next design stages; this review does not silently settle those mappings.

# Jeeker design review brief

**Proposed visual design · updated 11 November 2026**

Use Google Stitch to design the first-release screen inventory and consolidate the results for the owner's final review. The [screen list](../archive/screen-list.md) supplies the screen names and purposes. These designs are review material, not implemented application screens.

## Scope

Create a coherent mobile treatment for shared, worker and client surfaces, desktop admin surfaces, and representative responsive-web versions of key marketplace pages. The two payment-provider screens are handoff concepts pending provider selection. Later rehire remains clearly labelled as later scope. Any unfinished or unreviewed screen must stay visible in the coverage record.

## Proposed direction

A modern social marketplace with **white and blue in light mode, black and blue in dark mode**. This is the user's updated direction, replacing the earlier warm-light/citrus proposal. [DESIGN.md](../../DESIGN.md) defines the approach, semantic tokens, type scale, component rules and theme behaviour. Blue identifies primary actions and selected states; neutral surfaces keep profiles, evidence and job terms readable. Status colours are reserved for meaningful states.

Existing Stitch exports were produced under the earlier palette and are historical layout explorations. They are not evidence that the revised theme or dark mode has been implemented. Apply the current design specification before presenting those screens as matching the final direction.

Use task-focused layouts. A worker sees real opportunities and evidence, not popularity counts. A client sees the actual people and evidence to compare, not a black-box suitability percentage. Admins see readable operational records and clear next actions.

## Product rules visible in the designs

- R1,000 worker pay + R150 client fee = R1,150 client total; fee is never deducted from the worker's agreed pay.
- One date may hire several workers, each with their own booking and payment.
- Show approximate area before hire and private arrival details only in the active booking.
- Application draft and AI suggestions require explicit human confirmation.
- Shortlist/pass and hire have distinct labels and consequences.
- A worker may have no previous Jeeker jobs and still apply.
- Show completion requested, completion confirmed, client payment collected and worker payout confirmed as separate events.
- Use declared, checked and expired credential states honestly; no blanket verification badges.
- Use booking messages and private support threads with their different audiences.
- All sample people, jobs, dates and histories in the review are fictional fixtures.

## Review deliverables

One Stitch project, a local visual review gallery, a screen coverage register, the proposed reusable visual rules and a short list of decisions for the owner. The review will distinguish Stitch-generated images, any local consolidation work, and checks actually performed. Screen navigation and API mapping remain a separate stage.

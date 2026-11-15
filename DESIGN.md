---
name: Jeeker
description: A modern social marketplace for finding work and hiring, in white and blue or black and blue.
colors:
  action: "#2563EB"
  on-action: "#FFFFFF"
  action-hover: "#1D4ED8"
  action-pressed: "#1E40AF"
  light-canvas: "#FFFFFF"
  light-surface: "#F8FAFC"
  light-elevated: "#FFFFFF"
  light-text: "#0F172A"
  light-text-secondary: "#475569"
  light-border: "#E2E8F0"
  light-interactive-boundary: "#64748B"
  light-selected: "#DBEAFE"
  light-link-focus: "#1D4ED8"
  light-success: "#166534"
  light-warning: "#92400E"
  light-error: "#B91C1C"
  dark-canvas: "#080A0F"
  dark-surface: "#11151D"
  dark-elevated: "#191F2B"
  dark-text: "#F8FAFC"
  dark-text-secondary: "#A8B3C5"
  dark-border: "#2A3443"
  dark-interactive-boundary: "#64748B"
  dark-selected: "#162A4D"
  dark-link-focus: "#93C5FD"
  dark-success: "#86EFAC"
  dark-warning: "#FCD34D"
  dark-error: "#FCA5A5"
typography:
  display:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "clamp(2.25rem, 5vw, 3.5rem)"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "DM Sans, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "normal"
  label:
    fontFamily: "DM Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "normal"
  supporting:
    fontFamily: "DM Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "normal"
rounded:
  control: "12px"
  card: "16px"
  sheet: "24px"
  pill: "999px"
spacing:
  unit: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  xxl: "48px"
  section: "64px"
components:
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.on-action}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "12px 20px"
  button-primary-hover:
    backgroundColor: "{colors.action-hover}"
    textColor: "{colors.on-action}"
  button-primary-pressed:
    backgroundColor: "{colors.action-pressed}"
    textColor: "{colors.on-action}"
  card-light:
    backgroundColor: "{colors.light-elevated}"
    textColor: "{colors.light-text}"
    rounded: "{rounded.card}"
    padding: "{spacing.md}"
  card-dark:
    backgroundColor: "{colors.dark-elevated}"
    textColor: "{colors.dark-text}"
    rounded: "{rounded.card}"
    padding: "{spacing.md}"
---

# Design System: Jeeker

## Overview

**Status: proposed specification before development.** The user confirmed a modern white-and-blue light theme and black-and-blue dark theme. This direction supersedes the earlier warm/citrus proposal. Exact colour values, typefaces and dimensions below are proposed choices for review, not individually approved choices.

The frontmatter is the normative token source for this proposed system. It does not describe an implemented component library or certify that existing Stitch screens follow it. Once implementation exists, reconcile this document with the actual shared tokens and components.

Jeeker should feel like a current social application: approachable people, useful work evidence, compact readable information and a clear next action. Use restrained blue, confident headings and generous separation between decisions. Avoid turning discovery into an enterprise dashboard of metric tiles.

The same hierarchy must survive light mode, dark mode, small screens, larger text and missing images. The interface should help a first-time worker participate without a CV, previous platform jobs or media.

**Key characteristics:**

- White or near-black foundations with a consistent blue action language.
- People and relevant work evidence presented with dignity.
- Clear dates, locations, pay and commitments before action.
- Optional AI assistance with explicit human confirmation.
- Calm, responsive interaction that works with touch, keyboard and assistive technology.

## Colors

### Primary

Blue is the single brand accent. Use `action` for the main action, `action-hover` and `action-pressed` for interaction feedback, and `on-action` for their text. Preserve that relationship in both themes.

Use a filled primary action for the most important decision in a region. Links, selected navigation and focus use the theme's `link-focus` token. Selection uses the theme's `selected` tint with a label, check or underline; blue alone must not communicate state.

### Neutral

Resolve these semantic roles at the theme boundary. Feature components consume the role rather than choosing light/dark values themselves.

| Semantic role | Light token | Dark token | Use |
| --- | --- | --- | --- |
| `canvas` | `light-canvas` | `dark-canvas` | Page or screen foundation |
| `surface` | `light-surface` | `dark-surface` | Grouped content and quiet supporting regions |
| `elevated` | `light-elevated` | `dark-elevated` | Cards, menus, sheets and dialogs |
| `text` | `light-text` | `dark-text` | Headings, body and essential amounts |
| `text-secondary` | `light-text-secondary` | `dark-text-secondary` | Supporting details and helper text |
| `border` | `light-border` | `dark-border` | Decorative separators and card outlines |
| `interactive-boundary` | `light-interactive-boundary` | `dark-interactive-boundary` | Required field and control boundaries |
| `selected` | `light-selected` | `dark-selected` | Selected items and filters |
| `link-focus` | `light-link-focus` | `dark-link-focus` | Links, visible focus and active navigation |
| `success` | `light-success` | `dark-success` | Confirmed successful outcomes |
| `warning` | `light-warning` | `dark-warning` | Attention needed or approaching expiry |
| `error` | `light-error` | `dark-error` | Failed actions, validation and destructive intent |

The subtle decorative border is insufficient as the sole cue for an interactive control. Use `interactive-boundary`, an explicit label and a recognisable control shape where a boundary is necessary.

### Theme and semantic states

- Offer **System**, **Light** and **Dark** preferences; default to System and preserve an explicit user selection.
- Map semantic tokens deliberately. Do not invert screenshots, media, brand marks or arbitrary component colours.
- Use success, warning and error only for meaningful states, with readable text and an icon where useful. They are not extra brand accents.
- Disabled controls use `surface`, `text-secondary` and an explicit disabled state. Explain unavailable actions when the reason matters; do not fade essential text with arbitrary opacity.
- Use `link-focus` on the theme canvas/surface. Test any new placement, especially blue text on coloured fills.

### Contrast targets

Target at least **4.5:1 for normal text** and **3:1 for essential non-text control/state indicators** under [WCAG 2.2](https://www.w3.org/TR/WCAG22/). This is a design requirement, not a claim of whole-application compliance.

Calculated opaque-colour pairs support the proposed baseline: action text on action (5.17:1), light link on light canvas (6.70:1), dark link on dark canvas (10.98:1), light secondary text on light surface (7.24:1), and dark secondary text on dark surface (8.63:1).

The interactive boundary is 4.76:1 against light canvas and 3.84:1 against dark surface. Implementation must verify actual combinations, focus indicators, overlays and content at their rendered sizes.

## Typography

**Headings:** Plus Jakarta Sans, with a system sans-serif fallback.
**Body, controls and supporting text:** DM Sans, with a system sans-serif fallback.

This pairing carries forward the existing design proposal. Its rounded forms give the product warmth while compact headings and clear body text keep task screens practical; font selection still awaits final sign-off.

### Hierarchy

- `display`: expressive introductions and marketing headings; use sparingly in operational screens.
- `headline`: screen titles and major sections, with natural wrapping on narrow layouts.
- `title`: job, person and card headings.
- `body`: default reading, form entry and important explanations; the proposed base is 16px.
- `label`: buttons, tabs, fields and short status labels. Use sentence case.
- `supporting`: secondary metadata and help; do not demote pay, dates, errors or required instructions to this role solely to save space.

Keep prose to roughly 60–70 characters per line. Use weight and spacing before adding extra type sizes. Do not truncate the only visible copy of a critical amount, date, person name, job title or error.

Use tabular numerals for aligned money and dates where supported. Format South African currency consistently, such as **R1,000**, while retaining the full amount in accessible text.

Web text should respect browser zoom and reflow. Native typography should use platform font scaling and equivalent role sizes; CSS `clamp()` is a web expression, not a native implementation instruction.

## Layout

Use the frontmatter spacing scale built on a 4px unit. Start with 16px screen padding on compact layouts, 24–32px on wider layouts, and clear 24–32px separation between decision groups.

### Responsive structure

- **Compact:** one readable content column; put essential job/person information before optional media. Keep primary actions reachable without obscuring content or the keyboard.
- **Medium:** allow list/detail or content/supporting-panel arrangements when both remain readable. Collapse them when the task benefits from focus.
- **Wide:** use a restrained content width of approximately 1200px for discovery and operational records; keep forms and long text narrower, approximately 680px.
- Choose layout transitions when content stops fitting, using 640px and 1024px as initial web implementation checkpoints rather than device classifications.
- Adapt navigation, sheets, dialogs, keyboard avoidance and safe areas to iOS and Android conventions. Shared hierarchy does not require identical platform chrome.

### Interaction and density

Use a minimum 48 × 48 CSS-pixel target on web and equivalent logical units on native platforms. Increase the hit area around compact icons and preserve separation between destructive and affirmative actions.

Allow content to grow with text scaling. Prefer a scrollable screen over squeezed text, clipped controls or fixed-height cards. At narrow web widths, avoid page-level horizontal scrolling; a labelled data region may scroll when necessary.

Keep task pages readable and selective. Admin tables can be denser than discovery feeds, but their actions, focus order and status labels must remain accessible.

### Motion and media

Use short, purposeful state transitions, approximately 120–200ms. Motion may explain selection, expansion or progress; it must not delay interaction or imply success before confirmation.

Respect reduced-motion preferences with immediate state changes or gentle fades. Provide labelled shortlist/pass/undo controls and keyboard alternatives wherever swipe exists.

Images and short work samples are optional evidence. Reserve their space to prevent layout jumps, supply useful alternatives and retain text-first core tasks on slow connections. Do not autoplay media.

## Elevation & Depth

Use tonal separation, spacing and modest borders as the default depth system. Light mode should feel open and clean; dark mode should separate canvas, surface and elevated content without turning every card into a bright panel.

Cards remain visually stable on hover. Use a border or tonal state change for interactivity rather than lifting every item. Menus, sheets and dialogs may use a restrained shadow to distinguish an overlay, supported by placement, border and an accessible dismissal mechanism.

Focus is a distinct state: use a visible 2px `link-focus` outline with a 2px surface-coloured gap on web, or an equally clear native focus treatment. Keep it visible on filled blue controls and ensure sticky regions do not obscure it.

Do not use decorative gradients, glass effects or heavy shadows as default surface treatments. They add little to the intended white/blue and black/blue hierarchy.

## Shapes

Use gently rounded controls (`control`), slightly softer cards (`card`), and larger top corners for sheets (`sheet`). Keep border thickness and corner treatment consistent within each component family.

Reserve the pill radius for compact tags, filter chips and avatar cropping. Avoid turning every button or container into a pill.

Use a consistent simple icon family, generally 20–24px inside the larger interaction target. Prefer labelled icons for unfamiliar actions. Avatar images must have a neutral fallback and must not be a prerequisite for applying.

## Components

These are proposed component contracts for implementation, not an inventory of existing code.

### Shared states

| State | Required treatment |
| --- | --- |
| Default | Clear label, theme tokens and recognisable affordance |
| Hover / pressed | Token-based feedback without moving surrounding content |
| Focus | Visible outline, logical order and keyboard operation |
| Selected | Tint plus explicit check, underline or selected label |
| Disabled | Readable label, disabled semantics and relevant reason |
| Loading | Stable layout, progress label and duplicate-submit protection |
| Empty | State what is absent and offer a relevant next step |
| Error | Explain what failed, preserve entered data and offer recovery |
| Offline / stale | Label the state and explain which actions can be retried |
| Success | Confirm the specific completed action using actual returned state |

### Buttons, links and fields

- Primary buttons use the frontmatter variants and the control radius; padding may grow with content and text scaling. Minimum target size comes from Layout, not a fixed button height.
- Secondary actions use the theme surface and readable text with an interactive boundary where needed. Text actions use `link-focus`; inline links are underlined.
- Use explicit destructive labels such as “Cancel booking”; pair destructive intent with `error` and an appropriate confirmation when consequences require it.
- Fields have persistent labels, helper text and clear optional/required meaning. Place validation next to the field and connect it programmatically; placeholders are examples, not labels.
- Keep visible loading text specific, such as “Saving profile…” or “Sending application…”. Preserve form values after failure.

### Chips and navigation

- Category chips support multiple selections where the product permits them. Selected filters use `selected`, clear text and a removable/selected indicator.
- Separate informational tags from tappable filters. Credential states say **Declared**, **Checked** or **Expired**; do not substitute an unexplained verification badge.
- Active navigation uses a blue indicator plus weight, icon treatment or a label cue. Keep mobile destinations labelled and preserve an accessible role switch for people who are both workers and clients.
- Theme preference belongs in settings with System/Light/Dark options; all three should show the current selection clearly.

### Job cards and job detail

- Put the role, date/time, approximate area, agreed worker pay and relevant responsibilities in a predictable reading order. Media supports that information.
- Make viewing a job, applying, shortlisting an applicant and confirming a hire distinct actions. A card tap opens detail; embedded actions must remain independently operable.
- Show worker capacity and recurring dates without merging each worker's independent booking. Reveal private arrival details only in the permitted booking context.

### Profiles and applications

- One profile can show several work categories, skills and optional evidence. Avoid a visual requirement for a CV, portrait, ratings or previous Jeeker jobs.
- Distinguish self-declared information, checked evidence and platform work history. Show “New to Jeeker” neutrally when appropriate.
- Make AI assistance optional and label suggestions as drafts. Preserve editable text and a separate human-confirmed send/apply action.

### Applicant review and hiring

- Support swipe and compact list views with equivalent shortlist, pass and undo controls. Hiring remains a separate explicit confirmation.
- Present relevant evidence and the applicant’s stated ability to attend the specific date consistently; do not expose the worker’s private availability calendar; do not invent a suitability score, popularity metric or guaranteed outcome.
- Keep multiple hires legible per date, with one independent booking per selected worker. Show the selected person and terms in the confirmation.

### Booking, messages and payment

- Give each booking a readable status timeline. Keep completion requested, completion confirmed, client collection and worker payout as separate events.
- Show **R1,000 worker pay + R150 client fee = R1,150 client total** as the standard example. The 15% client fee is added to worker pay, never deducted from it; client payment follows completion.
- A collected payment is not a confirmed worker payout. Use exact state labels and relevant timestamps; do not imply a payment guarantee or provider capability before it is established.
- Keep booking conversations private to their worker/client context. Label private support conversations and their audience distinctly.

### Admin records and feedback

- Use searchable, filterable operational lists with explicit statuses, readable timestamps and clear next actions. Keep the same theme semantics as client and worker surfaces.
- Open row details for complex cases; do not hide important explanations behind colour, tiny icons or hover-only tooltips.
- Make destructive actions distinct, show mutation progress and retain an honest result. Populate metrics only when defined and backed by data.

## Do's and Don'ts

- **Do** preserve the same information hierarchy in both themes through semantic tokens.
- **Do** make people, relevant evidence and work terms the content focus.
- **Do** keep pay, dates, errors and next actions readable before adding visual decoration.
- **Do** verify contrast, keyboard access, screen-reader labels, larger text and native touch behaviour during implementation.
- **Do** label fictional review fixtures and distinguish proposed designs from implemented behaviour.
- **Don't** restore the superseded warm/citrus palette as a second brand language.
- **Don't** imply that media, a CV, ratings or previous platform jobs are required to participate.
- **Don't** rely on colour, swipe, hover or animation as the only way to understand or complete a task.
- **Don't** automatically apply, hire, publish AI drafts or imply a verified credential without the required confirmation or evidence.
- **Don't** combine payment collection with payout, invent testimonials or metrics, or advertise unconfirmed guarantees.

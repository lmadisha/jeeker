---
name: new-screen
description: Builds a screen in Jeeker for mobile and web from its ID in docs/screens.md. Use when a task names a screen such as S-10, W-01 or C-04.
---

# Build a screen

1. Find the screen by ID in docs/screens.md and note its requirement IDs.
2. Read only the sections of docs/design.md you need: tokens, and the component rules that apply.
3. Put shared logic (state, API calls, validation) in `packages/` or a shared hook, so mobile and web differ only in layout and components.
4. Build the mobile screen in `apps/mobile` and the web screen in `apps/web`, from existing components first. Add a new component only if none fits.
5. Use theme tokens for every colour, size and radius.
6. Implement all five states: loading, empty, offline, error and not allowed yet.
7. Put every string in `packages/i18n`.
8. Check light and dark mode. Mobile: larger text size and a small phone. Web: 360, 768 and 1280 wide, and keyboard only.
9. Add a test for the main action and for the offline case.

If the task names one platform only, build that one and say which is still missing.

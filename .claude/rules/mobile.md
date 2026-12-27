---
paths:
  - "apps/mobile/**"
---

# Mobile rules

- Colours, type, spacing and radius come from the theme tokens in docs/design.md. No raw hex values or pixel sizes.
- Every screen handles five states: loading, empty, offline, error and not allowed yet.
- Every tappable element is at least 48 by 48.
- Text comes from language files. No user-facing strings in components.
- The stack holds one set of tabs: from a page on top, open a tab route with `router.dismissTo` (or `openPage`), never `push`, `navigate` or `replace`.
- Hide what `GET /v1/me` refuses, but never treat that as security.
- Apply, send message and mark done must queue when offline and retry with the same Idempotency-Key.
- Lists load thumbnails. Compress images on the device before upload.
- Animate only position, scale and opacity. No blur.

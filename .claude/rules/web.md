---
paths:
  - "apps/web/**"
---

# Web rules

- Same screens, same IDs and same behaviour as mobile. A screen is not done until it works in both, unless the task names one.
- Colours, type, spacing and radius come from `packages/design-tokens`. No raw hex values or pixel sizes.
- Every screen handles five states: loading, empty, offline, error and not allowed yet.
- Every interactive element is reachable and usable by keyboard, with a visible focus ring.
- Text comes from `packages/i18n`. No user-facing strings in components.
- Talk to the API only through `packages/api-client`. No direct `fetch` to our own API from components.
- Hide what `GET /v1/me` refuses, but never treat that as security.
- Public pages (worker profiles, job pages) are server-rendered and have titles, descriptions and share images.
- Never read or write the database from the web app. Only the API does.
- Responsive from 360px wide. Test at 360, 768 and 1280.
- Light and dark mode both work. Respect `prefers-color-scheme`.

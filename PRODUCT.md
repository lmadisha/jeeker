# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

Responsive web, iOS and Android for clients and workers. Admin operations are proposed for responsive web first.

## Stack

TypeScript, Expo/React Native, Next.js and plain PostgreSQL behind one API (see AGENTS.md). This design task uses Google Stitch and a local review artifact. It does not implement the application.

## Users

Young people finding short-term work, clients hiring them, and provisioned admins handling support. A person may have both worker and client roles.

## Product Purpose

Jeeker makes a reusable multi-category profile the basis of applying and hiring for one-time jobs. Recurring jobs are not in version 1 (docs/decisions.md, Product and launch). People explicitly apply and hire. AI assists with finding work, writing applications and comparing evidence.

## Operating Context

Launch across all South African cities in ZAR. Jobs include cleaning, lifeguarding and DJ/event work. Each date has a client-selected cap on hired workers. Each selected worker gets an independent booking. Clients pay at hire, with 15% added to the worker's agreed pay. The money is held and released to the worker when the job is confirmed done (docs/decisions.md, Bookings, payments and payouts). Collection and worker payout are distinct events.

## Capabilities and Constraints

The current requirements, screen inventory and API draft are in docs/. Media and past platform work are optional. Profiles can span categories. Swipe and compact list share shortlist/pass/undo actions, with a separate hire confirmation. Exact location is private before hiring. Travel estimates stay on the worker's device. Booking conversations are private per worker/client booking. Rehire is a later stage. TradeSafe is the payment provider, and people sign in with a code sent by SMS, WhatsApp or email (docs/decisions.md). Verification process and legal eligibility decisions are open.

## Brand Commitments

Name: Jeeker (Job + Seeker). The user wants modern, fluid and youth-oriented, with a social application feel. On 11 November 2026, the user specified a modern white-and-blue light theme and black-and-blue dark theme. This supersedes the earlier warm-light/citrus proposal. On 15 November 2026 the tokens were consolidated (ultramarine #2B3BF5, Bricolage Grotesque plus the system font) and the user ruled out gradients, status badges and native form controls, naming X, Instagram, LinkedIn and Indeed as references. docs/design.md holds the rules; packages/design-tokens holds the values.

## Evidence on Hand

docs/requirements.md, docs/screens.md, docs/api.md and docs/cancellation-policy.md. There are no real customer testimonials, user photos, adoption metrics or payment guarantees. Design examples are fictional fixtures and must be labelled in the review pack.

## Product Principles

- Let a first-time worker show relevant skills without a CV or ratings.
- Make date, place, pay and responsibilities clear before commitment.
- Preserve human confirmation of applying and hiring.
- Keep individual bookings, money events and private conversations distinct.

## Accessibility & Inclusion

Text-first core tasks, useful slow-connection states, optional media, readable status/error feedback, labelled alternatives to swipe, keyboard/screen-reader access and mobile touch targets. Final native interaction, accessibility and device verification belong to implementation, not static design approval.

---
title: App navigation and page layout - Plan
type: feat
date: 2026-12-25
issue: 361
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# App navigation and page layout - Plan

## Goal Capsule

- **Objective:** A signed-in client or worker reaches any of their main screens from a menu that marks the current one. From 640 px wide the menu stays in place. On a phone it is on the main screens, and every other page leads back to one of them.
- **Means:** One menu per side, drawn as bottom tabs, an icon rail or a sidebar, and one page frame per app (KTD1, KTD4, KTD7).
- **Authority:** Issue 361 comes first, then the requirements here. The Design v2 boards decide which items a menu has and which phone pages have tabs. `docs/design.md` decides sizes and colours. A requirement marked "default" has no board.
- **Execution:** Claude Sonnet agents build the units on one issue branch, by the owner's choice of 2026-12-25. Claude reviews the result and does the walk-through. The owner merges.
- **Stop and ask the owner when:**
  - a proof in U3 or U7 fails and this plan names no fix for it;
  - the job list misses its target in R20.

---

## Product Contract

### Summary

Signed-in people get a menu. In the mobile app and on narrow web pages it is a tab bar on the main screens. From 640 px it is an icon rail and from 1024 px a sidebar, and both stay in place on every page that has a menu. The list of buttons that `/` shows today goes away: a worker starts on For you and a client on My jobs. What else was on that list moves to Profile, and Sign out to Settings. Signed-in pages start at the top, while sign-in, sign-up and payment waiting stay centred.

### Problem Frame

Neither app has a menu. To get from one screen to another, people go back to a list of buttons at `/`. The web app has one column at every width. Its page frame was made for sign-in and centres content, so a short page such as a chat floats in the middle of the screen. The mobile frame already starts at the top.

### Key Decisions

- **The menus are the ones on the boards.** All 86 boards of the client and worker screens were compared on 2026-12-25, and they agree with each other. `docs/design.md` names no items and allows five tabs, which is what each side has. My applications is in no menu: the boards put it on Profile. Governs R1, R2, R3, R4, R5.
- **People who are both see one side at a time.** Together the two sides need more than five tabs. No board shows such a person. Governs R7, R8, R9.
- **Profile takes over the rest of the old list.** It is the one place that every menu has. As on the boards, a gear on Profile opens Settings, and Sign out is in Settings. Governs R12.
- **On a phone, tabs show on the main screens and on Earnings (board).** Every other page has a Back and no tabs. Job detail, Apply and Confirm hire need the bottom of the screen for the main button that issue 362 adds. Governs R6, R13.
- **Three additions, accepted by the owner on 2026-12-25.** They came out of the review of this plan. Governs R12, R21, R22.
- **ID verification has no menu.** The boards draw it as a centred column, like sign-up (`docs/design/coverage.md`). Governs R10, R16.

### Requirements

**Menu items**

- R1. A worker's phone tabs are For you, Browse, Bookings, Chats and Profile (board).
- R2. A client's phone tabs are My jobs, Bookings, Chats, Payments and Profile (board).
- R3. A client's rail and sidebar have My jobs, Bookings, Chats, Notifications, Payments and Profile, then a Post a job button (board). The button is not there on Post a job itself.
- R4. A worker's rail and sidebar have For you, Browse jobs, Bookings, Chats, Notifications, Earnings and Profile (board).
- R5. The menu marks the item whose page is open, also for pages below its address, such as `/jobs/5` for My jobs. A page with an address of its own marks the item it belongs to (board). Settings, Help, My applications, My categories and Certificates belong to Profile, Payout account to Earnings, Post a job and a worker's public profile to My jobs. On a phone, Earnings marks Profile.
- R6. The unread count shows on Notifications in the rail and sidebar. On a phone it shows on a bell beside the title of For you and My jobs (board).

**Which menu shows**

- R7. Someone who is both client and worker sees one side's menu at a time. A page that only one side has brings up that side's menu if the person has that side. A booking brings up the side the person has in it. Other shared pages keep the last one.
- R8. That person can switch sides from Profile and from the sidebar, and lands on the other side's first screen.
- R9. The device remembers the side until sign-out. With nothing remembered, someone who is both starts on the worker side (default).
- R10. There is no menu for someone who is signed out, suspended or still signing up, and none on the pages the boards draw as one centred column: sign-in, role choice, basic details, email and phone entry, ID verification and payment waiting.

**Getting around**

- R11. After the account checks it makes today, `/` opens the first screen of the side: For you or My jobs.
- R12. Profile has a row for everything else the old list held, on the same conditions as today. Someone who is both sees the rows of both sides, whichever side is showing. A gear beside the title opens Settings, which has Sign out (board). A client gets a simple Profile (default) in place of "Only workers have a profile."
- R13. Every page without tabs has a way back, and so has Earnings. Only the sign-in and sign-up steps stay as they are.
- R14. Someone who is suspended, or whose session ends, while using the app reaches the suspended screen or Welcome without restarting it.
- R21. For you shows a Verify your ID link above the jobs while a worker can still verify. Without it, a new worker learns of the check from a refusal, for example after writing and sending an application.
- R22. My jobs shows Post a job also while its list loads or cannot be loaded. On a phone it is the only way to post a job. While the page asks the client to verify their ID, only that button is filled.

**Layout**

- R15. The web follows the three widths in `docs/design.md` section 4.2. The right-hand column is reserved and stays empty.
- R16. Signed-in pages start at the top. The pages without a menu in R10 stay centred.
- R17. No page scrolls sideways at 360, 768 or 1280 px, or at 200% browser zoom.

**Access, offline and speed**

- R18. The menu works with a keyboard and a screen reader. On the web that includes a skip link, and a title of its own for each page the menu opens.
- R19. Without a connection the menu stays, and its items open with saved content or the offline state. On the web, a page that was never loaded ahead opens once the connection is back. The browser's own error page never shows.
- R20. The first job still shows within 3 seconds on 3G (NFR-04), both when the list is opened from the menu and when `/` opens it. As today, this is measured on the web.

### Acceptance Examples

- AE1. **Covers R7.** Given someone who is both, on the worker side, when they open a notification about applicants for their own job, then the client menu shows. When they go back to For you, the worker menu shows again.
- AE2. **Covers R7.** Given someone who is only a client, when they open `/for-you`, then they see that page's "not allowed" state under the client menu.
- AE3. **Covers R9.** Given two people who share a phone, when the first signs out and the second signs in, then the second starts on their own first screen.
- AE4. **Covers R10, R11.** Given someone who has not finished signing up, when they open `/bookings` directly, then they land on their next sign-up step.
- AE5. **Covers R13.** Given a worker in the mobile app who opened My categories from Profile and then one category, when they go back twice, then they are on Profile with its tabs.
- AE6. **Covers R14.** Given a worker on Browse, when staff suspend the account, then the suspended screen shows within one poll of the unread count (30 seconds).
- AE7. **Covers R19.** Given a web page that has been open for ten minutes, when the connection drops and the person opens Chats from the menu, then Chats shows its saved list or its offline state.

### Scope Boundaries

- Not in this plan: the content of single screens and the staff console. Issue 362 adds job rows, the fixed main button and the content of the right-hand column. Issue 363 compares every screen with its board. Issues 142 and 150 measure the speed of the mobile app on a slow phone.
- Considered and not built: hiding the tab bar while the keyboard is open. The keyboard should cover the bar; build it if the Android check in U7 shows the bar above the keyboard.
- Considered and not built: the first letter of the surname in the sidebar, which the boards show. `GET /v1/me` does not return it.
- Considered and not built: marking For you for a job that was opened from For you, as the boards do. The address of a job is below Browse, and its Back leads there.
- Considered and not built: opening the web app without a connection. That needs a service worker, and R19 covers a page that is already open.

#### Deferred to Follow-Up Work

- Titles for the web pages that the menu does not open. They keep the title "Jeeker" that every page has today.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **The menu rules live once, in `packages/shared/src/navigation.ts`.** Both apps need the same answers: the items and first screen per side, the side a page belongs to, the pages without a menu, the pages that need an account, the current item, and the step an account is at. The order of the sign-up steps is written twice today, in both `SignedIn` files. The file holds no platform code, as `docs/repo-map.md` asks.
- KTD2. **Each app has one account provider, `src/me.tsx`.** It holds the account, the side and the unread count. Its `reload()` fetches the account, returns it, and joins a request that the same session already has running. An answer that belongs to an earlier session is dropped, because phones are shared. `/` and Profile act on what `reload()` returns, never on the stored copy, so a stale copy cannot send someone back to a step they have just finished. While there is no account, each poll of the unread count tries to load it again. The remembered side is cleared in `clearQueue` of both session files. That runs whenever a session ends or another one replaces it, also after account deletion and after a sign-out in another browser tab. Outside the provider `useMe` returns an empty value, so tests of pages that only show the bell need no extra setup.
- KTD3. **Icons are path data in `packages/design-tokens/src/icons.ts`.** The boards supply all ten shapes. The build brief lists them, because the exported pages are not in the repository. They match Lucide, so the file carries its licence notice. A package would be a new dependency for ten shapes.
- KTD4. **The web menu is one `<nav>` in the root layout, restyled by media queries.** No page file moves, and assistive technology meets one set of links. Two things differ by width: the item "Browse" on a phone is "Browse jobs" elsewhere, and Earnings marks Profile on a phone. Both versions are in the markup, and CSS takes the wrong one away with `display: none`, so assistive technology does not meet it. The page keeps its place in the component tree when the menu appears or goes, so it does not load again. Media queries cannot read our tokens, so a test keeps their two numbers equal to `breakpoint`.
- KTD5. **The web `Screen` reads its vertical alignment and minimum height from two CSS variables that the menu frame sets.** Without the frame it stays centred. None of its 37 callers change.
- KTD6. **Two Next.js settings keep the menu usable offline.** `staleTimes.static` keeps pages that were loaded ahead for 24 hours instead of 5 minutes, as long as saved reads last. `useOffline` keeps the person on the page when another page cannot be fetched, and opens it once the connection is back. Without it, Next.js hands over to the browser, which shows its own error page. Both are experimental in the installed version, 16.5.1.
- KTD7. **The mobile app has one `(tabs)` group with the seven tab screens, Earnings, and our own tab bar.** The bar draws only the current side's tabs, and draws no tab for Earnings. A tab hidden in the navigator itself would send every link to it to the first tab. Addresses do not change. The bar comes with `expo-router/js-tabs`, because `Tabs` from `expo-router` is deprecated. Android's back button follows the tabs in the order they were opened.
- KTD8. **The mobile stack holds one set of tabs, at the bottom.** A page on top opens a main screen with `dismissTo`, which returns to the tabs that are there; `push`, `navigate` and `replace` would add a second set. A back control goes back, or uses `dismissTo` for a named parent. One that pushes, as several do today, makes people bounce between a list and its detail page. With nothing to go back to, it opens `/`. A notification that starts the app waits until `/` has opened the first screen. Otherwise there are no tabs to return to, and `dismissTo` would replace only the top page and leave `/` underneath.
- KTD9. **The unread poll also notices a suspension or an ended session.** Only the old list notices them today. When the poll is refused with 401 or `account_suspended`, the provider reloads the account. A page that needs an account goes to `/` when nobody is signed in, or when the account is suspended or unfinished, and `/` shows what applies. Without this, a page that is open when the session ends would only say "Sign in to continue." Every page with a menu needs an account except Help, which works for everyone today. ID verification and payment waiting need one too, although they have no menu. Each app makes this check in one place that covers every page: the menu frame on the web, the root layout on mobile.
- KTD10. **One pull request.** The last two feature plans did the same by the owner's choice. It will be over the 400-line guide in `AGENTS.md`. U1 to U5 stand on their own if the owner wants web and mobile apart.

### High-Level Technical Design

How the parts fit together. Both apps have the same shape.

```mermaid
flowchart TB
  RULES[Menu rules in packages/shared] --> ME[Account provider: account, side, unread count]
  API[GET /v1/me and the unread poll] --> ME
  ME --> START["/ : account checks, then the first screen"]
  ME --> WEB[Web: one nav in the root layout]
  ME --> TABS[Mobile: tab bar of the tabs group]
  LOOK[Icons in design-tokens, texts in i18n] --> WEB
  LOOK --> TABS
  WEB --> PAGE[Page frame, title with bell]
  TABS --> PAGE
```

Which menu shows (R7, R9, R10). KTD9 says when a page goes to `/` instead.

```mermaid
flowchart TB
  A{Signed in?} -->|no| NONE[No menu]
  A -->|yes| B{Page without a menu?}
  B -->|yes| NONE
  B -->|no| C{Account loaded?}
  C -->|no| D{Side remembered?}
  D -->|no| NONE
  D -->|yes| LAST[The remembered side]
  C -->|yes| E{Suspended or unfinished?}
  E -->|yes| NONE
  E -->|no| F{Page or booking of one side that the person has?}
  F -->|yes| THAT[That side]
  F -->|no| KEEP[The last side, else worker first]
```

What the mobile stack holds (KTD8):

```mermaid
stateDiagram-v2
  state "/ alone" as Start
  state "One sign-up step" as Step
  state "Tabs alone" as Tabs
  state "Tabs with pages on top" as Pages
  [*] --> Start
  Start --> Step: unfinished account
  Step --> Start: step saved
  Start --> Tabs: checks passed
  Tabs --> Pages: open a page
  Pages --> Tabs: back, or open a main screen
  Pages --> Start: sign-out or suspension
  Tabs --> Start: sign-out or suspension
```

### Assumptions

- No board shows the first side of someone who is both (R9), their switch link (R8), a client's Profile (R12) or the icon rail. Those follow this plan and `docs/design.md`.
- The Expo Router and Next.js behaviour in KTD6, KTD7 and KTD8 was read in the installed source. Nothing was run.

### Risks and Dependencies

- The menu loads up to seven pages ahead. On 3G that competes with the job list, so U5 measures both together.
- The two experimental settings could change with a Next.js upgrade. Each is one line and can be removed on its own.

---

## Implementation Units

### U1. Menu rules, icons and texts

- **Goal:** Both apps can ask one place which menu to show and what is in it.
- **Requirements:** R1, R2, R3, R4, R5, R7, R9, R10. KTD1, KTD3.
- **Dependencies:** None.
- **Files:** `packages/shared/src/navigation.ts` (new), `packages/shared/src/navigation.test.ts` (new), `packages/shared/src/index.ts`, `packages/design-tokens/src/icons.ts` (new), `packages/design-tokens/src/index.ts`, `packages/i18n/src/en.json`.
- **Approach:**
  1. Pages of one side. Client: `/jobs`, `/post-job`, `/payments`. Worker: `/for-you`, `/browse`, `/applications`, `/earnings`, `/offerings`, `/certificates`, `/payout-account`. Everything else is shared.
  2. Match whole path segments, so that `/jobs` covers `/jobs/5` and not a longer word that starts the same.
  3. A small table says which item a page with an address of its own belongs to (R5).
  4. Text and icon names are plain keys, because `packages/shared` imports nothing from the other packages.
  5. New texts go under `nav`: the item labels as the boards write them, the name of the landmark, the skip link, the two switch links, and "Finding work" and "Hiring" for the side. Page titles keep their current texts.
- **Test scenarios:**
  - Worker-only account, nothing remembered, on `/bookings`: worker side.
  - Both types, worker remembered, on `/jobs/5/applicants`: client side. Covers AE1.
  - Both types, client remembered, on `/chats/9`: client side.
  - Client-only account on `/for-you`: client side. Covers AE2.
  - Worker remembered, but the account is now client only: client side.
  - `/jobs/5` and `/post-job` mark My jobs. `/settings`, `/applications` and `/offerings/3` mark Profile. `/payout-account` marks Earnings. `/report` marks nothing.
  - `/earnings` marks Earnings in the rail and sidebar, and Profile on a phone.
  - Phone tabs show on the seven tab screens and on `/earnings`, and not on `/jobs/5`, `/settings` or `/payments/7`.
  - Account checks in order: suspended wins over a missing role; then missing role, missing details, missing email, and none.
  - No menu on each page listed in R10, including `/bookings/5/payment`. A menu on `/bookings/5`.
  - `/profile` needs an account. `/help` has a menu and does not need one. `/verify-id` has no menu and needs one.
  - Every item has an icon and a text, and each side has five phone tabs.
- **Verification:** The rules answer every case above without importing React.

### U2. Web: account provider and `/`

- **Goal:** The web app loads the account once, knows the side, and `/` opens the first screen.
- **Requirements:** R6, R7, R9, R11, R14. KTD2, KTD9.
- **Dependencies:** U1.
- **Files:** `apps/web/src/me.tsx` (new), `apps/web/src/me.test.tsx` (new), `apps/web/src/signin/SignedIn.tsx`, `apps/web/src/signin/SignOutButton.tsx` (new), `apps/web/src/session.tsx`, `apps/web/src/Notifications.tsx`, `apps/web/app/layout.tsx`, `apps/web/src/PushDevices.test.tsx`.
- **Approach:**
  1. Move the poll out of `NotificationBell` into the provider, so that the menu and the bell share one count. Notifications asks for a fresh count after it marks rows as read.
  2. `SignedIn` keeps its checks and its error and suspended states. It swaps the button list for the move to the first screen. The error state keeps Try again, Help and Sign out.
  3. Sign out becomes one small component, used by the suspended and error states and by Settings. It ends on `/`.
- **Patterns to follow:** `apps/web/src/session.tsx` for a provider, `watchChat` for the poll.
- **Test scenarios:**
  - Two callers of `reload()` at the same time cause one request.
  - The account answers 401: signed out, and the remembered side is gone. Covers AE3.
  - Someone signs in over an ended session that was never signed out: nothing is remembered.
  - The account request of the first person answers after the second has signed in: the provider keeps the second person's account.
  - The account cannot be loaded: the next poll tries again.
  - The poll answers `account_suspended`: the account is loaded again. A network error changes nothing. Covers AE6.
  - The remembered client side is used before the account arrives, and corrected when the account turns out to be worker only.
  - `/` with a finished worker account opens `/for-you`; with a client account, `/jobs`; with both and client remembered, `/jobs`.
  - `/` right after role choice, with an old account without a role in the provider: goes to `/basic-details`, not back to `/choose-role`.
  - A suspended account sees one button, Sign out.
- **Verification:** `/` never shows the button list, and opening it makes one request for the account and one for the count.

### U3. Web: menu frame and three widths

- **Goal:** Signed-in web pages have the menu and start at the top.
- **Requirements:** R3, R4, R5, R6, R8, R10, R15, R16, R17, R18, R19. KTD4, KTD5, KTD6, KTD9.
- **Dependencies:** U1, U2.
- **Files:** `apps/web/src/AppShell.tsx` (new), `apps/web/src/AppShell.test.tsx` (new), `apps/web/src/app-shell.css` (new), `apps/web/src/Icon.tsx` (new), `apps/web/src/signin/ui.tsx`, `apps/web/app/layout.tsx`, `apps/web/next.config.ts`, and the page files under `apps/web/app/` that the menu opens.
- **Approach:**
  1. The frame sits inside `AccountDeletionGate` and wraps the connection notice and the page, so the offline banner stays above the page and not above the menu.
  2. Under 640 px the bar takes its own space at the bottom, so it never covers content. It is hidden on pages that have no tabs.
  3. The rail and the sidebar stay in view and scroll on their own when the window is low. Rail items keep their names for assistive technology, and show them on hover and on keyboard focus.
  4. From 1024 px the frame has a 260, a 640 and a remaining column, up to 1240 in total.
  5. The sidebar has the wordmark at the top. At the bottom are the person's initial, first name and side ("Finding work" or "Hiring"), and the switch link.
  6. Post a job turns into the existing secondary style when the page has a primary button of its own (`docs/design.md` section 8.3). CSS can see that, so no page has to say so. The button that My jobs hides at these widths (U4) does not count.
  7. The root layout gets a title pattern, and each page the menu opens gets its title from its existing text.
- **Patterns to follow:** `apps/web/src/signin/signin.css` for hover and focus, the CSS variables on `<html>` for sizes.
- **Execution note:** Prove KTD6 as soon as the menu links work, before the styling. In a production build, leave the page open for more than five minutes, which is how long Next.js keeps such pages without the setting. Then cut the connection and open an item that was not opened before.
- **Test scenarios:**
  - Worker on `/for-you`: one landmark named by its text, seven links, one marked as the current page.
  - Client on `/payments/7`: Payments is marked, and Post a job leads to `/post-job`. On `/post-job` itself the button is gone.
  - No menu when signed out, suspended, on `/verify-id` and on `/bookings/5/payment`; the page itself still renders.
  - A field on the page keeps its text when the menu appears after the account loads.
  - An unfinished account on `/bookings` goes to `/`. Covers AE4.
  - Signed out on `/profile`, also when it happened in another browser tab: goes to `/`. `/help` stays open, without a menu. Nothing moves while the session is still being read.
  - Both types: the switch link leads to the other side's first screen. One type: no switch link.
  - The skip link comes first and its target exists.
  - The two widths in the stylesheet equal `breakpoint.md` and `breakpoint.lg`.
- **Verification:** At 360, 768 and 1280 px the page is no wider than the window, in light and dark, and a short chat page starts at the top.

### U4. Web: tab screens, Profile and ways back

- **Goal:** Everything the old list offered is reachable, and no page is a dead end.
- **Requirements:** R6, R8, R12, R13, R16, R21, R22. KTD2.
- **Dependencies:** U2, U3.
- **Files:** `apps/web/src/MainTitle.tsx` (new); `ForYou.tsx`, `BrowseJobs.tsx`, `MyJobs.tsx`, `Bookings.tsx`, `Chats.tsx`, `MyProfile.tsx`, `MyApplications.tsx`, `Earnings.tsx`, `Payments.tsx`, `Notifications.tsx`, `Offerings.tsx`, `Certificates.tsx`, `PayoutAccount.tsx`, `VerifyId.tsx`, `Help.tsx`, `Settings.tsx`, `BasicDetails.tsx`, `RoleChoice.tsx`, `ChooseRole.tsx`, `EmailForm.tsx`, `signin/Phone.tsx`, `signin/Pin.tsx`, `PostJob.tsx`, `PaymentWaiting.tsx` and `WorkerProfile.tsx` in `apps/web/src/`; `add-phone/page.tsx` and `email/page.tsx` in `apps/web/app/`; `packages/i18n/src/en.json`; and the tests `WorkerProfile.test.tsx`, `BrowseJobs.test.tsx`, `PostJob.test.tsx`, `Offerings.test.tsx`, `Bookings.test.tsx`, `Accessibility.test.tsx`, `Notifications.test.tsx` in `apps/web/src/`.
- **Approach:**
  1. `MainTitle` puts one icon link beside the title: the bell on For you and My jobs, which hides from 640 px, and the gear on Profile. The other main screens keep `Title`.
  2. Profile starts with its rows, then the worker's public profile as it is today. Rows for a worker: Verify your ID, My applications, My categories, Earnings, Payout account. Someone who is both also gets Payments and receipts. A client gets Verify your ID. Everyone gets Help and, with both sides, the switch link. The rows replace today's links to My categories and Payout account at the end of that page. Its prompts and Edit details stay. Sign out goes above Delete account in Settings, and shows also while the settings load or cannot be loaded.
  3. For you gets the Verify your ID link (R21) and My jobs shows Post a job in every state (R22). Remove "Back to home" from For you, Browse, My jobs, Chats and Payments. The Back buttons inside a worker's public profile show only on the public page, not on Profile. My jobs hides its own Post a job button from 640 px, where the rail and the sidebar have one.
  4. Pages opened from Profile link back to it. Notifications links to the first screen of the side. Certificates links to My categories. Help links to `/` for someone who is signed out. The link hides from 640 px on pages that the rail and sidebar list.
  5. Add phone, and the email page when an action opened it, get a Back to the page before. The first step of Post a job gets one to My jobs. During sign-in and sign-up these forms stay as they are. "Back to settings" stays the label inside Settings only; elsewhere it is "Back".
  6. Role choice and basic details show Back, and return to Profile when saved, if the account was already complete. Role choice then starts with the roles the account has. Today it starts empty, so someone who adds a role there loses the other one, and with it that side's menu. During sign-up both pages behave as today.
  7. Bookings starts with the list of the current side for someone who is both. Its own switch stays. An opened booking sets the side to the person's role in it, so that Back leads to a list that has it.
  8. Payment waiting always shows View booking. Today it has no way out until the payment is confirmed or closed.
  9. Settings reloads the account after a role or details change.
  10. Two Help answers send people to "your home screen", one about verifying an ID and one about applying. Both name Profile instead.
- **Test scenarios:**
  - A client's Profile shows the first name, the gear and Help, and not "Only workers have a profile."
  - A worker's Profile shows its rows and the public profile. Verify your ID shows only at level 1 with the permission, there and on For you.
  - Someone who is both sees the same rows on either side, with Earnings and Payments and receipts among them.
  - Sign out in Settings ends on `/` with no menu. It is there also when the settings cannot be loaded.
  - My jobs shows Post a job while the list loads and after it failed. For a client who cannot post yet, only Verify your ID is filled.
  - Both types on the client side: Bookings opens the client list. After they open a booking in which they are the worker, it opens the worker list.
  - Payment waiting shows View booking while it waits and after it times out.
  - Role choice opened by a client with a finished account has client chosen already.
  - Add phone opened while hiring shows Back. The same form during sign-in shows none.
  - Details saved from Profile return to `/profile`; saved during sign-up, to `/`.
  - Marking all notifications as read clears the count in the menu.
- **Verification:** Every destination of the old list is reachable in at most two steps at every width. Someone who is both takes the switch first for pages that only the other side has.

### U5. Web: job list speed test

- **Goal:** The 3G measurement works without the button list and still passes.
- **Requirements:** R20.
- **Dependencies:** U4.
- **Files:** `scripts/measure-job-list.mjs`, `apps/api/src/jobs/job-list-perf.fixture.ts`, `docs/job-list-performance.md`.
- **Approach:**
  1. Give the two accounts of the test API an email address. Without one they count as unfinished since #306, and never get a menu.
  2. Start on `/profile` and time from the click on the menu link to the first visible job. Slow the connection down before the page loads, not just before the click as today: the menu loads pages ahead, so the old order would show a better time than a 3G phone gets.
  3. Add three runs that start on `/` as the worker, because workers now land on For you. Time them from the account request to the first visible job. The download of the app itself stays a separate measurement, as the document says.
  4. Replace the numbers in the document with the new run.
- **Test expectation:** none -- the script is itself the measurement.
- **Verification:** Every run shows a job within 3 seconds. If not, load ahead fewer pages before changing anything else, and tell the owner what R19 loses by it.

### U6. Mobile: account provider and `/`

- **Goal:** The mobile app has the same account, side and count, and `/` hands over to the first screen.
- **Requirements:** R6, R7, R9, R11, R14. KTD2, KTD8, KTD9.
- **Dependencies:** U1.
- **Files:** `apps/mobile/src/me.tsx` (new), `apps/mobile/Me.test.tsx` (new), `apps/mobile/src/signin/SignedIn.tsx`, `apps/mobile/src/signin/SignOutButton.tsx` (new), `apps/mobile/src/signin/Pin.tsx`, `apps/mobile/src/session.tsx`, `apps/mobile/src/Notifications.tsx`, `apps/mobile/src/usePushNavigation.ts`, `apps/mobile/app/_layout.tsx`.
- **Approach:**
  1. The provider wraps the navigator, so it resets when the token changes and is never remounted. Remounting it would throw away the stack.
  2. Its poll follows the app state only. `useChatVisible` needs a focused screen and cannot run above the navigator.
  3. A notification that starts the app waits until `/` has opened the first screen, then opens its page on top of the tabs. It waits for the session today already. One for a suspended or unfinished account opens nothing.
  4. One check in the root layout applies KTD9 to every page, also to those on top of the tabs. It sits inside `AccountDeletionGate`, which already wraps each page, so a deletion that is running keeps its screen. It clears the stack before it opens `/`, so that nothing private stays behind it.
  5. Sign-out can fail while offline. The button keeps today's "Signing out…" and error texts, and moves to `/` only after it worked.
- **Patterns to follow:** `apps/mobile/src/Applicants.tsx` for a remembered choice in SecureStore.
- **Test scenarios:** Those of U2, and:
  - A notification about a booking starts the app: nothing opens while `/` waits for the account. Then the booking opens on top of the first screen.
  - The account is suspended while a booking is open on top of the tabs: the suspended screen shows, and Back does not lead to the booking. The same goes for Welcome when the session ends. Covers AE6.
  - Sign-out fails: the error shows and the person stays where they are.
  - The app goes to the background: the poll stops. It runs at once when the app returns.
- **Verification:** After sign-in there is no sign-in page behind the first screen.

### U7. Mobile: tab bar and one stack

- **Goal:** The mobile app has the tab bar, and only one set of tabs.
- **Requirements:** R1, R2, R5, R8, R10, R18. KTD7, KTD8.
- **Dependencies:** U6.
- **Files:** `apps/mobile/app/(tabs)/_layout.tsx` (new); `for-you.tsx`, `browse.tsx`, `profile.tsx`, `earnings.tsx`, `jobs/index.tsx`, `bookings/index.tsx`, `chats/index.tsx` and `payments/index.tsx` in `apps/mobile/app/`, all moved into `apps/mobile/app/(tabs)/`; `apps/mobile/src/TabBar.tsx` (new), `apps/mobile/TabBar.test.tsx` (new), `apps/mobile/src/Icon.tsx` (new); `AccountDeletionGate.tsx`, `ApplyToJob.tsx`, `BrowseJobDetail.tsx`, `ChatThread.tsx`, `Earnings.tsx`, `MyApplications.tsx`, `MyJobs.tsx`, `PaymentWaiting.tsx`, `Payments.tsx` and `components/ScreenState.tsx` in `apps/mobile/src/`; `apps/mobile/app/post-job.tsx`; `.claude/rules/mobile.md`.
- **Approach:**
  1. Each tab gets its own safe-area frame. Otherwise the space for the phone's home bar is added twice, by the tab bar and by the page.
  2. The bar grows with the system font size, and each label stays on one line.
  3. Change every jump from a stacked page to a main screen as KTD8 says. The files above hold all of them. `NotAllowedState` in `ScreenState.tsx` makes the jump for the review, cancellation and dispute pages. It uses `dismissTo` for main screens only and keeps `push` for the rest. Links from one tab screen to another stay as they are, because the tab navigator treats them as a change of tab.
  4. Add KTD8 to `.claude/rules/mobile.md` as one line, because nothing else would stop a later `push`.
- **Execution note:** Build the group with its eight screens first. Then prove four things in the iOS Simulator and an Android emulator before the rest. `/` leads to one set of tabs. A second visit to `/` returns to it. The bottom space is right on a phone with a home bar. The keyboard covers the bar on Browse.
- **Test scenarios:**
  - Each side has its five tabs. Eight routes exist in both cases.
  - Earnings is open: the bar shows, Profile is marked, and Back opens Profile.
  - The open tab is reported as selected, and pressing another one opens it.
  - No tab bar while the side is unknown.
  - A closed review opened from a notification: View bookings returns to the tabs and adds no page.
  - An application was sent: Back to Browse returns to the tabs and adds no page.
- **Verification:** From any page, View bookings and then the system back button never shows a second tab bar.

### U8. Mobile: tab screens, Profile and ways back

- **Goal:** The mobile app matches U4.
- **Requirements:** R6, R8, R12, R13, R21, R22. KTD2, KTD8.
- **Dependencies:** U7.
- **Files:** `apps/mobile/src/MainTitle.tsx` (new); `ForYou.tsx`, `BrowseJobs.tsx`, `MyJobs.tsx`, `Bookings.tsx`, `Chats.tsx`, `MyProfile.tsx`, `MyApplications.tsx`, `Earnings.tsx`, `Payments.tsx`, `Notifications.tsx`, `Offerings.tsx`, `Certificates.tsx`, `PayoutAccount.tsx`, `VerifyId.tsx`, `BasicDetails.tsx`, `RoleChoice.tsx`, `EmailForm.tsx`, `signin/Phone.tsx`, `signin/Pin.tsx`, `PostJob.tsx`, `Applicants.tsx`, `ConfirmHire.tsx`, `PaymentWaiting.tsx` and `WorkerProfile.tsx` in `apps/mobile/src/`; `account.tsx`, `help.tsx`, `settings.tsx`, `basic-details.tsx`, `choose-role.tsx`, `add-phone.tsx` and `email.tsx` in `apps/mobile/app/`; and the tests `Bookings.test.tsx`, `Payments.test.tsx`, `PrerequisiteRecovery.test.tsx` and `Settings.test.tsx` in `apps/mobile/`.
- **Approach:** As U4, with these differences:
  1. The title sits inside the scrolling list on most tab screens, so `MainTitle` takes its place there.
  2. Profile also gets a row for Account, which holds the test notification. The links to Settings and Help there go, because Profile has both.
  3. Pages on top use one shared Back that follows KTD8. Applicants, Shortlist and Confirm hire use it too. Their Back adds another copy of the parent page today.
  4. Saving a category and leaving Certificates return to the My categories page that is already on the stack.
  5. Bookings stays mounted, so its list follows the side when it changes.
- **Test scenarios:** Those of U4 that apply, and:
  - Profile, My categories, one category, then Back twice: Profile with its tabs. Covers AE5.
  - My categories, edit one, save, then Back: Profile.
  - Payments, then a receipt, then Back: Payments with its tabs.
  - Confirm hire, then Back three times: My jobs, and no page appears twice.
  - Back on a page opened from a link with nothing behind it: `/`.
  - The side changes while Bookings is mounted: the list changes with it.
- **Verification:** The same walk-through steps as U4 pass on iOS and Android.

### U9. Documents

- **Goal:** The documents describe the menu once and nothing still sends people to the old list.
- **Requirements:** All.
- **Dependencies:** U5, U8.
- **Files:** `docs/screens.md`, `docs/decisions.md`, `docs/design.md`, `docs/repo-map.md`, `docs/permissions.md`, `RELEASES.md`.
- **Approach:**
  1. `docs/screens.md` gets the menu items per side and the pages without a menu. Its rows that say "from signed-in home" name the menu or Profile.
  2. In `docs/decisions.md`, the line on recommended jobs (#122) says that they are the worker's first screen. Change the line on the three widths in place, and add the choices in Key Decisions with their reason and issue number.
  3. `docs/design.md` section 8.3 links to the item list and does not repeat it.
  4. `docs/repo-map.md` gets the moved mobile routes and the new files.
  5. `docs/permissions.md` says in its S-07 paragraph that a suspended person can still read the notification list. The API refuses it, and both apps now rely on that (KTD9). Correct the sentence.
  6. `RELEASES.md` gets one plain line under What's new.
- **Test expectation:** none -- documents only.
- **Verification:** A search for "signed-in home", "home screen" and "Back to home" in `docs/`, `apps/` and `packages/` finds nothing that still describes the old list.

---

## Verification Contract

| Check | How | Proves |
| --- | --- | --- |
| Menu rules | `pnpm test packages/shared/src/navigation.test.ts` | U1 |
| Web units | `pnpm test apps/web/src/me.test.tsx`, `AppShell.test.tsx` and the changed page tests | U2, U3, U4 |
| Mobile units | `pnpm test apps/mobile/Me.test.tsx`, `TabBar.test.tsx` and the changed page tests | U6, U7, U8 |
| Whole repo, once at the end | `pnpm test`, `pnpm typecheck`, `pnpm lint` | All |
| Speed | The procedure in `docs/job-list-performance.md` | R20 |
| Web walk-through | Browser at 360, 768 and 1280 px, light and dark, clean session, as a client, a worker and someone who is both. Next to the boards | R1 to R18, R21, R22 |
| Web offline | A production build, because pages load ahead only there. Wait ten minutes, cut the connection, open each menu item. Then open a booking that was not opened before: the page stays, and the booking opens once the connection is back | R19, AE7 |
| Mobile walk-through | iOS Simulator and Android emulator, light and dark, largest system font once. Next to the boards | R1 to R19, R21, R22 |
| Access | Keyboard only on the web; the accessibility tree of the browser and of the simulator | R18 |

Each walk-through also covers a cold start, a suspended account, an unfinished sign-up, sign-out from Settings, a notification that opens the other side's page, and the return from checkout. On mobile it adds a sign-out without a connection, and a cold start from a notification: after View bookings, Android's back button leads to the first screen, and a second press leaves the app. The accessibility tree shows names, roles and the current item. It does not replace listening with a real screen reader, and the pull request says so.

---

## Definition of Done

- R1 to R22 hold in each app they apply to, and every Acceptance Example was walked through.
- The four criteria of issue 361 are ticked with a screenshot or a result behind each one.
- The pull request shows the screens next to the boards, and names each default that has no board.
- No unused code is left: the button list, its texts, the old "Back to home" props, and anything from an attempt that was dropped.
- The documents in U9 are in the same pull request, and so is this plan.
- Continuous integration is green and Codex has reviewed the pull request.

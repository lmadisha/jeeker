# Jeeker design guide

Jeeker is a mobile app where young people win one-time jobs on the strength of
their profile. This file sets the visual approach, the colour palette, the
tokens and the component rules for the mobile app (React Native), the web app
and the admin console. Light mode is white and blue. Dark mode is black and blue.

As of 2026-11-15 the token values live in one place,
`packages/design-tokens/src/tokens.ts`. This file explains them. The
frontmatter of `DESIGN.md` mirrors them for design tools. The live component
sheet is linked from `docs/design/coverage.md`.

Every colour pair is checked against WCAG 2.2 AA by
`packages/design-tokens/src/contrast.check.ts`. See section 2.5.

---

Transactional emails use the light semantic colour roles for readable HTML in email clients. The plain-text part includes the same message and destination.

## 1. Design approach

### 1.1 The idea: the work is the colour

The interface uses three colours only: white, black and one blue. Every other
colour on screen comes from workers' photos and clips. A DJ's lights, a clean
kitchen, a pool party: that is the colour palette, and it changes with every
profile. The interface stays quiet so the work stands out.

This is what separates Jeeker from other blue-and-white job apps, which fill
the screen with tinted cards and illustrations and leave the people small.

### 1.2 Principles

| Principle | What it means in practice |
| --- | --- |
| The profile is the CV | Media is large and edge to edge. Text about a person is short. |
| Blue means "you can act" | Blue is used for buttons, links, selection and focus. It is never decoration. |
| One bold moment | Two screens go fully blue: "You're hired" and "You've been paid". Nothing else does. |
| Lists, not stacks of cards | Rows run edge to edge with hairline dividers. Cards are for the swipe deck and for media only. |
| Thumb first | The main action sits at the bottom of the screen as one full-width button. |
| Money is always legible | Price, fee and total are shown as three plain lines before any payment. |
| Honest AI | An AI suggestion is labelled as a suggestion and always shows its reason. |
| Fast on a cheap phone | No blur, few shadows, small images first. See section 10. |

### 1.3 What to avoid

- Gradients, glows and glass effects.
- A coloured or tinted card behind every item.
- Illustrations of generic people. Use real work or plain type.
- Text in all capitals, and labels above headings.
- More than one primary button on a screen.
- Status badges and coloured pill labels. Status is a line of text (section 8.2).
- Stat tiles, progress rings and dashboards of numbers.
- The browser's or the phone's default form controls. Every control is drawn
  by Jeeker (section 8.4).

---

## 2. Colour

### 2.1 Core palette

| Name | Hex | Role |
| --- | --- | --- |
| White | `#FFFFFF` | Light mode background |
| Black | `#000000` | Dark mode background. True black, which also saves battery on OLED screens |
| Jeeker Blue | `#2B3BF5` | The brand colour and the action colour in light mode |
| Jeeker Blue (dark mode) | `#4A5CFF` | The same blue, lifted so it stays visible on black |
| Ink | `#08090D` | Text in light mode |
| Mist | `#F5F6FA` | Text in dark mode, and the quiet background in light mode |

Jeeker Blue is an ultramarine that leans slightly violet. It is deliberately
more saturated than the corporate blues used by career sites.

### 2.2 Blue scale

| Token | Hex | Typical use |
| --- | --- | --- |
| `blue.50` | `#EEF1FF` | Tinted background in light mode |
| `blue.100` | `#DEE4FF` | Pressed state of a tinted background |
| `blue.200` | `#BDC9FF` | Text on a tinted background in dark mode |
| `blue.300` | `#94A6FF` | Links and blue text in dark mode |
| `blue.400` | `#6B80FF` | Focus ring |
| `blue.500` | `#4A5CFF` | Button fill in dark mode |
| `blue.600` | `#2B3BF5` | Button fill, links and blue text in light mode |
| `blue.700` | `#1F2BCC` | Pressed button in light mode |
| `blue.800` | `#1A249E` | Reserved |
| `blue.900` | `#151D75` | Reserved |
| `blue.950` | `#0B1045` | Tinted background in dark mode |

### 2.3 Neutral scale

The greys carry a small amount of blue so they sit well beside the brand colour.

| Token | Hex | | Token | Hex |
| --- | --- | --- | --- | --- |
| `neutral.0` | `#FFFFFF` | | `neutral.500` | `#6A7186` |
| `neutral.50` | `#F5F6FA` | | `neutral.600` | `#4B5165` |
| `neutral.100` | `#ECEEF4` | | `neutral.700` | `#353A4A` |
| `neutral.200` | `#DDE0EA` | | `neutral.800` | `#1E212C` |
| `neutral.300` | `#C2C7D4` | | `neutral.900` | `#111319` |
| `neutral.400` | `#969DB0` | | `neutral.950` | `#08090D` |
| | | | `neutral.1000` | `#000000` |

### 2.4 Semantic tokens

Components use these names, never the raw scales. Switching mode swaps the
values and nothing else.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `canvas` | `#FFFFFF` | `#000000` | The screen |
| `surface` | `#F5F6FA` | `#111319` | Quiet sections, skeletons, hover rows, disabled fills |
| `elevated` | `#FFFFFF` | `#1E212C` | Swipe cards, sheets, menus, popovers |
| `text` | `#08090D` | `#F5F6FA` | Main text |
| `textSecondary` | `#4B5165` | `#A9AFBF` | Supporting text |
| `textTertiary` | `#6A7186` | `#8A91A5` | Hints and timestamps, on `canvas` only |
| `border` | `#ECEEF4` | `#1E212C` | Hairline between rows |
| `borderStrong` | `#DDE0EA` | `#353A4A` | Card, chip and popover outlines |
| `interactiveBoundary` | `#6A7186` | `#6A7186` | Input, checkbox and secondary button outlines |
| `action` | `#2B3BF5` | `#4A5CFF` | Primary button, selected chip, blue moments |
| `actionHover` | `#2432DB` | `#3D4EF7` | Hovered primary button (web) |
| `actionPressed` | `#1F2BCC` | `#2B3BF5` | Pressed primary button |
| `onAction` | `#FFFFFF` | `#FFFFFF` | Text on a blue fill |
| `link` | `#2B3BF5` | `#94A6FF` | Links, text buttons, selected tab, the spark icon |
| `focus` | `#6B80FF` | `#94A6FF` | 2 dp ring around a focused control |
| `selected` | `#EEF1FF` | `#0B1045` | Selected menu row, initials avatar |
| `onSelected` | `#1F2BCC` | `#BDC9FF` | Text on `selected` |
| `success` | `#0B7A3C` | `#3DD68C` | Paid, approved |
| `successSurface` | `#E7F6ED` | `#06281A` | Banner behind success text |
| `warning` | `#9A5700` | `#FFB84D` | Awaiting payment, in review |
| `warningSurface` | `#FFF3DE` | `#2E1D00` | Banner behind warning text |
| `error` | `#C92222` | `#FF7A70` | Disputes, errors |
| `errorSurface` | `#FDECEC` | `#330D0D` | Banner behind error text |
| `errorFill` | `#C92222` | `#D42A2A` | Destructive button |
| `clear` | `transparent` | `transparent` | Unfilled controls and invisible placeholders |
| `scrim` | `rgba(8, 9, 13, 0.5)` | `rgba(0, 0, 0, 0.6)` | Behind a sheet or dialog |
| `googleFill` | `#FFFFFF` | `#131314` | Continue with Google only. The values are Google's |
| `googleStroke` | `#747775` | `#8E918F` | Continue with Google only. The values are Google's |
| `googleText` | `#1F1F1F` | `#E3E3E3` | Continue with Google only. The values are Google's |

The role names come from the earlier `DESIGN.md`; the values come from this
guide. The old dotted names (`bg.canvas`, `brand.fill`, `danger.text`) are
retired.

Green, amber and red appear only as status text with an icon, or as an inline
banner. They are never used for layout, decoration or badges.

### 2.5 Contrast, checked

Body text needs 4.5:1. Large text and the edges of controls need 3:1.

The contrast check runs in `pnpm test`. To run it on its own:

```
node --experimental-strip-types packages/design-tokens/src/contrast.check.ts
```

As of 2026-12-13 the check covers 31 pairs per theme, including the focus
ring against selected rows and the switch against its surroundings. Add a
contrast check when introducing a new text and surface pairing.

Two limits to respect:

- `textTertiary` is for `canvas` only. On `surface` or `elevated` use
  `textSecondary`.
- In dark mode, never put `blue.600` or darker on black as text. It falls
  to 3.05 and below. Use `link`.

### 2.6 Dark mode rules

- The background is true black. `surface` steps up to `#111319` and
  `elevated` to `#1E212C`. Depth comes from these steps, not from shadows.
- Text is `#F5F6FA`, not pure white, to reduce glare on black.
- Mobile, web and admin follow the device or browser colour preference automatically.
- Photos are not dimmed. They are the colour.

---

## 3. Typography

### 3.1 Typefaces

| Role | Typeface | Why |
| --- | --- | --- |
| Display | Bricolage Grotesque, weights 600 and 700 | Expressive and a little irregular, so headlines and prices have character. Free under the SIL Open Font License |
| Text | The system font: Roboto on Android, San Francisco on iOS | Nothing to download, renders well at small sizes, and feels native |

Only two weights of one custom family ship with the app, which keeps the
download small. The files and their license are in
`packages/design-tokens/fonts`. The phone app holds one TTF for each weight.
Web and console load WOFF2 files from our own address, never from a font
service: about 26 kB for each weight, and 10 kB more only for a letter of Latin
Extended. Until they arrive, text shows in Arial or Roboto, scaled to the same
width, so the page does not jump. If they never arrive, it stays that way.

The WOFF2 files are cut from the TTF files, so web and phone draw the same
letters. The ready web files on npm are a narrower cut and do not match the
boards. After a change of a TTF file, make them again with
[fontTools](https://github.com/fonttools/fonttools) (needs its `brotli` module),
once for each weight. This is the Latin file:

```
pyftsubset BricolageGrotesque-600.ttf --output-file=bricolage-grotesque-latin-600.woff2 \
  --flavor=woff2 --layout-features='*' --name-IDs='*' --name-languages='*' --notdef-outline \
  --unicodes=U+0-FF,U+131,U+152-153,U+2BB-2BC,U+2C6,U+2DA,U+2DC,U+304,U+308,U+329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD
```

The Latin Extended file takes `--unicodes=U+100-2BA,U+2BD-2C5,U+2C7-2CC,U+2CE-2D7,U+2DD-2FF,U+304,U+308,U+329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF`.
The options keep the figures of equal width and the license notice inside each
file.

Bricolage Grotesque covers Latin and most of Latin Extended. A missing letter
shows in the system font. As of 2026-12-27 it has every letter of English,
Afrikaans (except the old ŉ), Sepedi and Setswana. For Tshivenda, ḓ, ḽ, ṅ, ṋ and
ṱ are missing. Test this before adding a new language.

### 3.2 Type scale

Sizes are in scalable points, so they follow the phone's text-size setting.

| Token | Typeface | Size / line height | Weight | Letter spacing | Use |
| --- | --- | --- | --- | --- | --- |
| `hero` | Display | 48 / 52 | 700 | -1 | Web only, 1024 and wider: the Welcome headline |
| `display` | Display | 34 / 38 | 700 | -0.5 | Blue moments, the total on Confirm hire |
| `title1` | Display | 28 / 32 | 700 | -0.4 | Screen titles |
| `title2` | Display | 22 / 28 | 600 | -0.2 | Job title, section titles |
| `title3` | Display | 18 / 24 | 600 | 0 | Names, row titles, prices in lists |
| `bodyLg` | Text | 16 / 24 | 400 | 0 | Descriptions, chat |
| `body` | Text | 14 / 20 | 400 | 0 | Supporting text |
| `label` | Text | 14 / 20 | 600 | 0 | Field labels, chips, tabs |
| `button` | Text | 16 / 20 | 600 | 0 | Buttons |
| `caption` | Text | 12 / 16 | 400 | 0.1 | Timestamps, hints |

### 3.3 Rules

- Sentence case everywhere. No text in all capitals.
- Left aligned. Centre only the two blue moments and empty states.
- A price is always in the display face: `R1,150`.
- Columns of amounts (receipts, earnings) use the text face with tabular figures so digits line up. Prices in lists have tabular figures too.
- Text scales with the phone's setting up to 1.5 times for text and 1.2 times for display sizes.
- Never set text below 12.

---

## 4. Space and layout

### 4.1 Spacing scale

A 4-point grid. Use only these values.

| Token | Value | | Token | Value |
| --- | --- | --- | --- | --- |
| `space.1` | 4 | | `space.6` | 24 |
| `space.2` | 8 | | `space.8` | 32 |
| `space.3` | 12 | | `space.10` | 40 |
| `space.4` | 16 | | `space.12` | 48 |
| `space.5` | 20 | | `space.16` | 64 |

### 4.2 Layout rules

- Screen margin: 20. Media ignores the margin and runs edge to edge.
- Space between sections: 32. Space inside a row: 12 or 16.
- Every tappable thing is at least 48 by 48, even if it looks smaller.
- The primary action sits in a bar fixed to the bottom, above the safe area.
- On a phone, the field in use and the button that sends it stay above the keyboard, also under the offline banner (#370, #439).
- One column. No side-by-side forms on a phone.

Web uses the same rows and components in a three-column social layout:

| Width | Layout |
| --- | --- |
| Under 640 | The phone layout: one column, bottom tabs |
| 640 to 1023 | A 72 icon rail on the left, one content column |
| 1024 and wider | A 260 sidebar (wordmark, labelled nav, the one blue button, the signed-in person), a feed column of at most 640 with hairline sides, and a 340 context column for search, filters or a summary |

- Columns are divided by hairlines on a white (or black) page. No grey panels, no shadows.
- The context column holds the price and the one primary button. On narrower screens the price is in the content, and the bottom action bar holds only the button.
- Forms stay at 680 wide at most. The whole layout stops growing at 1240.

### 4.3 Layout sketches

A job row in a list. No card, only a hairline below.

```
| DJ for a 21st birthday                          R1,500 |
| Sat 14 Nov, 19:00 · 4 km · Rosebank                    |
| [spark] Fits you: 12 DJ jobs done, rated 4.9           |
|--------------------------------------------------------|
```

An applicant as a swipe card. The media fills the card and the facts sit below.

```
+------------------------------------------+
|                                          |
|          photo or clip, 4:5              |
|                                          |
|  (ID verified)                           |
+------------------------------------------+
| Thabo M.                    4.9  12 jobs |
| [spark] Closest to you and free that day |
+------------------------------------------+
   [ Skip ]                    [ Shortlist ]
```

The same applicant in the compact list.

```
| (photo) Thabo M.   4.9   12 jobs   3 km   [Shortlist] |
|         Closest to you and free that day              |
|-------------------------------------------------------|
```

Confirm hire. Three plain lines, then one button that says the amount.

```
| Job price                               R1,000 |
| Jeeker fee (15%)                          R150 |
|------------------------------------------------|
| You pay                                 R1,150 |

[              Pay R1,150               ]
```

---

## 5. Shape, borders and depth

### 5.1 Corner radius by role

Radius depends on what the thing is. It is not one value applied everywhere.

| Token | Value | Used on |
| --- | --- | --- |
| `radius.none` | 0 | List rows, full-width media |
| `radius.sm` | 8 | Thumbnails, small badges with text |
| `radius.md` | 14 | Input fields, toasts |
| `radius.lg` | 20 | Swipe cards, media inside a profile |
| `radius.xl` | 28 | Top corners of sheets |
| `radius.full` | 999 | Buttons, chips, avatars |

### 5.2 Borders

- Dividers: 1 dp, `border`.
- Card outlines: 1 dp, `borderStrong`.
- Inputs: 1 dp `interactiveBoundary`, becoming 2 dp `action` when focused.

### 5.3 Depth

| Level | Light mode | Dark mode | Used on |
| --- | --- | --- | --- |
| 0 | None | None | Everything by default |
| 1 | `0 8 24 rgba(8, 9, 13, 0.12)` | No shadow. `elevated` | Sheets, menus, toasts |
| 2 | `0 12 32 rgba(8, 9, 13, 0.16)` | No shadow. `borderStrong` outline | A swipe card while it is dragged |

At most one shadowed element is on screen at a time.

---

## 6. Motion

Motion usually answers what the user just did. The blue moment and the
startup mark also move on their own.

| Token | Duration | Use |
| --- | --- | --- |
| `motion.press` | 80 ms | A button scales to 0.97 while pressed |
| `motion.fast` | 150 ms | Chips, toggles, tab changes |
| `motion.base` | 220 ms | Sheets, screen transitions |
| `motion.slow` | 320 ms | The blue moment |
| `motion.startup` | 1,280 ms | One startup mark cycle |

- Easing in: `cubic-bezier(0.2, 0, 0, 1)`. Easing out: `cubic-bezier(0.4, 0, 1, 1)`.
- The swipe card follows the finger with a spring. Starting values: stiffness 180,
  damping 18. It tilts by up to 8 degrees, and "Skip" or "Shortlist" fades in
  as it moves.
- A skipped card can be brought back with an undo toast for 5 seconds.
- **The blue moment.** When a hire is funded or a payout lands, the screen fills
  with `action` from the button outward, and the headline appears in `display`
  white text. It lasts under one second and is the only full-colour screen in the app.
- Animate only position, scale and opacity. Never animate blur, shadow or layout size.
- When reduced motion is on, show the still startup mark. Replace other
  movement with a 150 ms fade.

---

## 7. Icons and images

- One outline icon set, such as Lucide or Phosphor. 24 dp, 1.75 stroke, drawn in
  `text` or `link`.
- A filled icon means "selected", for example the current tab.
- The spark icon is reserved for AI suggestions and is used nowhere else.
- Photos and clips use a 4:5 ratio in the swipe deck and profile, and 1:1 for thumbnails.
- A thumbnail loads first, then the full image. A clip shows a still until tapped.
- Empty states use a short line of type and a button, not an illustration.
- An avatar without a photo shows the person's initials on `selected`.

---

## 8. Components

### 8.1 Buttons

| Variant | Fill | Text | Use |
| --- | --- | --- | --- |
| Primary | `action` | `onAction` | The one main action on a screen |
| Secondary | None, 1 dp `interactiveBoundary` | `text` | The alternative action |
| Text | None | `link` | Low-emphasis actions |
| Destructive | `errorFill` | `onAction` | Cancel booking, delete account |

Heights: 56 for the bottom action bar, 48 standard, 36 compact with a 48 touch
area. Shape: `radius.full`. On web, hover uses `actionHover` (primary) or
`surface` (secondary). A disabled button uses a `surface` fill with
`textSecondary`; it is not faded with opacity, so the label stays readable. A
loading button keeps its width and shows a spinner in place of its label.

A button says exactly what happens: "Pay R1,150", "Mark job done", "Apply".
Never "Submit" or "Continue" when a more exact word exists.

### 8.2 Status text

There are no status badges. As of 2026-11-15 a status is a line of text in the
row's metadata, the way a social feed shows it: "Open · 6 applicants". Colour
and an icon are added only when the state needs the user's attention, so
colour is never the only signal.

| State | Text | Style |
| --- | --- | --- |
| Job open | Open | `textSecondary`, in the metadata line |
| Job in review | In review | `warning` with a clock icon, `label` weight |
| Job filled | Filled | `textSecondary` |
| Booking awaiting payment | Awaiting payment | `warning` with a clock icon, `label` weight |
| Booking funded | Booked · payment held | `textSecondary` |
| Booking marked done | Marked done | `textSecondary` |
| Booking completed | Paid | `success` with a check icon, `label` weight |
| Booking disputed | Disputed · payout frozen | `error` with an alert icon, `label` weight |
| Booking refunded or cancelled | Refunded, Cancelled | `textSecondary` |

Lists that group by state (My jobs, My bookings) use tabs, so a row rarely
needs to repeat its state.

### 8.3 Other components

| Component | Rules |
| --- | --- |
| List row | Minimum height 64, no background, hairline below, the whole row is tappable. On web it takes a `surface` fill on hover |
| Chip | A filter you can tap. Height 36 in a 48 touch area, `radius.full`, 1 dp `borderStrong`. Selected: `action` fill, `onAction` label and a check icon. A fact about a job or person is plain text, never a chip |
| Tabs | Text labels, 52 high. The selected tab is `text` with a 3 dp `action` underline |
| AI reason | Spark icon in `link` plus one sentence in `body`, `textSecondary`. One line on a row, cut off with "…" when it is longer. Enlarged text wraps instead |
| ID verified | A small check icon in `link` after the name, plus the words "ID verified" on the profile |
| Rating | One star icon, the number and the job count: "4.9 · 12 jobs". No row of five stars in lists |
| Price block | Three lines as in section 4.3. The total uses `title2`, or `display` on Confirm hire |
| Bottom tabs | Five at most, height 64, icon plus label. Selected tab uses `link` and a filled icon. The label grows 1.2 times at most, so that all five fit. On Android the tabs give way to the keyboard, on the iPhone it covers them. [Items](screens.md#menu-361) |
| Web sidebar | Rows 52 high, `radius.full` hover area, icon plus 18 label. Selected is bold with a filled icon. The client's "Post a job" button is filled only on screens with no other primary action; otherwise it is the secondary style. [Items](screens.md#menu-361) |
| Sheet | Slides up from the bottom, `radius.xl` top corners, a grab handle, `elevated`, `scrim` behind |
| Popover and menu | Web only. `elevated`, `radius.md` (menus) or `radius.lg` (calendar), 1 dp `borderStrong`, the one shadow |
| Toast | Bottom of the screen above the tab bar, `text` fill with `canvas` text, one line, optional "Undo" |
| Banner | Full width, inline. Offline: `surface`. Error: `errorSurface` with `error` text and a "Try again" button |
| Skeleton | Labelled, static blocks that use `surface` and `borderStrong` in the shape of the content |

### Offline content (#149)

Keep the last loaded list or read view visible without a connection. Place
the compact “You’re offline.” status banner above the screen and announce it to
assistive technology. Use the existing offline state and retry when there is no
saved content. Disable actions that require a live connection and show “Reconnect to use this action.”
beside each control. Keep navigation and read retries available. The
[offline content decision](archive/business-decisions.md#2026-12-14--offline-content-149)
describes which device snapshots are eligible.

### Queued actions (#148)

Show a waiting status for an offline application or worker completion. In a
chat, show the text in a waiting bubble and keep the composer available for
another message. Replace the waiting status with the server-confirmed result
when the device can send the action. When the server refuses a queued action,
place its explanation and a Dismiss button above the current screen.

### 8.4 Controls drawn by Jeeker

No control uses the browser's or the phone's default look. Each one is a real
input underneath (so keyboards and screen readers work) with Jeeker's drawing
on top. The live versions are on the design system canvas.

| Control | Rules |
| --- | --- |
| Text field | Height 56, `radius.md`, 1 dp `interactiveBoundary`, transparent fill, label above in `label`, hint below in `textSecondary`. Focus: 2 dp `action`. Error: 2 dp `error` and a message with an icon. Disabled: `surface` fill |
| Phone field | A searchable country-code select defaults to +27. A `borderStrong` divider separates the dial code from the as-you-type national number. The list shows country names and dial codes. |
| One-time PIN | Six cells, 48 by 56, `radius.md`, the digit in `title2`. Focus moves on as you type |
| Search | A text field at height 48 with `radius.full`, a search icon and a clear button |
| Money field | A text field with an "R" prefix. The amount is in the display face |
| Long text | Minimum height 128, a character count, and the AI line when a draft was suggested |
| Select | A field that opens Jeeker's own menu: a popover on web, a sheet on a phone. Rows 48 high; the chosen row is `selected` with a check |
| Date picker | A field that opens a calendar: popover on web, sheet on a phone. Monday first. Day cells are 44 circles. Today: 1 dp `interactiveBoundary` ring. Chosen: `action` fill. Past days: `textTertiary`, struck through, not tappable. Previous month is disabled when it is the current month. The sheet's button says the date: "Set Sat 14 Nov". A birth date on web asks for the year first, in a list with a search field, then the month, then the day. Only the day sets the date, shown as "14 March 2004" |
| Time picker | A field that opens a list of half-hour slots on a 24-hour clock, scrolled to the chosen one |
| Checkbox | 24, `radius.sm`, 1.5 dp `interactiveBoundary`. Checked: `action` fill with a white tick |
| Radio | 24 circle. Checked: a 7 dp `action` ring |
| Switch | 52 by 32 pill. Off: outlined with a grey thumb. On: `action` fill with a white thumb |
| Segmented control | A `surface` pill holding 40-high options. The chosen option is `canvas` with a `borderStrong` outline |
| Stepper | Two 48 round secondary buttons around a number in `title2` |
| Slider | A 4 dp track, `action` up to the thumb, a 28 thumb with a 2 dp `action` outline |
| Star rating | Five 48 targets, filled in `action`. Used only on Leave a review |

---

## 9. Words

- Plain, direct and friendly. Write the way a helpful friend talks.
- Sentence case, short sentences, South African English, amounts in rand: `R1,150`.
- Use the same word for the same thing everywhere: a job, an application, a
  booking, a payout.
- An error says what happened and what to do next. It does not apologise.
- An empty screen is an invitation: "No bookings yet. Jobs you're hired for show up here."
- An AI suggestion is introduced as one: "Suggested for you" and "Why this fits".

---

## 10. Accessibility and performance

### 10.1 Accessibility

- Every colour pair meets WCAG 2.1 AA. See section 2.5.
- Use `size.touchMin` for a minimum target of 48 by 48 CSS pixels or native layout points. Let buttons, calendar rows and fields grow with text.
- Keep mobile system font scaling enabled. On web and admin use token-derived `rem` text and relative line heights. Check the core flow at 200% browser zoom and keep the page free of horizontal overflow. Calendars can scroll within their own panel when the seven targets need more room.
- On a phone no amount is cut off, up to the largest text size. A row with an amount wraps. The price of a job goes below its title from 1.5 times the normal text size on, and before that when the title would get less than seven times its font size (#373, #434, #441).
- React Native passes the role `tab` on to Android only. On the iPhone a tab inside a page is a button that says whether it is selected (#373).
- Colour is never the only signal. Status has a label and errors have an icon.
- Give each control an accessible name. Prefer native elements and associated labels on the web. Name mobile icon controls explicitly and expose selection, expansion and disabled states when applicable. Keep spoken labels in `packages/i18n`.
- Give meaningful images alternative text and hide decorative images or symbols from assistive technology.
- Applicant Cards provides visible Shortlist and Reject buttons. Mobile also offers both as screen-reader actions on the applicant’s profile link.
- Focus is visible with the `focus` token. When advancing between posting steps on web, focus the new step heading so the screen reader can announce it.
- `pnpm test` runs the core web accessible-name guard and the native pressable source guard in `apps/web/src/Accessibility.test.tsx`. The applicant tests exercise the visible web buttons and the React Native action callbacks, including the rejection undo window.

### 10.2 Performance on entry-level Android

- No blur, backdrop filters or gradients.
- At most one shadow on screen, and none in dark mode.
- Thumbnails first. Lists never load full-size images.
- Two custom font files in total on a phone, one for each weight.
- Animations change only position, scale and opacity.
- No animated illustrations or large vector files.

---

## 11. Tokens in code

Import from `@jeeker/design-tokens`. The package exports `palette`, `light`,
`dark`, `themes`, `space`, `radius`, `fontFamily`, `type`, `size`,
`breakpoint`, `motion`, `shadow` and `cssColour`. Both themes share the
typography, spacing and radius scales.

Mobile selects `themes.light` or `themes.dark` through the shared `useTheme`
hook, which subscribes to React Native's `useColorScheme`. Expo uses automatic
appearance and the root layout themes the navigator background and status bar.
Expo reads the native splash colours before React starts. A config test checks
that those values match the token palettes.

Web and admin declare `color-scheme: light dark`. The browser uses its
`prefers-color-scheme` setting to resolve the `light-dark()` values returned by
`cssColour`. The admin stylesheet uses CSS custom properties for its theme.
The design system canvas uses `jeeker.css` for its CSS variables and controls.

`pnpm test` runs `scripts/raw-colour.test.ts`. It rejects literal hex,
functional and named colours in app scripts and stylesheets, including
`transparent`. Use `clear` for transparent paint. SVG paint keywords
`currentColor` and `none` can inherit or omit paint. Tests and standalone
artwork sit outside the guard. Lint also checks app scripts for raw hex.

---

## 12. Before the design is frozen

- [ ] Test the palette on a real entry-level Android phone in sunlight.

The open questions about the slogan, the small logo, the characters for later languages and the look of the staff console are in [decisions.md](decisions.md#open).

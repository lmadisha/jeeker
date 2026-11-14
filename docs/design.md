# Jeeker design guide

Jeeker is a mobile app where young people win one-time jobs on the strength of
their profile. This file sets the visual approach, the colour palette, the
tokens and the component rules for the mobile app (React Native) and the admin
console. Light mode is white and blue. Dark mode is black and blue.

Every colour pair in this file was checked against WCAG 2.1 AA. The ratios are
listed in section 2.5.

---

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
| `bg.canvas` | `#FFFFFF` | `#000000` | The screen |
| `bg.subtle` | `#F5F6FA` | `#08090D` | Quiet sections, skeletons |
| `bg.raised` | `#FFFFFF` | `#111319` | Swipe cards, input fields |
| `bg.overlay` | `#FFFFFF` | `#1E212C` | Sheets, menus, toasts |
| `border.hairline` | `#ECEEF4` | `#1E212C` | Dividers between rows |
| `border.default` | `#DDE0EA` | `#353A4A` | Card outlines |
| `border.control` | `#6A7186` | `#6A7186` | Input and checkbox outlines |
| `text.primary` | `#08090D` | `#F5F6FA` | Main text |
| `text.secondary` | `#4B5165` | `#A9AFBF` | Supporting text |
| `text.tertiary` | `#6A7186` | `#7F869A` | Hints and timestamps |
| `text.onBrand` | `#FFFFFF` | `#FFFFFF` | Text on a blue fill |
| `brand.fill` | `#2B3BF5` | `#4A5CFF` | Primary button, selected tab, blue moments |
| `brand.fillPressed` | `#1F2BCC` | `#2B3BF5` | Pressed primary button |
| `brand.text` | `#2B3BF5` | `#94A6FF` | Links, text buttons |
| `brand.subtle` | `#EEF1FF` | `#0B1045` | Tinted chip or row |
| `brand.onSubtle` | `#1F2BCC` | `#BDC9FF` | Text on a tinted chip |
| `focus.ring` | `#6B80FF` | `#94A6FF` | 2 dp ring around a focused control |
| `success.text` | `#0B7A3C` | `#3DD68C` | Paid, approved |
| `success.subtle` | `#E7F6ED` | `#06281A` | Background behind success text |
| `warning.text` | `#9A5700` | `#FFB84D` | Awaiting payment, in review |
| `warning.subtle` | `#FFF3DE` | `#2E1D00` | Background behind warning text |
| `danger.text` | `#C92222` | `#FF7A70` | Disputes, errors |
| `danger.subtle` | `#FDECEC` | `#330D0D` | Background behind danger text |
| `danger.fill` | `#C92222` | `#D42A2A` | Destructive button |

Green, amber and red appear only as status. They are never used for layout or
decoration.

### 2.5 Contrast, checked

Body text needs 4.5:1. Large text and the edges of controls need 3:1.

| Pair | Light | Dark |
| --- | --- | --- |
| `text.primary` on `bg.canvas` | 19.90 | 19.45 |
| `text.secondary` on `bg.canvas` | 7.88 | 9.57 |
| `text.tertiary` on `bg.canvas` | 4.86 | 5.78 |
| `text.secondary` on `bg.raised` | 7.88 | 8.46 |
| `text.tertiary` on `bg.raised` | 4.86 | 5.11 |
| `text.onBrand` on `brand.fill` | 6.89 | 4.92 |
| `brand.text` on `bg.canvas` | 6.89 | 9.16 |
| `brand.onSubtle` on `brand.subtle` | 8.20 | 11.04 |
| `brand.fill` against `bg.canvas` (control edge) | 6.89 | 4.27 |
| `border.control` against `bg.canvas` | 4.86 | 4.32 |
| `success.text` on `success.subtle` | 4.87 | 8.44 |
| `warning.text` on `warning.subtle` | 5.12 | 9.46 |
| `danger.text` on `danger.subtle` | 4.92 | 6.87 |
| `text.onBrand` on `danger.fill` | 5.62 | 5.04 |

Two limits to respect:

- In light mode, `text.tertiary` on `bg.subtle` is exactly 4.50. Use
  `text.secondary` on tinted backgrounds.
- In dark mode, never put `blue.600` or darker on black as text. It falls
  to 3.05 and below. Use `brand.text`.

### 2.6 Dark mode rules

- The background is true black. Raised surfaces step up to `#111319` and
  overlays to `#1E212C`. Depth comes from these steps, not from shadows.
- Text is `#F5F6FA`, not pure white, to reduce glare on black.
- The app follows the phone's setting by default. Settings (S-16) can override it.
- Photos are not dimmed. They are the colour.

---

## 3. Typography

### 3.1 Typefaces

| Role | Typeface | Why |
| --- | --- | --- |
| Display | Bricolage Grotesque, weights 600 and 700 | Expressive and a little irregular, so headlines and prices have character. Free under the SIL Open Font License |
| Text | The system font: Roboto on Android, San Francisco on iOS | Nothing to download, renders well at small sizes, and feels native |

Only two weights of one custom family ship with the app, which keeps the
download small.

Bricolage Grotesque covers Latin and Latin Extended. If a character is
missing for one of South Africa's languages, the app falls back to the system
font. Test this before adding a new language.

### 3.2 Type scale

Sizes are in scalable points, so they follow the phone's text-size setting.

| Token | Typeface | Size / line height | Weight | Letter spacing | Use |
| --- | --- | --- | --- | --- | --- |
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
- Columns of amounts (receipts, earnings) use the text face with tabular figures so digits line up.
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
- One column. No side-by-side forms on a phone.

### 4.3 Layout sketches

A job row in a list. No card, only a hairline below.

```
| DJ for a 21st birthday                          R1,500 |
| Sat 14 Nov, 19:00    4 km away                         |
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

- Dividers: 1 dp, `border.hairline`.
- Card outlines: 1 dp, `border.default`.
- Inputs: 1 dp `border.control`, becoming 2 dp `brand.fill` when focused.

### 5.3 Depth

| Level | Light mode | Dark mode | Used on |
| --- | --- | --- | --- |
| 0 | None | None | Everything by default |
| 1 | `0 8 24 rgba(8, 9, 13, 0.12)` | No shadow. `bg.overlay` | Sheets, menus, toasts |
| 2 | `0 12 32 rgba(8, 9, 13, 0.16)` | No shadow. `border.default` outline | A swipe card while it is dragged |

At most one shadowed element is on screen at a time.

---

## 6. Motion

Motion answers what the user just did. Nothing moves on its own, with one
exception: the blue moment.

| Token | Duration | Use |
| --- | --- | --- |
| `motion.press` | 80 ms | A button scales to 0.97 while pressed |
| `motion.fast` | 150 ms | Chips, toggles, tab changes |
| `motion.base` | 220 ms | Sheets, screen transitions |
| `motion.slow` | 320 ms | The blue moment |

- Easing in: `cubic-bezier(0.2, 0, 0, 1)`. Easing out: `cubic-bezier(0.4, 0, 1, 1)`.
- The swipe card follows the finger with a spring. Starting values: stiffness 180,
  damping 18. It tilts by up to 8 degrees, and "Skip" or "Shortlist" fades in
  as it moves.
- A skipped card can be brought back with an undo toast for 5 seconds.
- **The blue moment.** When a hire is funded or a payout lands, the screen fills
  with `brand.fill` from the button outward, and the headline appears in `display`
  white text. It lasts under one second and is the only full-colour screen in the app.
- Animate only position, scale and opacity. Never animate blur, shadow or layout size.
- When the phone's "reduce motion" setting is on, replace movement with a 150 ms fade.

---

## 7. Icons and images

- One outline icon set, such as Lucide or Phosphor. 24 dp, 1.75 stroke, drawn in
  `text.primary` or `brand.text`.
- A filled icon means "selected", for example the current tab.
- The spark icon is reserved for AI suggestions and is used nowhere else.
- Photos and clips use a 4:5 ratio in the swipe deck and profile, and 1:1 for thumbnails.
- A thumbnail loads first, then the full image. A clip shows a still until tapped.
- Empty states use a short line of type and a button, not an illustration.
- An avatar without a photo shows the person's initials on `brand.subtle`.

---

## 8. Components

### 8.1 Buttons

| Variant | Fill | Text | Use |
| --- | --- | --- | --- |
| Primary | `brand.fill` | `text.onBrand` | The one main action on a screen |
| Secondary | None, 1 dp `border.control` | `text.primary` | The alternative action |
| Text | None | `brand.text` | Low-emphasis actions |
| Destructive | `danger.fill` | `text.onBrand` | Cancel booking, delete account |

Heights: 56 for the bottom action bar, 48 standard, 36 compact with a 48 touch
area. Shape: `radius.full`. A disabled button drops to 40% opacity. A loading
button keeps its width and shows a spinner in place of its label.

A button says exactly what happens: "Pay R1,150", "Mark job done", "Apply".
Never "Submit" or "Continue" when a more exact word exists.

### 8.2 Status badges

A badge always has a label, so colour is never the only signal.

| State | Label | Colours |
| --- | --- | --- |
| Job open | Open | `brand.onSubtle` on `brand.subtle` |
| Job in review | In review | `warning.text` on `warning.subtle` |
| Job filled | Filled | `text.secondary` on `bg.subtle` |
| Booking awaiting payment | Awaiting payment | `warning.text` on `warning.subtle` |
| Booking funded | Booked | `brand.onSubtle` on `brand.subtle` |
| Booking marked done | Marked done | `brand.onSubtle` on `brand.subtle` |
| Booking completed | Paid | `success.text` on `success.subtle` |
| Booking disputed | Disputed | `danger.text` on `danger.subtle` |
| Booking refunded or cancelled | Refunded, Cancelled | `text.secondary` on `bg.subtle` |

### 8.3 Other components

| Component | Rules |
| --- | --- |
| Text field | Height 56, `radius.md`, label above in `label`, error below in `danger.text` with an icon |
| List row | Minimum height 64, no background, hairline below, the whole row is tappable |
| Chip | Height 32, `radius.full`. Selected: `brand.fill` with `text.onBrand` |
| AI reason | Spark icon plus one sentence in `body`, `text.secondary`. Never more than one line on a row |
| Verified badge | A small tick in `brand.fill` at the corner of an avatar, plus the words "ID verified" on the profile |
| Rating | One star icon, the number and the job count: "4.9, 12 jobs". No row of five stars in lists |
| Price block | Three lines as in section 4.3. The total uses `title2`, or `display` on Confirm hire |
| Bottom tabs | Five at most, height 64, icon plus label. Selected tab uses `brand.text` and a filled icon |
| Sheet | Slides up from the bottom, `radius.xl` top corners, a grab handle, `bg.overlay` |
| Toast | Bottom of the screen above the tab bar, `bg.overlay`, one line, optional "Undo" |
| Skeleton | Blocks of `bg.subtle` in the shape of the content, with a slow opacity pulse |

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
- Touch targets are at least 48 by 48.
- Colour is never the only signal. Status has a label and errors have an icon.
- Every icon button, image and swipe action has a screen-reader label.
- Swiping always has button alternatives: "Skip" and "Shortlist".
- Focus is visible: a 2 dp `focus.ring` with a 2 dp gap.

### 10.2 Performance on entry-level Android

- No blur, backdrop filters or gradients.
- At most one shadow on screen, and none in dark mode.
- Thumbnails first. Lists never load full-size images.
- Two custom font files in total.
- Animations change only position, scale and opacity.
- No animated illustrations or large vector files.

---

## 11. Tokens in code

A starting point for `theme.ts` in the React Native app.

```ts
export const palette = {
  blue: {
    50: '#EEF1FF', 100: '#DEE4FF', 200: '#BDC9FF', 300: '#94A6FF',
    400: '#6B80FF', 500: '#4A5CFF', 600: '#2B3BF5', 700: '#1F2BCC',
    800: '#1A249E', 900: '#151D75', 950: '#0B1045',
  },
  neutral: {
    0: '#FFFFFF', 50: '#F5F6FA', 100: '#ECEEF4', 200: '#DDE0EA',
    300: '#C2C7D4', 400: '#969DB0', 500: '#6A7186', 600: '#4B5165',
    700: '#353A4A', 800: '#1E212C', 900: '#111319', 950: '#08090D',
    1000: '#000000',
  },
} as const;

export const light = {
  bg: { canvas: '#FFFFFF', subtle: '#F5F6FA', raised: '#FFFFFF', overlay: '#FFFFFF' },
  border: { hairline: '#ECEEF4', default: '#DDE0EA', control: '#6A7186' },
  text: { primary: '#08090D', secondary: '#4B5165', tertiary: '#6A7186', onBrand: '#FFFFFF' },
  brand: {
    fill: '#2B3BF5', fillPressed: '#1F2BCC', text: '#2B3BF5',
    subtle: '#EEF1FF', onSubtle: '#1F2BCC',
  },
  focus: { ring: '#6B80FF' },
  success: { text: '#0B7A3C', subtle: '#E7F6ED' },
  warning: { text: '#9A5700', subtle: '#FFF3DE' },
  danger: { text: '#C92222', subtle: '#FDECEC', fill: '#C92222' },
};

export type Theme = typeof light;

export const dark: Theme = {
  bg: { canvas: '#000000', subtle: '#08090D', raised: '#111319', overlay: '#1E212C' },
  border: { hairline: '#1E212C', default: '#353A4A', control: '#6A7186' },
  text: { primary: '#F5F6FA', secondary: '#A9AFBF', tertiary: '#7F869A', onBrand: '#FFFFFF' },
  brand: {
    fill: '#4A5CFF', fillPressed: '#2B3BF5', text: '#94A6FF',
    subtle: '#0B1045', onSubtle: '#BDC9FF',
  },
  focus: { ring: '#94A6FF' },
  success: { text: '#3DD68C', subtle: '#06281A' },
  warning: { text: '#FFB84D', subtle: '#2E1D00' },
  danger: { text: '#FF7A70', subtle: '#330D0D', fill: '#D42A2A' },
};

export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64 } as const;

export const radius = { none: 0, sm: 8, md: 14, lg: 20, xl: 28, full: 999 } as const;

const display = 'BricolageGrotesque';   // ship weights 600 and 700 only
const text = undefined;                 // undefined = the system font

export const type = {
  display: { fontFamily: display, fontSize: 34, lineHeight: 38, fontWeight: '700', letterSpacing: -0.5 },
  title1:  { fontFamily: display, fontSize: 28, lineHeight: 32, fontWeight: '700', letterSpacing: -0.4 },
  title2:  { fontFamily: display, fontSize: 22, lineHeight: 28, fontWeight: '600', letterSpacing: -0.2 },
  title3:  { fontFamily: display, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  bodyLg:  { fontFamily: text, fontSize: 16, lineHeight: 24, fontWeight: '400' },
  body:    { fontFamily: text, fontSize: 14, lineHeight: 20, fontWeight: '400' },
  label:   { fontFamily: text, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  button:  { fontFamily: text, fontSize: 16, lineHeight: 20, fontWeight: '600' },
  caption: { fontFamily: text, fontSize: 12, lineHeight: 16, fontWeight: '400', letterSpacing: 0.1 },
} as const;

export const motion = {
  press: 80, fast: 150, base: 220, slow: 320,
  easeIn: [0.2, 0, 0, 1], easeOut: [0.4, 0, 1, 1],
  swipeSpring: { stiffness: 180, damping: 18 },
} as const;

export const size = { touchMin: 48, buttonLg: 56, buttonMd: 48, buttonSm: 36, tabBar: 64, screenMargin: 20 } as const;
```

---

## 12. Open design decisions

- [x] The logo and app icon: direction 7, two profile cards under a magnifying glass, with the lowercase wordmark in Bricolage Grotesque 800.
- [ ] The slogan. Working version: "Seek. Job. Work."
- [ ] A simplified version of the logo for sizes under 32 px, where three objects will not stay legible.
- [ ] Whether Bricolage Grotesque covers every character needed for the languages planned after English.
- [ ] The admin console's look. It can use the same tokens with the system font throughout.
- [ ] A test of the palette on a real entry-level Android phone in sunlight, before the design is frozen.

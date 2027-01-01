---
name: Jeeker
description: A social marketplace for one-time jobs. White and one blue in light mode, true black and the same blue in dark mode.
colors:
  light-canvas: "#FFFFFF"
  light-surface: "#F5F6FA"
  light-elevated: "#FFFFFF"
  light-text: "#08090D"
  light-text-secondary: "#4B5165"
  light-text-tertiary: "#6A7186"
  light-border: "#ECEEF4"
  light-border-strong: "#DDE0EA"
  light-interactive-boundary: "#6A7186"
  light-action: "#2B3BF5"
  light-action-hover: "#2432DB"
  light-action-pressed: "#1F2BCC"
  light-on-action: "#FFFFFF"
  light-link: "#2B3BF5"
  light-focus: "#6B80FF"
  light-selected: "#EEF1FF"
  light-on-selected: "#1F2BCC"
  light-success: "#0B7A3C"
  light-success-surface: "#E7F6ED"
  light-warning: "#9A5700"
  light-warning-surface: "#FFF3DE"
  light-error: "#C92222"
  light-error-surface: "#FDECEC"
  light-error-fill: "#C92222"
  light-google-fill: "#FFFFFF"
  light-google-stroke: "#747775"
  light-google-text: "#1F1F1F"
  dark-canvas: "#000000"
  dark-surface: "#111319"
  dark-elevated: "#1E212C"
  dark-text: "#F5F6FA"
  dark-text-secondary: "#A9AFBF"
  dark-text-tertiary: "#8A91A5"
  dark-border: "#1E212C"
  dark-border-strong: "#353A4A"
  dark-interactive-boundary: "#6A7186"
  dark-action: "#4A5CFF"
  dark-action-hover: "#3D4EF7"
  dark-action-pressed: "#2B3BF5"
  dark-on-action: "#FFFFFF"
  dark-link: "#94A6FF"
  dark-focus: "#94A6FF"
  dark-selected: "#0B1045"
  dark-on-selected: "#BDC9FF"
  dark-success: "#3DD68C"
  dark-success-surface: "#06281A"
  dark-warning: "#FFB84D"
  dark-warning-surface: "#2E1D00"
  dark-error: "#FF7A70"
  dark-error-surface: "#330D0D"
  dark-error-fill: "#D42A2A"
  dark-google-fill: "#131314"
  dark-google-stroke: "#8E918F"
  dark-google-text: "#E3E3E3"
typography:
  hero:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "48px"
    fontWeight: 700
    lineHeight: "52px"
    letterSpacing: "-1px"
  display:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 700
    lineHeight: "38px"
    letterSpacing: "-0.5px"
  title1:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: "32px"
    letterSpacing: "-0.4px"
  title2:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: "28px"
    letterSpacing: "-0.2px"
  title3:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: "24px"
  body-lg:
    fontFamily: "system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: "24px"
  body:
    fontFamily: "system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
  label:
    fontFamily: "system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: "20px"
  button:
    fontFamily: "system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: "20px"
  caption:
    fontFamily: "system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "16px"
    letterSpacing: "0.1px"
rounded:
  none: "0px"
  sm: "8px"
  md: "14px"
  lg: "20px"
  xl: "28px"
  full: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "10": "40px"
  "12": "48px"
  "16": "64px"
components:
  button-primary:
    backgroundColor: "{colors.light-action}"
    textColor: "{colors.light-on-action}"
    typography: "{typography.button}"
    rounded: "{rounded.full}"
    height: "48px"
    padding: "0 24px"
  button-primary-hover:
    backgroundColor: "{colors.light-action-hover}"
  button-primary-pressed:
    backgroundColor: "{colors.light-action-pressed}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.light-text}"
    borderColor: "{colors.light-interactive-boundary}"
    rounded: "{rounded.full}"
  input:
    backgroundColor: "transparent"
    textColor: "{colors.light-text}"
    borderColor: "{colors.light-interactive-boundary}"
    rounded: "{rounded.md}"
    height: "56px"
  list-row:
    backgroundColor: "transparent"
    borderColor: "{colors.light-border}"
    rounded: "{rounded.none}"
---

# Design System: Jeeker

## Overview

**Status: consolidated on 15 November 2026.** This file and `docs/design.md` used to carry two different token sets. They were merged: colour, type and shape come from `docs/design.md`; the semantic role names and the accessibility rules come from the earlier version of this file.

Where each thing lives:

- **Token values in code:** `packages/design-tokens/src/tokens.ts`. This is the source of truth. The frontmatter above mirrors it for design tools.
- **Rules, rationale and component specs:** [`docs/design.md`](docs/design.md). Read that for any visual work.
- **Live component sheet:** the Jeeker design system canvas, linked from `docs/design/coverage.md`.
- **Contrast check:** `packages/design-tokens/src/contrast.check.ts`.

Jeeker should feel like a social app (X, Instagram, LinkedIn), not a dashboard: people and their work first, flat surfaces, rows divided by hairlines, one obvious next action.

## Colors

Three colours only: white, ink and one ultramarine blue. Every other colour on screen comes from people's photos. Blue means "you can act" and is never decoration. Success, warning and error appear only as text with an icon, or as an inline banner. Components consume the semantic roles in the frontmatter, never raw hex.

## Typography

Bricolage Grotesque 600 and 700 for headings, names and prices. The system font for everything else. Sentence case, left aligned, tabular figures for columns of amounts.

## Layout

A 4-point grid. Phone: one column, 20 margin, bottom tabs, the main action fixed to the bottom. Web: a three-column social layout at 1024 and wider (260 sidebar, 640 feed, 340 context column), an icon rail between 640 and 1024, bottom tabs below 640.

## Elevation & Depth

Flat by default. One shadow at most, on an overlay (sheet, menu, popover, toast) in light mode. Dark mode uses the `elevated` surface and `border-strong` instead of shadows. No gradients, glass or glows.

## Shapes

Radius depends on what the thing is: rows 0, thumbnails 8, inputs and menus 14, media and popovers 20, sheets 28, buttons, chips and avatars full.

## Components

Every control is drawn by Jeeker on top of a real input: buttons, text fields, PIN cells, select menus, the date and time picker, checkbox, radio, switch, segmented control, chips, tabs, stepper, slider and star rating. No browser or OS default pickers. Specs are in `docs/design.md` section 8.

## Do's and Don'ts

- **Do** use lists with hairlines. Cards are for the swipe deck and media only.
- **Do** show status as a line of text. Add colour and an icon only when the state needs attention.
- **Do** keep one filled button per screen, labelled with exactly what happens.
- **Do** show money as three plain lines: job price, Jeeker fee (15%), you pay.
- **Do** keep a visible 2px focus ring, 48 touch targets and a button alternative to every swipe.
- **Don't** use gradients, glows, glass, tinted cards, stat tiles or illustrations.
- **Don't** use status badges or coloured pill labels.
- **Don't** fade disabled controls with opacity. Use the `surface` fill with `text-secondary`.
- **Don't** rely on colour, swipe, hover or animation alone to carry meaning.
- **Don't** imply a rating, CV, media or past Jeeker jobs are needed to apply.

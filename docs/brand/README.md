# Brand files

The chosen logo is direction 7: two profile cards under a magnifying glass, with
the lowercase wordmark. All seven directions are on the logo canvas:
https://claude.ai/artifact/Hcwdj74uDgdNSsUagQdwsx

| File | Use |
| --- | --- |
| `logo-mark-light.svg` | The mark on light backgrounds. Jeeker Blue `#2B3BF5` |
| `logo-mark-dark.svg` | The mark on black. `#4A5CFF` |
| `logo-lockup-light.svg` | Mark plus wordmark, light backgrounds |
| `logo-lockup-dark.svg` | Mark plus wordmark, black backgrounds |
| `logo-error.svg` | Error page logo for the web (4xx and 5xx pages). Animated SVG: the j's dot turns into a red X, the mark shakes, then melts and stays melted. Follows light and dark mode. Shows only the melted end state when reduced motion is on. Use as `<img>` with alt text from `packages/i18n` |
| `jeeker-logo-wink.mp4` | Reference video for the loading screen (issue #168), light. 1080x1920, 6.5 s: the j's dot winks, the magnifier glides over the j and magnifies it, then bounces home |
| `jeeker-logo-wink-dark.mp4` | The same on black |

Before these are used in a release:

- The wordmark in the lockup files is live text in Bricolage Grotesque 800. It only looks right where that font is installed. Convert it to outlines in a vector editor.
- The mark loses detail below about 24px. A simpler small-size version is still needed for the favicon and notification icon.
- App icon and splash sizes are generated in sprint 0 and live in `apps/mobile/assets/`.
- The wink videos are references only. The loading screen is rebuilt from the vector mark (issue #168).
- As of 2026-11-18, `logo-error.svg` has been checked in Chrome only: light, dark, reduced motion, and used as `<img>`. Check it in Safari and Firefox.

Slogan (work in progress): "Seek. Job. Work."

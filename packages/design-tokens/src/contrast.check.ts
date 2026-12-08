// Fails if a token pair drops below WCAG 2.2 AA.
// Run: node --experimental-strip-types packages/design-tokens/src/contrast.check.ts
import { light, dark, type Theme } from './tokens.ts';

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

type Role = keyof Theme;
// [foreground, background, minimum]. 4.5 for text, 3 for control edges and focus.
const pairs: [Role, Role, number][] = [
  ['text', 'canvas', 4.5],
  ['text', 'surface', 4.5],
  ['text', 'elevated', 4.5],
  ['textSecondary', 'canvas', 4.5],
  ['textSecondary', 'surface', 4.5],
  ['textSecondary', 'elevated', 4.5],
  ['textTertiary', 'canvas', 4.5],
  ['onAction', 'action', 4.5],
  ['onAction', 'actionHover', 4.5],
  ['onAction', 'actionPressed', 4.5],
  ['onAction', 'errorFill', 4.5],
  ['link', 'canvas', 4.5],
  ['link', 'surface', 4.5],
  ['link', 'elevated', 4.5],
  ['onSelected', 'selected', 4.5],
  ['success', 'canvas', 4.5],
  ['success', 'successSurface', 4.5],
  ['warning', 'canvas', 4.5],
  ['warning', 'warningSurface', 4.5],
  ['error', 'canvas', 4.5],
  ['error', 'errorSurface', 4.5],
  ['interactiveBoundary', 'canvas', 3],
  ['interactiveBoundary', 'elevated', 3],
  ['action', 'canvas', 3],
  ['focus', 'canvas', 3],
];

let failed = 0;
for (const [name, theme] of [['light', light], ['dark', dark]] as const) {
  for (const [fg, bg, min] of pairs) {
    const r = ratio(theme[fg], theme[bg]);
    const ok = r >= min;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(5)} ${fg} on ${bg}: ${r.toFixed(2)} (min ${min})`);
  }
}
if (failed) {
  console.error(`${failed} pair(s) below the minimum`);
  process.exit(1);
}

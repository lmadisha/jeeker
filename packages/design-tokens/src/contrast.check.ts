// Fails if a token pair drops below WCAG 2.2 AA.
// Run: node --experimental-strip-types packages/design-tokens/src/contrast.check.ts
import { themes, type Theme } from './tokens.ts';

const channel = (hex: string, offset: number) => {
  const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const lum = (hex: string) =>
  0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);

const ratio = (a: string, b: string) => {
  const first = lum(a);
  const second = lum(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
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
  ['error', 'surface', 4.5],
  ['error', 'errorSurface', 4.5],
  ['interactiveBoundary', 'canvas', 3],
  ['interactiveBoundary', 'surface', 3],
  ['interactiveBoundary', 'elevated', 3],
  ['action', 'canvas', 3],
  ['action', 'surface', 3],
  ['focus', 'canvas', 3],
  ['focus', 'surface', 3],
  ['focus', 'elevated', 3],
  ['focus', 'selected', 3],
  ['googleText', 'googleFill', 4.5],
  ['googleStroke', 'googleFill', 3],
  ['googleStroke', 'canvas', 3],
];

const failures: string[] = [];
for (const [name, theme] of Object.entries(themes)) {
  for (const [fg, bg, min] of pairs) {
    const r = ratio(theme[fg], theme[bg]);
    if (!(r >= min)) {
      failures.push(`${name} ${fg} on ${bg}: ${r.toFixed(2)} (min ${min})`);
    }
  }
}
if (failures.length > 0) {
  throw new Error(`Contrast below the minimum:\n${failures.join('\n')}`);
}
console.log(`${pairs.length * Object.keys(themes).length} contrast pairs passed`);

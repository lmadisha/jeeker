import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'vitest';

import { fontFamily, type } from '../packages/design-tokens/src/tokens';

const file = (name: string) => fileURLToPath(new URL(`../packages/design-tokens/fonts/${name}`, import.meta.url));
const css = readFileSync(file('fonts.css'), 'utf8');
const faces = css.match(/@font-face\s*{[^}]*}/g)!;

test('every font file in the sheet is here, and none is fetched from outside', () => {
  const urls = [...css.matchAll(/url\(\s*['"]?([^'")]+)/g)].map((match) => match[1]!);
  expect(urls).toHaveLength(4);
  for (const url of urls) {
    expect(url).not.toMatch(/^(\w+:|\/\/)/);
    expect(existsSync(file(url)), url).toBe(true);
  }
});

test('the sheet holds only the weights 600 and 700, and shows text before the typeface arrives', () => {
  expect(new Set(faces.map((face) => /font-weight:\s*(\d+)/.exec(face)![1]))).toEqual(new Set(['600', '700']));
  const ours = faces.filter((face) => face.includes('url('));
  for (const face of ours) expect(face).toMatch(/font-display:\s*swap[\s\S]*unicode-range:\s*U\+/);
  // Every family that the web asks for before the system font has a face here.
  for (const family of ['Bricolage Grotesque', 'Bricolage Arial', 'Bricolage Roboto']) {
    expect(fontFamily.displayWeb).toContain(`"${family}"`);
    expect(faces.filter((face) => face.includes(`font-family: "${family}"`)).length).toBeGreaterThanOrEqual(2);
  }
});

// The later face wins a character that two ranges hold, so the Latin files come last.
test('each own face takes the file of its weight, Latin Extended before Latin', () => {
  const pairs = faces.filter((face) => face.includes('url(')).map((face) => [/font-weight:\s*(\d+)/.exec(face)![1], /url\("\.\/([^"]+)"/.exec(face)![1]]);
  expect(pairs).toEqual([
    ['600', 'bricolage-grotesque-latin-ext-600.woff2'],
    ['700', 'bricolage-grotesque-latin-ext-700.woff2'],
    ['600', 'bricolage-grotesque-latin-600.woff2'],
    ['700', 'bricolage-grotesque-latin-700.woff2'],
  ]);
});

test('the license travels with the files', () => {
  // `/*!` keeps the notice in the console's build. The web build drops it, but every font file holds it too.
  expect(css.startsWith('/*!')).toBe(true);
  expect(css).toMatch(/Copyright 2022 The Bricolage Grotesque Project Authors[\s\S]*SIL Open Font License, Version 1\.1/);
  expect(readFileSync(file('OFL.txt'), 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1');
});

test('each display style names the family that holds its weight', () => {
  for (const [name, style] of Object.entries(type)) {
    if (!style.fontFamily) continue;
    expect(style.fontFamily, name).toBe(style.fontWeight === '700' ? fontFamily.displayBold : fontFamily.display);
  }
  expect(Object.values(type).filter((style) => style.fontWeight === '700').every((style) => style.fontFamily === fontFamily.displayBold)).toBe(true);
  for (const weight of [600, 700]) expect(existsSync(file(`BricolageGrotesque-${weight}.ttf`))).toBe(true);
});

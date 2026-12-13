import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { expect, test } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const hex = /(?<![\w-])#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})(?![\w-])/i;
const colourFunction = /\b(?:rgba?|hsla?|hwb|(?:ok)?(?:lab|lch)|color|device-cmyk)\s*\(/i;
// CSS and React Native share the standard named colours. currentColor and none
// inherit or omit paint, so they are not literal colours.
const names = new Set(`
  aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond
  blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue
  cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey
  darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon
  darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet
  deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen
  fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew
  hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon
  lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey
  lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey
  lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine
  mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen
  mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite
  navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
  paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple
  rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell
  sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan
  teal thistle tomato transparent turquoise violet wheat white whitesmoke yellow
  yellowgreen
`.trim().split(/\s+/));

const paintProperty = /color|^--|^(?:background|border|outline|fill|stroke|accent|selection|caret|shadow|box-?shadow|text-?shadow|text-?decoration|filter)/i;

function hasRawColour(value: string, allowCompoundNames: boolean) {
  const paint = value.replace(/\burl\([^)]*\)/gi, '');
  if (hex.test(paint) || colourFunction.test(paint) || names.has(paint.trim().toLowerCase())) return true;
  if (!allowCompoundNames) return false;
  // Keep custom property names and identifiers (e.g. --red and bg-red) intact.
  return (paint.match(/[-\w]+/g) ?? []).some((word) => names.has(word.toLowerCase()));
}

function scriptFindings(path: string, source: string) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const findings: number[] = [];
  function visit(node: ts.Node, inPaint = false) {
    if (ts.isPropertyAssignment(node) || ts.isJsxAttribute(node)) {
      const { name, initializer } = node;
      const property = ts.isStringLiteral(name) || ts.isIdentifier(name) ? name.text : name.getText(file);
      if (initializer) visit(initializer, paintProperty.test(property) || inPaint);
      return;
    }
    if ((ts.isStringLiteral(node) || ts.isTemplateLiteralToken(node)) && hasRawColour(node.text, inPaint)) {
      findings.push(node.getStart(file));
    }
    ts.forEachChild(node, (child) => visit(child, inPaint));
  }
  visit(file);
  return findings;
}

function cssFindings(source: string) {
  // Mask comments and strings before scanning declarations. Keep offsets for reports.
  const css = source.replace(/\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/g,
    (segment) => segment.replace(/[^\n]/g, ' '));
  const findings: number[] = [];
  for (const match of css.matchAll(/(?:^|[;{}])\s*([\w-]+)\s*:\s*([^;{}]+)(?=[;}]|$)/g)) {
    const [, property, value] = match;
    if (hasRawColour(value, paintProperty.test(property))) {
      findings.push(match.index + match[0].indexOf(property));
    }
  }
  return findings;
}

test('detects colour literals in app scripts and stylesheets', () => {
  expect(scriptFindings('fixture.tsx', `
    const icon = <path fill="rebeccapurple" stroke="currentColor" />;
    const style = { backgroundColor: '#1234', border: \`1px solid red\`, color: 'hsl(0 0% 0%)' };
    const inherited = { color: 'inherit', backgroundColor: c('clear') };
  `)).toHaveLength(4);
  expect(cssFindings(`
    /* color: black; */
    #abc { content: "color: blue;"; }
    .fixture { color: white; border: 1px solid navy; background: rgb(0 0 0 / 50%); }
    .themed { color: var(--text); border-color: currentColor; background: url("#abc"); }
  `)).toHaveLength(3);
});

test('app source and stylesheets use semantic colour tokens', () => {
  const paths = globSync([
    'apps/*/{src,app}/**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}',
    'apps/*/**/*.css',
  ], {
    cwd: root,
    exclude: ['**/{node_modules,.next,.expo,build,dist,coverage}/**', '**/{__tests__,__fixtures__}/**', '**/*.{test,spec}.*', '**/.env*'],
  });

  expect(paths.length).toBeGreaterThan(0);
  const failures = paths.sort().flatMap((path) => {
    const absolute = resolve(root, path);
    const source = readFileSync(absolute, 'utf8');
    const offsets = path.endsWith('.css') ? cssFindings(source) : scriptFindings(path, source);
    return offsets.map((offset) => `${path}:${source.slice(0, offset).split('\n').length}`);
  });
  expect(failures, 'Use semantic colours from @jeeker/design-tokens').toEqual([]);
});

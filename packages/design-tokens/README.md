# design-tokens

Colours, type, spacing, radius, sizes, motion and shadows for mobile, web and admin. One file: `src/tokens.ts`.

- Components use the semantic roles in `light` and `dark` (`canvas`, `text`, `action`, ...), never `palette`.
- Rules and rationale: `docs/design.md`. Tool-facing mirror of the values: the frontmatter of `DESIGN.md`. Change `tokens.ts` first, then the mirror.
- Contrast check (WCAG 2.2 AA, both themes): `node --experimental-strip-types packages/design-tokens/src/contrast.check.ts`. Add a pair there when a new text-on-surface combination is used.

No `package.json` yet. Packaging and the web CSS-variable export are set up in the sprint listed in `docs/roadmap.md`.

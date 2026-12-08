# design-tokens

Colours, type, spacing, radius, sizes, motion and shadows for mobile, web and admin. One file: `src/tokens.ts`.

- Components use the semantic roles in `light` and `dark` (`canvas`, `text`, `action`, ...), never `palette`.
- Rules and rationale: `docs/design.md`. Tool-facing mirror of the values: the frontmatter of `DESIGN.md`. Change `tokens.ts` first, then the mirror.
- Contrast check (WCAG 2.2 AA, both themes): `node --experimental-strip-types packages/design-tokens/src/contrast.check.ts`. Add a pair there when a new text-on-surface combination is used.

Import tokens from `@jeeker/design-tokens`. The `themes` map groups the
semantic colours by mode. Both modes share the same type, spacing and radius.
The root `pnpm test` command runs the contrast check.

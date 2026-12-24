# The drawing

`apps/web/src/art` draws the skyline: ink in SVG, watercolour on a canvas underneath. It has no dependencies beyond React and `@quantillion/shared`.

| Export | Use |
|---|---|
| `Skyline` | Seven plots, axis, average line, reveal, specimen. Fills its parent, which must have a height. |
| `TowerHero` | One tower at full detail. `heroSize(heightPx)` gives its outer box. |
| `TierGlyph` | 16–32 px silhouette for tables and legends. |
| `PaperSheet` | Paper, grid, clouds, grain, frame, title block. Optional `dayId`, `sheetLabel`, `clear`, `frame`. |
| `revealMs(tier)` | Length of the build animation. |

## Rules

- **Height is the score.** The front roof line sits at `groundY - bps * u`. Roof depth, plant, scaffold and spire are drawn above it and never count.
- **A seed is a drawing.** All randomness comes from `stream(seed, salt)`. Give each new feature its own salt, or every existing tower changes.
- **No SVG filters.** Wobble, bow, second pass and overshoot are in the path data (`pen.ts`).
- **Warm colour belongs to Fat Tail.**

## How it works

1. `geometry.ts` turns `(tier, seed, u, pitch, lod)` into masses, panes and ink groups. A group is one line class over one span of storeys, so a reveal can stack storeys without hundreds of elements.
2. `wash.ts` paints a bitmap per tower. Each pixel adds up pigment density (underwash, glaze, pane) and the colour is `pigment ^ density`. Edges are distances to the building bent by noise: that gives the bleed, the dry gaps and the dark rim. Bitmaps are cached by tier, seed, size and pixel ratio.
3. `layout.ts` measures the sheet and spreads axis labels.
4. `timeline.ts` holds every time in the reveal. `reveal.ts` applies a time to elements marked `data-k`; `useBuild.ts` runs it and removes every override at the end, so the last frame is the static drawing.

Ink appears in the first paint. Washes that are not cached follow, one tower per frame.

The Fat Tail sky may reach 48 px above the `Skyline` box. Leave that space free of text.

## Art lab

`node scripts/art-shots.mjs` starts Vite on port 5201 and writes every picture to `artifacts/art/`. Add part of a name to take only some: `node scripts/art-shots.mjs hero- zoom`.

Views in `art-lab.html`: `?view=tiers`, `skyline&set=a|b|c`, `hero&tier=`, `motion&tier=` (add `&t=900` to freeze a frame, `&hero` for the phone version, `&reduced`), `sizes`, `landing`, `paper`.

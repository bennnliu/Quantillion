# The drawing

`apps/web/src/art` draws the skyline: ink in SVG, watercolour on a canvas underneath. It has no dependencies beyond React and `@quantillion/shared`.

| Export | Use |
|---|---|
| `Skyline` | Seven plots, axis, average line, reveal, specimen. Fills its parent, which must have a height. |
| `TowerHero` | One tower at full detail. `heroSize(heightPx)` gives its outer box. |
| `TierGlyph` | 16–32 px silhouette for tables and legends. |
| `PaperSheet` | Paper, grid, clouds, grain, frame, title block. Optional `dayId`, `sheetLabel`, `clear`, `frame`. |
| `revealMs(tier)`, `T`, `ease`, `span` | Length and moments of the build animation, and its easing. |
| `fields`, `at`, `stream`, `clamp`, `deviceRatio`, `ACCENT`, `PIGMENT` | Noise, seeds and pigments, for screens that paint a stroke of their own. |

`Skyline` options worth knowing: `drawAverage` draws the average line across once when it turns true (results). `specimen` stamps the sheet at every size, `mini` included. A change of `size` is measured before the next paint, so no fade is needed to hide a stretched frame.

## Rules

- **Height is the score.** The front roof line sits at `groundY - bps * u`. Roof depth, plant, scaffold and spire are drawn above it and never count.
- **A seed is a drawing.** All randomness comes from `stream(seed, salt)`. Give each new feature its own salt, or every existing tower changes.
- **No SVG filters.** Wobble, bow, second pass and overshoot are in the path data (`pen.ts`).
- **Saturated warm colour belongs to Fat Tail.** Crowded Trade is a quiet buff (`PIGMENT`, not `TIERS.wash`), so it does not look disabled.
- **No line through a number.** `labels.ts` picks a place for every roof label so that none touch; `lineAround` breaks the average line at them; `spreadAbove` keeps axis labels apart and above zero.
- **The name comes last.** The figure counts up, stops, then the tier is named. The crosshair is gone before the build ends.

## How it works

1. `geometry.ts` turns `(tier, seed, u, pitch, lod)` into masses, panes and ink groups. A group is one line class over one span of storeys, so a reveal can stack storeys without hundreds of elements.
2. `wash.ts` paints a bitmap per tower. Each pixel adds up pigment density (underwash, glaze, pane) and the colour is `pigment ^ density`. Edges are distances to the building bent by noise: that gives the bleed, the dry gaps and the dark rim. Panes are filled by hand: `brush` in the geometry says where a sliver stays dry and where paint runs over the frame, and `leaveDry` leaves 12% of the panes as near-white paper, more of them high up. Bitmaps are cached by tier, seed, size and pixel ratio.
3. `layout.ts` measures the sheet and spreads axis labels.
   At compact size the façade also tells the tier: Off-Index is floors, Edge is piers, Dark Pool has black plant bands.
4. `timeline.ts` holds every time in the reveal. `reveal.ts` applies a time to elements marked `data-k`; `useBuild.ts` runs it and removes every override at the end, so the last frame is the static drawing.

Ink appears in the first paint. Washes that are not cached follow, one tower per frame.

The Fat Tail sky may reach 48 px above the `Skyline` box. Leave that space free of text.

## Art lab

`node scripts/art-shots.mjs` starts Vite on port 5201 and writes every picture to `artifacts/art/`. Add part of a name to take only some: `node scripts/art-shots.mjs hero- zoom`.

Views in `art-lab.html`: `?view=tiers`, `skyline&set=a|b|c|d|e` (d: low average, e: Fat Tail on plot 7; add `&sweep` for the average line), `hero&tier=`, `motion&tier=` (add `&t=900` to freeze a frame, `&hero` for the phone version, `&reduced`), `sizes`, `landing`, `paper`.

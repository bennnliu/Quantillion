# The drawing

`apps/web/src/art` draws the skyline: ink in SVG, watercolour on a canvas underneath. It has no dependencies beyond React and `@quantillion/shared`.

| Export                                                                | Use                                                                                               |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `Skyline`                                                             | Seven plots, axis, average line, reveal, specimen. Fills its parent, which must have a height.    |
| `TowerHero`                                                           | One tower at full detail. `heroSize(heightPx)` gives its outer box.                               |
| `TierGlyph`                                                           | 16–32 px silhouette for tables and legends.                                                       |
| `PaperSheet`                                                          | Paper, grid, clouds, grain, frame, title block. Optional `dayId`, `sheetLabel`, `clear`, `frame`. |
| `revealMs(tier)`, `T`, `ease`, `span`                                 | Length and moments of the build animation, and its easing.                                        |
| `fields`, `at`, `stream`, `clamp`, `deviceRatio`, `ACCENT`, `PIGMENT` | Noise, seeds and pigments, for screens that paint a stroke of their own.                          |

`Skyline` options worth knowing: `drawAverage` draws the average line across once when it turns true (results). `specimen` stamps the sheet at every size, `mini` included. `plans` is a seed (day or practice run): the open plots carry pencil plans. A change of `size` is measured before the next paint, so no fade is needed to hide a stretched frame.

While a tower goes up the finished ones step back to 40% (`rest` in `timeline.ts`) and return at the end. A change of window that gives `Skyline` another height stretches them to the new scale from the ground; a change of screen does not (see One scale). A `Skyline` with no size (`display: none`) draws and plays nothing.

## The reveal

- **One scale per window.** On a wide sheet the round, the reveal and the results share one sky box (`--sky-top` and `--sky-h` in `screens/Reveal/reveal.css`), so standing towers never move or change size; `e2e/tests/16-one-scale.spec.ts` guards it. Below 1,000 px the results give up some height to the schedule. On phones `--rv-hero` depends on the window, never on the tier. A Fat Tail is always taller than a Dark Pool answer.
- **The tower gets what the words leave.** Wide: the words stand between the strip and the sky box. Phones: `TowerHero` replaces the skyline. Under 700 px the masthead and the question go too. After that the notes scroll behind the button. The tower never shrinks below 128 px for $1,000.
- **The brush stroke is a scale.** It ends at the score, between a marked $0 and $1,000.

## Rules

- **Height is the profit.** The front roof line sits at `groundY - profit * u`, where `u` is pixels per dollar. One floor is $50 (`PROFIT_PER_FLOOR`). Roof depth, plant, scaffold and spire are drawn above it and never count.
- **A seed is a drawing.** All randomness comes from `stream(seed, salt)`. Give each new feature its own salt, or every existing tower changes.
- **No SVG filters.** Wobble, bow, second pass and overshoot are in the path data (`pen.ts`).
- **Saturated warm colour belongs to Fat Tail.** Crowded Trade is a quiet buff (`PIGMENT`, not `TIERS.wash`), so it does not look disabled.
- **No line through a number.** `labels.ts` picks a place for every roof label and caption so that none touch each other, a neighbour's tower, the axis or the sheet edge. `art.test.ts` proves it for every three tiers in a row on 16 sheet sizes: add a size there before you change a spacing. Centre-lines and level lines break around lettering; `lineAround` breaks the average line at them; `spreadAbove` keeps axis labels apart and above zero.
- **Lettering keeps its spacing.** A reader's own text spacing (WCAG 1.4.12) applies to the page, not to SVG text, which is laid out to the pixel. Everything said in the drawing also stands as text.
- **The name comes last.** The figure appears at $50, never $0, counts up, stops, then the tier is named. The crosshair is gone before the build ends.

## How it works

1. `geometry.ts` turns `(tier, seed, u, pitch, lod)` into masses, panes and ink groups. A group is one line class over one span of storeys, so a reveal can stack storeys without hundreds of elements.
2. `wash.ts` paints a bitmap per tower. Each pixel adds up pigment density (underwash, glaze, pane) and the colour is `pigment ^ density`. Edges are distances to the building bent by noise: that gives the bleed, the dry gaps and the dark rim. Panes are filled by hand: `brush` in the geometry says where a sliver stays dry and where paint runs over the frame, and `leaveDry` leaves 12% of the panes as near-white paper, more of them high up. Bitmaps are cached by tier, seed, size and pixel ratio.
3. `layout.ts` measures the sheet and spreads axis labels. The sheet holds `HEADROOM` dollars: $1,000 and the spire (`SPIRE_RISE`), plus the height of one label.
   At compact size the façade also tells the tier: Off-Index is floors, Edge is piers, Dark Pool has black plant bands.
4. `Plans.tsx` draws the open plots in pencil. An idle plot is one of six quiet studies, picked by the seed. The active one is a construction drawing: setting-out lines, a levelling staff, dimension ticks at the tier heights and compass arcs. It shows no tier, so it hints at nothing.
5. `timeline.ts` holds every time in the reveal. `reveal.ts` applies a time to elements marked `data-k`; `useBuild.ts` runs it and removes every override at the end, so the last frame is the static drawing.

Ink appears in the first paint. Washes that are not cached follow, one tower per frame.

The Fat Tail sky may reach 48 px above the `Skyline` box. Leave that space free of text.

## Art lab

`node scripts/art-shots.mjs` starts Vite on port 5201 and writes every picture to `artifacts/art/`. Add part of a name to take only some: `node scripts/art-shots.mjs hero- zoom`.

Views in `art-lab.html`: `?view=tiers`, `skyline&set=a|b|c|d|e` (d: low average, e: Fat Tail on plot 7; add `&sweep` for the average line), `hero&tier=`, `motion&tier=` (add `&t=900` to freeze a frame, `&hero` for the phone version, `&reduced`), `sizes`, `landing`, `paper`.

## Keeping the reveal smooth

Without a graphics processor, every blend mode, mask or canvas that the browser has to compose costs a pass over the whole window on every frame. So:

- `PaperSheet` is one opaque layer. Its clouds and grain are images, never a `<canvas>`, so masks and blending are worked out once.
- `Skyline` holds the finished towers on one canvas that is not repainted during a reveal; only its opacity changes. The new tower has a canvas of its own, as large as its paint can reach (`towerArea`).
- Paint is mixed with the paper colour in the bitmap. Do not add `mix-blend-mode`, `mask-image` or `filter` to anything that shows during a reveal.

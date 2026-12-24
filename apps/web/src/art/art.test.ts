import { MAX_PROFIT_PER_ROUND, SCORING_TIER_IDS, TIER_IDS, TIERS } from '@quantillion/shared';
import { describe, expect, it } from 'vitest';
import { DRY_SHARE, PANE_DARK, PANE_DRY, PANE_LIT, SPIRE_RISE, towerGeometry } from './geometry';
import { axisBox, placeCaptions, placeLabels, sheetEdge } from './labels';
import { axisLabels, choose, HEADROOM, hits, lineAround, shortCaption, skylineLayout, spread } from './layout';
import { specimenTowers } from './Skyline';
import { heroDatum, heroLabel, heroSize } from './TowerHero';
import { ease, inkWindow, rest, revealMs, T } from './timeline';

const SEEDS = ['1a2b3c4d', '9f04e7d1', '5ce81b07', '00000000', 'ffffffff'];
const make = (tier: (typeof TIER_IDS)[number], seed = SEEDS[0]!, u = 0.32, lod: 1 | 2 | 3 = 3, pitch = 149) =>
  towerGeometry({ tier, seed, u, pitch, lod });

describe('tower geometry', () => {
  it('puts the front roof exactly at the score, at every size', () => {
    for (const tier of SCORING_TIER_IDS)
      for (const seed of SEEDS)
        for (const [u, lod] of [
          [0.32, 3],
          [0.1754, 2],
          [0.04, 1],
        ] as const) {
          const g = make(tier, seed, u, lod);
          const { profit, floors } = TIERS[tier];
          expect(g.roofY).toBeCloseTo(-profit * u, 9);
          expect(Math.max(...g.masses.map((m) => m.f1))).toBe(floors);
          expect(Math.min(...g.glazing.flatMap((z) => z.ys))).toBeCloseTo(-profit * u, 9);
        }
  });

  it('draws the front roof line within half a pixel of the score', () => {
    for (const tier of SCORING_TIER_IDS) {
      const g = make(tier);
      const outline = g.ink
        .filter((p) => p.cls === 'L1')
        .map((p) => p.d)
        .join('');
      const level = [...outline.matchAll(/M(-?[\d.]+) (-?[\d.]+)C[^M]*? (-?[\d.]+) (-?[\d.]+)(?=M|$)/g)].filter(
        (m) =>
          Math.abs(Number(m[2]) - g.roofY) < 0.5 &&
          Math.abs(Number(m[4]) - g.roofY) < 0.5 &&
          Number(m[3]) - Number(m[1]) > 20,
      );
      expect(level.length, tier).toBeGreaterThan(0);
    }
  });

  it('is deterministic, and seeds differ', () => {
    for (const tier of SCORING_TIER_IDS) {
      expect(make(tier)).toEqual(make(tier));
      expect(make(tier, SEEDS[1]).ink).not.toEqual(make(tier).ink);
    }
  });

  it('has one pane per bay and storey', () => {
    for (const tier of SCORING_TIER_IDS)
      for (const z of make(tier).glazing) {
        const n = z.mass.bays * (z.mass.f1 - z.mass.f0);
        expect(z.kind).toHaveLength(n);
        expect(z.tone).toHaveLength(n);
      }
    expect(make('none').glazing).toHaveLength(0);
  });

  it('leaves about one pane in eight as paper, and more of them in the upper half', () => {
    let up = 0;
    let all = 0;
    for (const tier of ['offindex', 'edge', 'darkpool', 'fattail'] as const)
      for (let s = 0; s < 40; s++) {
        const g = make(tier, (s * 0x9e3779b).toString(16));
        const kinds = g.glazing.flatMap((z) => z.kind);
        const dry = kinds.filter((k) => k === PANE_DRY).length;
        expect(Math.abs(dry / kinds.length - DRY_SHARE)).toBeLessThan(0.03);
        for (const z of g.glazing)
          z.kind.forEach((k, i) => {
            if (k !== PANE_DRY) return;
            all++;
            if (z.mass.f0 + Math.floor(i / z.mass.bays) >= g.storeys / 2) up++;
          });
      }
    expect(up / all).toBeGreaterThan(0.5);
  });

  it('stops the scaffold clear of the $300 datum', () => {
    for (const seed of SEEDS) expect(-make('crowded', seed).topY / 0.32).toBeLessThan(290);
  });

  it('keeps the identity cues', () => {
    for (const seed of SEEDS) {
      const kinds = make('darkpool', seed).glazing.flatMap((z) => z.kind);
      expect(kinds.filter((k) => k === PANE_DARK).length / kinds.length).toBeGreaterThanOrEqual(0.3);
      const lit = make('fattail', seed)
        .glazing.flatMap((z) => z.kind)
        .filter((k) => k === PANE_LIT).length;
      expect(lit).toBeGreaterThanOrEqual(5);
      expect(lit).toBeLessThanOrEqual(9);
    }
    const spire = make('fattail');
    expect(spire.topY).toBeCloseTo(-(1_000 + SPIRE_RISE) * 0.32, 6);
    expect(make('crowded').ink.some((p) => p.cls === 'P')).toBe(true);
  });

  it('stays inside its plot', () => {
    for (const tier of TIER_IDS)
      for (const seed of SEEDS) {
        const g = make(tier, seed);
        expect(g.left).toBeGreaterThan(-149 / 2);
        expect(g.right).toBeLessThan(149 / 2 + 12);
      }
  });
});

describe('layout', () => {
  it('uses real pixels and keeps the spire on the sheet', () => {
    for (const [size, w, h] of [
      ['full', 1200, 488],
      ['full', 768, 300],
      ['compact', 390, 230],
      ['mini', 390, 56],
    ] as const) {
      const l = skylineLayout(size, w, h);
      expect(l.cx).toHaveLength(7);
      expect(l.axisX + l.axisW).toBeLessThanOrEqual(w + 8);
      expect(l.groundY - HEADROOM * l.u).toBeGreaterThanOrEqual(0);
    }
  });
  it('spreads labels by their gaps and moves them as little as possible', () => {
    const ys = spread([
      { y: 0, gap: 12 },
      { y: 5, gap: 12 },
      { y: 100, gap: 12 },
    ]);
    expect(ys).toEqual([-3.5, 8.5, 100]);
  });
  /** Every box the Stage gives the drawing, from the smallest phone to a large monitor. */
  const SHEETS = [
    ['full', 1200, 428],
    ['full', 1375, 531],
    ['full', 1060, 310],
    ['full', 1146, 358],
    ['full', 804, 300],
    ['full', 704, 500],
    ['full', 704, 260],
    ['full', 736, 272],
    ['compact', 1060, 170],
    ['compact', 844, 230],
    ['compact', 390, 324],
    ['compact', 390, 220],
    ['compact', 360, 220],
    ['compact', 320, 150],
    ['compact', 320, 220],
    ['compact', 290, 200],
  ] as const;
  it('keeps every roof label clear of the others, the axis and the edges, for every three neighbours', () => {
    for (const [size, w, h] of SHEETS) {
      const l = skylineLayout(size, w, h);
      const built = new Map(
        TIER_IDS.map((tier) => [tier, towerGeometry({ tier, seed: '5ce81b07', u: l.u, pitch: l.P, lod: l.lod })]),
      );
      const [sheet, axis] = [sheetEdge(l), axisBox(l)];
      for (const a of TIER_IDS)
        for (const b of TIER_IDS)
          for (const c of TIER_IDS) {
            // On the first plots, on the last ones, and all along the row.
            for (const row of [
              [a, b, c, null, null, null, null],
              [null, null, null, null, a, b, c],
              [a, b, c, a, b, c, a],
            ]) {
              const at = `${size} ${w}x${h} ${row.join(' ')}`;
              const { places, boxes } = placeLabels(
                l,
                row.map((t) => (t ? built.get(t)! : null)),
              );
              for (const p of boxes) {
                expect(p.x0 >= sheet.x0 && p.x1 <= sheet.x1 && p.y0 >= 0 && p.y1 <= l.h, `${at} leaves`).toBe(true);
                expect(hits(p, axis), `${at} axis`).toBe(false);
              }
              for (let i = 1; i < boxes.length; i++) {
                expect(hits(boxes[i - 1]!, boxes[i]!, 1), `${at} ${i}`).toBe(false);
                if (i > 1) expect(hits(boxes[i - 2]!, boxes[i]!, 1), `${at} ${i}`).toBe(false);
              }
              // The tier is named: always on narrow sheets, and in a row of equals.
              if (size === 'full' && (w < 860 || (a === b && b === c)))
                places.forEach((p, i) => {
                  const tier = row[i];
                  if (p && tier && tier !== 'none') expect(p.words.join(' '), at).toBe(TIERS[tier].name);
                });
            }
          }
      for (let avg = 0; avg <= 1_000; avg += 10) {
        const ys = axisLabels(l, avg);
        const tag = ys.pop()!;
        for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(12);
        for (const y of ys) expect(Math.abs(y - tag)).toBeGreaterThanOrEqual(14);
        expect(tag).toBeLessThanOrEqual(l.groundY - 14);
        // Roof labels keep clear of the figures wherever the average pushes them.
        expect(Math.min(...ys) - 7).toBeGreaterThanOrEqual(axis.y0);
        // The tag stands under the upper edge as well.
        expect(Math.min(...ys, tag)).toBeGreaterThanOrEqual(9);
      }
    }
    // Thousands of sheets: seconds on a loaded machine.
  }, 60_000);
  it('keeps every caption clear of the others and of the edges, and cuts none that fits', () => {
    const TEXTS = [
      'Gold',
      'Semi-supervised learning',
      'Nicolas Bourbaki',
      'Restricted Boltzmann machine',
      'No Fill',
      'Tristan da Cunha',
      'WeWork: Or the Making and Breaking of a $47 Billion Unicorn',
      'Coriolanus',
      'Llanfairpwllgwyngyllgogerychwyrndrobwll',
    ];
    for (const [size, w, h] of SHEETS) {
      if (size !== 'full') continue;
      const l = skylineLayout(size, w, h);
      for (const a of TEXTS)
        for (const b of TEXTS)
          for (const c of TEXTS)
            for (const row of [
              [a, b, c, '', '', '', ''],
              ['', '', '', '', a, b, c],
              [a, b, c, a, b, c, a],
            ]) {
              const boxes = placeCaptions(l, row).flatMap((q) => (q ? [q.box] : []));
              const at = `${w}x${h} ${row.join(' | ')}`;
              for (const p of boxes) {
                expect(p.x0, at).toBeGreaterThanOrEqual(sheetEdge(l).x0);
                expect(p.x1, at).toBeLessThanOrEqual(l.axisX + 24);
                expect(p.y1, at).toBeLessThanOrEqual(l.h);
                // Clearly under its own plot, never a heading over three.
                expect(p.x1 - p.x0, at).toBeLessThanOrEqual(l.P * 1.76);
              }
              for (let i = 0; i < boxes.length; i++)
                for (let j = 0; j < i; j++) {
                  const [p, q] = [boxes[j]!, boxes[i]!];
                  expect(p.x1 + 12 <= q.x0 || p.y1 <= q.y0 || q.y1 <= p.y0, at).toBe(true);
                }
            }
    }
    // Under 1000 px the window ends 32 px beside a drawing of up to 936 px.
    for (const w of [860, 896, 936]) {
      const first = placeCaptions(skylineLayout('full', w, 272), Array(7).fill('Texas Pacific Land Corporation'))[0];
      expect(first!.box.x0, `${w}`).toBeGreaterThan(-32);
    }
    const read = (w: number, h: number, row: string[]) =>
      placeCaptions(skylineLayout('full', w, h), row).map((q) => q?.lines.join(' ') ?? '');
    // Seen cut or run together in QA at 1280 px.
    for (const row of [
      ['', '', '', '', '', 'Semi-supervised learning', 'Nicolas Bourbaki'],
      ['Bull', 'Gold', 'Restricted Boltzmann machine', 'Hipparchus', 'Wake-sleep algorithm', 'Oboe', 'Euler'],
    ])
      expect(read(1060, 310, row)).toEqual(row);
    // The same at 768 and 1024 px, on two pairs of rows.
    const answers = ['Average true range', 'Russian financial crisis of 1998', 'Semi-supervised learning'];
    for (const [w, h] of [
      [704, 290],
      [760, 358],
    ] as const)
      expect(read(w, h, ['No Fill', 'Robinhood', 'Big Mac Index', ...answers, 'Nicolas Bourbaki']).slice(3, 6)).toEqual(
        answers,
      );
  }, 60_000);
  it('keeps the lettering of a hero inside its box, for every tier and window', () => {
    for (let h = 128; h <= 420; h += 4)
      for (const tier of SCORING_TIER_IDS)
        for (const seed of SEEDS) {
          const { u, P, w, h: box } = heroSize(h);
          const g = towerGeometry({ tier, seed, u, pitch: P, lod: u >= 0.15 ? 3 : 2 });
          const { box: b } = heroLabel(g, h);
          const x = Math.round(P * 0.78);
          expect(x + b.x0, `${tier} ${h}`).toBeGreaterThanOrEqual(0);
          expect(x + b.x1, `${tier} ${h}`).toBeLessThan(w - 64);
          expect(box - 18 + b.y0, `${tier} ${h}`).toBeGreaterThanOrEqual(0);
        }
    for (const h of [200, 257, 380]) expect(heroSize(heroDatum(h)).h).toBeLessThanOrEqual(h);
  });
  it('chooses the cheapest options that do not clash, two plots apart as well', () => {
    const pickAll = (opts: number[][]) =>
      choose(
        opts,
        (q) => q,
        (a, b) => a === b,
      );
    expect(pickAll([[1], [1, 2], [1, 2, 3]])).toEqual([1, 2, 3]);
    expect(pickAll([[1, 2], [1], [2, 5]])).toEqual([2, 1, 5]);
    expect(pickAll([])).toEqual([]);
  });
  it('gives a tall sheet to the towers', () => {
    // Every screen at 1440x900: the jackpot is close to 300 px tall.
    expect(skylineLayout('full', 1200, 428).u * MAX_PROFIT_PER_ROUND).toBeGreaterThanOrEqual(290);
    expect(skylineLayout('full', 1375, 672).u * MAX_PROFIT_PER_ROUND).toBeGreaterThan(450);
  });
  it('breaks a line around boxes', () => {
    const box = (x0: number, x1: number) => ({ x0, x1, y0: 0, y1: 10 });
    expect(lineAround(0, 100, 5, [box(60, 70), box(20, 30)], 5)).toEqual([
      [0, 15],
      [35, 55],
      [75, 100],
    ]);
    expect(lineAround(0, 100, 50, [box(20, 30)])).toEqual([[0, 100]]);
  });
  it('shortens captions', () => {
    expect(shortCaption('Tristan da Cunha dollar')).toBe('Tristan da Cunh…');
    expect(shortCaption('Gold')).toBe('Gold');
  });
});

describe('timeline', () => {
  it('sets the finished towers back while a new one goes up, and ends with a whole sheet', () => {
    expect(rest(0, T.end)).toBe(1);
    expect(rest(900, T.end)).toBeCloseTo(0.4);
    expect(rest(T.end - 20, T.end)).toBe(1);
    expect(rest(200, T.noneEnd)).toBe(1);
  });
  it('ends every ink stroke before the build ends', () => {
    for (const tier of TIER_IDS) {
      const g = make(tier);
      for (const p of g.ink) {
        const [a, b] = inkWindow(p, tier, g.storeys, 20);
        expect(b).toBeGreaterThan(a);
        expect(b).toBeLessThanOrEqual(revealMs(tier));
      }
    }
    // Tier name and figure come together: the figure alone would give the tier away.
    expect(T.countA).toBe(T.nameA);
    expect(T.ftCountA).toBe(T.ftNameA);
    expect(T.countB).toBeLessThan(T.end);
    expect(T.ftCountB).toBeLessThan(T.ftEnd);
    expect(Math.max(T.crossD - T.end, T.ftCrossD - T.ftEnd)).toBeLessThan(0);
    expect(T.end).toBeLessThanOrEqual(1800);
    expect(T.ftEnd).toBeLessThanOrEqual(2800);
    expect(T.specimenEnd).toBeLessThanOrEqual(1600);
  });
  it('eases from 0 to 1 without going back', () => {
    let last = 0;
    for (let i = 0; i <= 50; i++) {
      const v = ease(i / 50);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
    expect(last).toBe(1);
  });
  it('gives the same specimen all day', () => {
    expect(specimenTowers('2026-12-24')).toEqual(specimenTowers('2026-12-24'));
    expect(specimenTowers('2026-12-24')).toHaveLength(7);
  });
});

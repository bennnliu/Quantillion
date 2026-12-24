import { MAX_PROFIT_PER_ROUND, SCORING_TIER_IDS, TIER_IDS, TIERS } from '@quantillion/shared';
import { describe, expect, it } from 'vitest';
import { DRY_SHARE, PANE_DARK, PANE_DRY, PANE_LIT, SPIRE_RISE, towerGeometry } from './geometry';
import { axisLabels } from './Axis';
import { labelOptions, placeLabels } from './labels';
import { hits, lineAround, shortCaption, skylineLayout, spread, wrapCaption } from './layout';
import { specimenTowers } from './Skyline';
import { heroSize } from './TowerHero';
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
    expect(make('miss').glazing).toHaveLength(0);
  });

  it('leaves about one pane in eight as paper, and more of them in the upper half', () => {
    let up = 0;
    let all = 0;
    for (const tier of ['uncommon', 'rare', 'veryrare', 'jackpot'] as const)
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
    for (const seed of SEEDS) expect(-make('popular', seed).topY / 0.32).toBeLessThan(290);
  });

  it('keeps the identity cues', () => {
    for (const seed of SEEDS) {
      const kinds = make('veryrare', seed).glazing.flatMap((z) => z.kind);
      expect(kinds.filter((k) => k === PANE_DARK).length / kinds.length).toBeGreaterThanOrEqual(0.3);
      const lit = make('jackpot', seed)
        .glazing.flatMap((z) => z.kind)
        .filter((k) => k === PANE_LIT).length;
      expect(lit).toBeGreaterThanOrEqual(5);
      expect(lit).toBeLessThanOrEqual(9);
    }
    const spire = make('jackpot');
    expect(spire.topY).toBeCloseTo(-(1_000 + SPIRE_RISE) * 0.32, 6);
    expect(make('popular').ink.some((p) => p.cls === 'P')).toBe(true);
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
      expect(l.groundY - 1_250 * l.u).toBeGreaterThanOrEqual(0);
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
  it('never lets labels touch, on the roofs or on the axis', () => {
    const ids = SCORING_TIER_IDS;
    for (const [size, w, h] of [
      ['full', 1200, 488],
      ['full', 704, 300],
      ['full', 768, 300],
      ['compact', 1120, 210],
      ['compact', 390, 200],
      ['compact', 320, 200],
    ] as const) {
      const l = skylineLayout(size, w, h);
      for (let k = 0; k < 120; k++) {
        // One Jackpot at most: several in a row have a test of their own.
        const jackpot = k % 8;
        const geos = l.cx.map((_, i) =>
          towerGeometry({
            tier: i === jackpot ? 'jackpot' : ids[(k * 7 + i * (1 + (k % 5))) % 5]!,
            seed: `${k}${i}`,
            u: l.u,
            pitch: l.P,
            lod: l.lod,
          }),
        );
        const { boxes } = placeLabels(l, geos);
        for (let i = 1; i < boxes.length; i++) expect(hits(boxes[i - 1]!, boxes[i]!), `${size} ${w} ${k}`).toBe(false);
      }
      for (let avg = 0; avg <= 1_000; avg += 10) {
        const ys = axisLabels(l, avg);
        const tag = ys.pop()!;
        for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(12);
        for (const y of ys) expect(Math.abs(y - tag)).toBeGreaterThanOrEqual(14);
        expect(tag).toBeLessThanOrEqual(l.groundY - 14);
      }
    }
    // Hundreds of drawings: seconds on a loaded machine.
  }, 20_000);
  it('writes the tier on one line above seven jackpots, inside the sheet', () => {
    for (const [w, h] of [
      [1200, 500],
      [1200, 400],
      [1060, 380],
      [1060, 300],
    ] as const) {
      const l = skylineLayout('full', w, h);
      const geos = l.cx.map((_, i) => towerGeometry({ tier: 'jackpot', seed: `${i}`, u: l.u, pitch: l.P, lod: l.lod }));
      const { places, boxes } = placeLabels(l, geos);
      for (const p of places) expect(p!.words, `${w}x${h}`).toEqual(['Jackpot']);
      expect(boxes.at(-1)!.x1).toBeLessThan(l.axisX);
      expect(boxes[0]!.x0).toBeGreaterThan(-60);
    }
  });
  it('fits "$1,000" beside every spire of a perfect sheet on the narrowest phone', () => {
    for (const w of [320, 390]) {
      const l = skylineLayout('compact', w, 200);
      const geos = l.cx.map((_, i) => towerGeometry({ tier: 'jackpot', seed: `${i}`, u: l.u, pitch: l.P, lod: l.lod }));
      const { boxes } = placeLabels(l, geos);
      for (let i = 1; i < boxes.length; i++) expect(hits(boxes[i - 1]!, boxes[i]!), `${w} ${i}`).toBe(false);
    }
  });
  it('keeps the lettering of a small hero inside its box', () => {
    for (const h of [128, 131, 150, 200, 290])
      for (const tier of ['veryrare', 'rare'] as const) {
        const { u, P, h: box } = heroSize(h);
        const g = towerGeometry({ tier, seed: 'b7a90e15', u, pitch: P, lod: u >= 0.15 ? 3 : 2 });
        expect(box - 18 + labelOptions(g, 'hero')[0]!.box.y0, `${tier} ${h}`).toBeGreaterThanOrEqual(0);
      }
  });
  it('gives a tall sheet to the towers', () => {
    // Reveal at 1440x900: the jackpot is at least 320 px tall.
    expect(skylineLayout('full', 1200, 500).u * MAX_PROFIT_PER_ROUND).toBeGreaterThanOrEqual(320);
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
  it('wraps captions on two lines and cuts only the second', () => {
    expect(wrapCaption('Tristan da Cunha', 21)).toEqual(['Tristan da Cunha']);
    expect(wrapCaption('Tristan da Cunha', 11)).toEqual(['Tristan da', 'Cunha']);
    expect(wrapCaption('Counterparty risk', 11)).toEqual(['Counterpar-', 'ty risk']);
    expect(wrapCaption('Democratic Republic of the Congo', 11)[1]!.length).toBeLessThanOrEqual(11);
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
    expect(rest(200, T.missEnd)).toBe(1);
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
    expect(T.countB).toBeLessThanOrEqual(T.nameA);
    expect(T.jackpotCountB).toBeLessThanOrEqual(T.jackpotNameA);
    expect(Math.max(T.crossD - T.end, T.jackpotCrossD - T.jackpotEnd)).toBeLessThan(0);
    expect(T.end).toBeLessThanOrEqual(1800);
    expect(T.jackpotEnd).toBeLessThanOrEqual(2800);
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

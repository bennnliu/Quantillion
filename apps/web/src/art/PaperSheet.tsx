import { dayLabel, formatMoney, PROFIT_PER_FLOOR, sheetNoFor } from '@quantillion/shared';
import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';
import { fields } from './noise';
import { clamp, mulberry32, seedNumber } from './rng';
import { INK, INK2, MONO, PAPER } from './tokens';

export interface PaperSheetProps {
  children?: ReactNode;
  /** YYYY-MM-DD: seeds the cloud wash and fills the title block. Without it the block shows only name and scale. */
  dayId?: string;
  /** Replaces the sheet line of the title block (practice). */
  sheetLabel?: string;
  /** Centre and size of the grid-free area behind the prompt, CSS lengths. */
  clear?: { x?: string; y?: string; w?: string; h?: string };
  /** Hide the frame and title block. They are always hidden under 768 px. */
  frame?: boolean;
}

let grainUrl: string | null = null;
function grain(): string {
  if (grainUrl) return grainUrl;
  const n = 256;
  const c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const x = c.getContext('2d');
  if (!x) return '';
  const im = x.createImageData(n, n);
  const r = mulberry32(31);
  const { g } = fields();
  for (let i = 0; i < n * n; i++) {
    const v = 0.5 * r() + 0.5 * g[((Math.floor(i / n) * 2) & 511) * 512 + (((i % n) * 2) & 511)]!;
    im.data[i * 4] = 60;
    im.data[i * 4 + 1] = 58;
    im.data[i * 4 + 2] = 50;
    im.data[i * 4 + 3] = v > 0.54 ? (v - 0.54) * 42 : 0;
  }
  x.putImageData(im, 0, 0);
  grainUrl = `url(${c.toDataURL()})`;
  return grainUrl;
}

/**
 * Thin grey-blue washes dragged across the sheet, painted small and stretched. Long soft sweeps at one angle,
 * two tones, lifted holes, and here and there an edge that dried before it could blend.
 */
function clouds(seed: number): string {
  const w = 640;
  const h = 420;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d');
  if (!x) return '';
  const { a, b, g } = fields();
  const r = mulberry32(seed);
  const tilt = (0.16 + 0.3 * r()) * (r() < 0.5 ? -1 : 1);
  const blobs = Array.from({ length: 7 }, (_, i) => {
    // Upper corners first, then smaller ones along the top and down the sides.
    const left = i % 2 === 0;
    const small = i > 1;
    return {
      x: w * (small ? r() : left ? 0.02 + 0.16 * r() : 0.84 + 0.16 * r()),
      y: h * (small ? 0.02 + 0.5 * r() ** 1.6 : 0.08 + 0.28 * r()),
      rx: w * (small ? 0.09 + 0.15 * r() : 0.24 + 0.14 * r()),
      ry: h * (small ? 0.05 + 0.1 * r() : 0.2 + 0.14 * r()),
      k: small ? 0.35 + 0.5 * r() : 0.75 + 0.25 * r(),
      warm: r(),
      hard: r() < 0.3,
    };
  });
  const ox = Math.floor(r() * 512);
  const im = x.createImageData(w, h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = (((j * 0.7) | 0) & 511) * 512 + (((i * 0.7 + ox) | 0) & 511);
      // Slow noise, sampled wide along the stroke, bends everything.
      const m = (((j * 0.33 + i * 0.05) | 0) & 511) * 512 + (((i * 0.19 + ox * 2) | 0) & 511);
      const na = a[k]!;
      const sa = a[m]!;
      const sb = b[m]!;
      let den = 0;
      let tone = 0;
      for (const o of blobs) {
        const ux = i - o.x;
        const uy = j - o.y - ux * tilt;
        const dx = (ux + (sa - 0.5) * 190 + (na - 0.5) * 26) / o.rx;
        const dy = (uy + (sb - 0.5) * 130 + (na - 0.5) * 20) / o.ry;
        const q = 1 - (dx * dx + dy * dy) * 0.62;
        if (q <= 0) continue;
        const s = q * q * (3 - 2 * q) * o.k;
        const v = s + (o.hard && sb < 0.5 ? Math.exp(-q * 26) * 0.14 * clamp((0.5 - sb) * 8, 0, 1) : 0);
        den += v * (1 - den * 0.45);
        tone += v * o.warm;
      }
      if (den <= 0.002) continue;
      const lift = 0.45 + 0.75 * sa + 0.25 * (na - 0.5);
      const t = tone / den;
      const o = (j * w + i) * 4;
      im.data[o] = 146 + 22 * t;
      im.data[o + 1] = 172 + 4 * t;
      im.data[o + 2] = 200 - 8 * t;
      im.data[o + 3] = 255 * clamp(den * 0.36 * lift, 0, 0.34) * (0.9 + 0.2 * g[k]!);
    }
  }
  x.putImageData(im, 0, 0);
  return `url(${c.toDataURL()})`;
}

const layer: CSSProperties = { position: 'absolute', inset: 0, pointerEvents: 'none' };

export function PaperSheet({ children, dayId, sheetLabel, clear, frame = true }: PaperSheetProps) {
  const [tile, setTile] = useState('');
  const [wash, setWash] = useState('');
  useEffect(() => {
    setWash(clouds(seedNumber((dayId ?? 'sheet').replaceAll('-', ''))));
    setTile(grain());
  }, [dayId]);
  const { x = '50%', y = '232px', w = '520px', h = '170px' } = clear ?? {};
  const mask = `radial-gradient(ellipse ${w} ${h} at ${x} ${y}, transparent 0 62%, #000 100%)`;
  // The clouds stay well clear of the lettering, further out than the grid.
  const sky = `radial-gradient(ellipse calc(${w} * 1.35) calc(${h} * 1.45) at ${x} ${y}, transparent 0 48%, #000 100%)`;
  const line = (c: string, s: number) =>
    `linear-gradient(to right, ${c} 1px, transparent 1px) 0 0 / ${s}px ${s}px, linear-gradient(to bottom, ${c} 1px, transparent 1px) 0 0 / ${s}px ${s}px`;
  return (
    <div
      className="q-paper"
      style={{ position: 'relative', minHeight: '100%', background: PAPER, isolation: 'isolate' }}
    >
      <style>
        {
          '.q-paper-frame{display:none}@media (min-width:768px){.q-paper-frame{display:block}}.q-title-block{display:grid}'
        }
      </style>
      {/*
       * One opaque layer of its own. The clouds are an image and not a canvas: a canvas inside would split the sheet
       * into layers whose masks and blending the browser works out again for every frame of an animation above it.
       */}
      <div aria-hidden style={{ ...layer, zIndex: -1, overflow: 'hidden', background: PAPER, willChange: 'transform' }}>
        <div
          style={{
            ...layer,
            bottom: 'auto',
            height: 'min(100%, 900px)',
            background: wash ? `${wash} center / cover no-repeat` : undefined,
            maskImage: sky,
            WebkitMaskImage: sky,
          }}
        />
        <div
          style={{
            ...layer,
            background: `${line('rgba(178,191,206,.36)', 40)}, ${line('rgba(190,202,214,.24)', 8)}`,
            maskImage: mask,
            WebkitMaskImage: mask,
          }}
        />
        <div style={{ ...layer, backgroundImage: tile || undefined, mixBlendMode: 'multiply' }} />
        {frame && (
          <div className="q-paper-frame">
            <div style={{ position: 'absolute', inset: 16, border: `1px solid ${INK}` }} />
            <div style={{ position: 'absolute', inset: 20, border: `0.5px solid ${INK}`, opacity: 0.6 }} />
            {/* Centring marks, as on a printed sheet. */}
            <svg style={{ ...layer, width: '100%', height: '100%' }} aria-hidden>
              {[
                ['50%', '0', 0, 10, 0, 22],
                ['50%', '100%', 0, -10, 0, -22],
                ['0', '50%', 10, 0, 22, 0],
                ['100%', '50%', -10, 0, -22, 0],
              ].map(([cx, cy, x1, y1, x2, y2]) => (
                <svg key={`${cx}${cy}`} x={cx} y={cy} overflow="visible" aria-hidden>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={INK} strokeWidth={1.4} />
                </svg>
              ))}
            </svg>
            <div
              className="q-title-block"
              style={{
                position: 'absolute',
                right: 20,
                bottom: 20,
                width: 232,
                height: 60,
                background: PAPER,
                color: INK2,
                borderTop: `1px solid ${INK}`,
                borderLeft: `1px solid ${INK}`,
                gridTemplateRows: '1fr 1fr 1fr',
                fontFamily: MONO,
                fontSize: 11,
                lineHeight: '19px',
                letterSpacing: '0.02em',
                whiteSpace: 'nowrap',
              }}
            >
              <div style={{ padding: '0 8px', color: INK, fontWeight: 600, letterSpacing: '0.22em' }}>QUANTILLION</div>
              <div style={{ padding: '0 8px', borderTop: `0.5px solid ${INK}` }}>
                {sheetLabel ??
                  (dayId ? `SHEET No. ${sheetNoFor(dayId)} · ${dayLabel(dayId)}` : 'SEVEN PLOTS, ONE SHEET')}
              </div>
              <div style={{ padding: '0 8px', borderTop: `0.5px solid ${INK}` }}>
                SCALE 1 FLOOR = {formatMoney(PROFIT_PER_FLOOR)}
              </div>
            </div>
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

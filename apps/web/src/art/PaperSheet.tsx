import { dayLabel, sheetNoFor } from '@quantillion/shared';
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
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

/** Soft grey-blue clouds with a few dried edges, painted small and stretched over the sheet. */
function clouds(c: HTMLCanvasElement, seed: number) {
  const w = 640;
  const h = 420;
  c.width = w;
  c.height = h;
  const x = c.getContext('2d');
  if (!x) return;
  const { a, b, g } = fields();
  const r = mulberry32(seed);
  const n = 4 + Math.floor(r() * 2);
  const blobs = Array.from({ length: n }, (_, i) => ({
    x: w * ((i + 0.1 + 0.8 * r()) / n),
    // Clear of the middle, where the prompt sits.
    y: h * (i === 0 || i === n - 1 ? 0.12 + 0.3 * r() : 0.02 + 0.07 * r()),
    rx: w * (0.14 + 0.1 * r()),
    ry: h * (0.12 + 0.1 * r()),
    k: 0.6 + 0.4 * r(),
  }));
  const ox = Math.floor(r() * 512);
  const im = x.createImageData(w, h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = (((j * 0.8) | 0) & 511) * 512 + (((i * 0.8 + ox) | 0) & 511);
      const na = a[k]!;
      const nb = b[k]!;
      let v = 0;
      for (const o of blobs) {
        const dx = (i + (na - 0.5) * 110 - o.x) / o.rx;
        const dy = (j + (nb - 0.5) * 90 - o.y) / o.ry;
        const q = 1 - (dx * dx + dy * dy);
        if (q > 0) v = Math.max(v, q * o.k);
      }
      if (v <= 0) continue;
      const soft = nb > 0.5 ? 0.5 : 0.06;
      const m = clamp(v / soft, 0, 1);
      const rim = nb <= 0.5 ? Math.exp(-v * 14) * 0.5 : 0;
      const o = (j * w + i) * 4;
      im.data[o] = 154;
      im.data[o + 1] = 178;
      im.data[o + 2] = 203;
      im.data[o + 3] = 255 * clamp(m * (0.08 + 0.2 * v * (0.4 + na) + 0.12 * rim), 0, 0.3) * (0.88 + 0.24 * g[k]!);
    }
  }
  x.putImageData(im, 0, 0);
}

const layer: CSSProperties = { position: 'absolute', inset: 0, pointerEvents: 'none' };

export function PaperSheet({ children, dayId, sheetLabel, clear, frame = true }: PaperSheetProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tile, setTile] = useState('');
  useEffect(() => {
    if (canvas.current) clouds(canvas.current, seedNumber((dayId ?? 'sheet').replaceAll('-', '')));
    setTile(grain());
  }, [dayId]);
  const { x = '50%', y = '232px', w = '520px', h = '170px' } = clear ?? {};
  const mask = `radial-gradient(ellipse ${w} ${h} at ${x} ${y}, transparent 0 62%, #000 100%)`;
  const line = (c: string, s: number) =>
    `linear-gradient(to right, ${c} 1px, transparent 1px) 0 0 / ${s}px ${s}px, linear-gradient(to bottom, ${c} 1px, transparent 1px) 0 0 / ${s}px ${s}px`;
  return (
    <div
      className="q-paper"
      style={{ position: 'relative', minHeight: '100%', background: PAPER, isolation: 'isolate' }}
    >
      <style>{'.q-paper-frame{display:none}@media (min-width:768px){.q-paper-frame{display:block}}'}</style>
      <div aria-hidden style={{ ...layer, zIndex: -1, overflow: 'hidden' }}>
        <canvas ref={canvas} style={{ ...layer, width: '100%', height: 'min(100%, 900px)' }} />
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
                display: 'grid',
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
              <div style={{ padding: '0 8px', borderTop: `0.5px solid ${INK}` }}>SCALE 1 FLOOR = 5 bps</div>
            </div>
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

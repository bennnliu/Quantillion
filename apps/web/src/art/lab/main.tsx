import '@fontsource-variable/newsreader';
import '@fontsource/architects-daughter';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import { TIER_IDS, TIERS, type TierId } from '@quantillion/shared';
import { type ReactNode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PaperSheet, Skyline, type SkylineProps, type SkylineTower, TierGlyph, TowerHero } from '..';
import { ArtClock } from '../useBuild';

const q = new URLSearchParams(location.search);
const view = q.get('view') ?? 'skyline';
const tier = (q.get('tier') ?? 'edge') as TierId;
const DAY = '2026-12-24';
const SEEDS = ['1a2b3c4d', '9f04e7d1', '5ce81b07'];

const SETS: Record<string, Array<[TierId, string, string]>> = {
  a: [
    ['consensus', '1a2b3c4d', 'US dollar'],
    ['edge', '7c1d90aa', 'Botswana pula'],
    ['offindex', '3b77f012', 'Swedish krona'],
    ['darkpool', 'c0ffee11', 'Samoan tala'],
    ['crowded', '55aa1290', 'Bitcoin'],
    ['offindex', 'e41b0c77', 'Straddle'],
    ['edge', '0d9e2b41', 'Lean hogs'],
  ],
  b: [
    ['offindex', '91be22f0', 'Cocoa'],
    ['darkpool', '4410acde', 'Tenge'],
    ['none', '00000001', ''],
    ['fattail', 'f00d5eed', 'Tristan da Cunha dollar'],
    ['consensus', '2c61d7b3', 'Gold'],
    ['edge', 'b7a90e15', 'Gamma'],
    ['crowded', '6e2f8d04', 'Tulips'],
  ],
  // Worst case for lettering: low average, neighbours of equal height, long answers, Fat Tail against the axis.
  d: [
    ['consensus', '3c61a7b3', 'Counterparty risk'],
    ['crowded', '5a2f8d14', 'Collateralised debt obligation'],
    ['crowded', '99ab8d04', 'Tristan da Cunha'],
    ['consensus', '77c61d7b', 'Gold'],
    ['none', '00000002', 'No Fill'],
    ['none', '00000003', 'No Fill'],
    ['consensus', '01c6d7b3', 'Apple'],
  ],
  e: [
    ['offindex', '21be22f0', 'Cocoa'],
    ['none', '00000005', 'No Fill'],
    ['edge', 'a7a90e15', 'Democratic Republic of the Congo'],
    ['crowded', '1e2f8d04', 'Tulips'],
    ['offindex', '01be22f0', 'Vanuatu vatu'],
    ['darkpool', '5410acde', 'Tenge'],
    ['fattail', 'a00d5eed', 'Turk’s Head'],
  ],
  c: [
    ['edge', '12fe45a9', 'Rapeseed'],
    ['consensus', '8d3b6c20', 'Apple'],
    ['darkpool', 'a9015f7e', 'Vanna'],
    ['crowded', '77c4e1b8', 'GameStop'],
  ],
};
const towersOf = (set: string): SkylineTower[] =>
  Array.from({ length: 7 }, (_, index) => {
    const s = SETS[set]![index];
    if (!s) return { index, state: index === SETS[set]!.length ? 'active' : 'empty' };
    return { index, state: 'built', tier: s[0], seed: s[1], ...(s[2] ? { caption: s[2] } : {}) };
  });
const mean = (ts: SkylineTower[]) => {
  const b = ts.filter((t) => t.tier);
  return b.length ? b.reduce((n, t) => n + TIERS[t.tier!].profit, 0) / b.length : null;
};
const base = (set: string): SkylineProps => ({
  towers: towersOf(set),
  size: 'full',
  revealIndex: null,
  skipToken: 0,
  average: mean(towersOf(set)),
  reducedMotion: q.has('reduced'),
});

function Box({ w, h, children }: { w: number | string; h: number; children: ReactNode }) {
  return <div style={{ position: 'relative', width: w, height: h, margin: '0 auto' }}>{children}</div>;
}
/** Full viewport, drawing at the foot of the sheet like the real screens. */
function Page({ children, foot = 28 }: { children?: ReactNode; foot?: number }) {
  return (
    <div style={{ height: '100vh' }}>
      <PaperSheet dayId={DAY}>
        <div
          style={{
            height: '100vh',
            boxSizing: 'border-box',
            padding: `0 40px ${foot}px`,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-end',
          }}
        >
          {children}
        </div>
      </PaperSheet>
    </div>
  );
}

function Motion() {
  const [n, setN] = useState(0);
  const [skip, setSkip] = useState(0);
  const [log, setLog] = useState('');
  const hero = q.has('hero');
  const ts = towersOf('c').map((t) =>
    t.index === 4
      ? { index: 4, state: 'built' as const, tier, seed: q.get('seed') ?? 'b7a90e15', caption: 'New answer' }
      : t,
  );
  return (
    <Page foot={92}>
      {!q.has('t') && (
        <p style={{ fontFamily: 'monospace', position: 'absolute', top: 30, left: 40 }}>
          {TIER_IDS.map((t) => (
            <a key={t} href={`?view=motion&tier=${t}`} style={{ marginRight: 10 }}>
              {t}
            </a>
          ))}
          <button type="button" id="replay" onClick={() => setN(n + 1)}>
            replay
          </button>
          <button type="button" id="skip" onClick={() => setSkip(skip + 1)}>
            skip
          </button>
          <span id="log">{log}</span>
        </p>
      )}
      {hero ? (
        <TowerHero
          key={n}
          tier={tier}
          seed="b7a90e15"
          animate
          skipToken={skip}
          reducedMotion={q.has('reduced')}
          heightPx={320}
          onDone={() => setLog('done')}
        />
      ) : (
        <Box w="100%" h={Number(q.get('h') ?? 488)}>
          <Skyline
            {...base('c')}
            key={n}
            towers={ts}
            average={mean(ts)}
            revealIndex={4}
            skipToken={skip}
            onRevealDone={(i) => setLog(`done ${i}`)}
          />
        </Box>
      )}
    </Page>
  );
}

function View() {
  switch (view) {
    case 'tiers':
      return (
        <PaperSheet frame={false} clear={{ w: '1px', h: '1px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(7, 1fr)',
              padding: '18px 6px',
              zoom: 0.76,
              justifyItems: 'stretch',
            }}
          >
            {SEEDS.flatMap((s) => TIER_IDS.map((t) => <Zoomless key={s + t} tier={t} seed={s} />))}
          </div>
        </PaperSheet>
      );
    case 'hero':
      return (
        <PaperSheet frame={false} clear={{ w: '1px', h: '1px' }}>
          <div style={{ padding: '20px 0' }}>
            <TowerHero
              tier={tier}
              seed={q.get('seed') ?? 'b7a90e15'}
              animate={false}
              skipToken={0}
              reducedMotion={false}
              heightPx={Number(q.get('h') ?? 480)}
            />
          </div>
        </PaperSheet>
      );
    case 'motion':
      return <Motion />;
    case 'paper':
      return <Page />;
    case 'sizes':
      return (
        <PaperSheet frame={false}>
          <Box w={q.get('w') ? Number(q.get('w')) : 390} h={230}>
            <Skyline {...base('b')} size="compact" />
          </Box>
          <Box w={q.get('w') ? Number(q.get('w')) : 390} h={230}>
            <Skyline {...base('c')} size="compact" />
          </Box>
          <Box w={q.get('w') ? Number(q.get('w')) : 390} h={56}>
            <Skyline {...base('b')} size="mini" />
          </Box>
          <Box w={q.get('w') ? Number(q.get('w')) : 390} h={56}>
            <Skyline {...base('c')} size="mini" />
          </Box>
          <div style={{ display: 'flex', gap: 14, padding: 16, alignItems: 'end' }}>
            {TIER_IDS.map((t) => (
              <TierGlyph key={t} tier={t} size={32} title={TIERS[t].name} />
            ))}
          </div>
          <div style={{ display: 'flex', gap: 14, padding: 16, alignItems: 'end' }}>
            {TIER_IDS.map((t) => (
              <TierGlyph key={t} tier={t} size={18} />
            ))}
          </div>
        </PaperSheet>
      );
    case 'landing':
      return (
        <Page foot={92}>
          <Box w="100%" h={Number(q.get('h') ?? 488)}>
            <Landing />
          </Box>
        </Page>
      );
    default: {
      const size = (q.get('size') ?? 'full') as SkylineProps['size'];
      const h = Number(q.get('h') ?? 488);
      if (size !== 'full') {
        return (
          <PaperSheet frame={false}>
            <Box w="100%" h={h}>
              <Skyline {...base(q.get('set') ?? 'a')} size={size} />
            </Box>
          </PaperSheet>
        );
      }
      return (
        <Page foot={Number(q.get('foot') ?? 92)}>
          <Box w="100%" h={h}>
            <Skyline {...base(q.get('set') ?? 'a')} drawAverage={q.has('sweep')} />
          </Box>
        </Page>
      );
    }
  }
}
function Zoomless({ tier: t, seed }: { tier: TierId; seed: string }) {
  return (
    <div style={{ margin: '0 -70px' }}>
      <TowerHero tier={t} seed={seed} animate={false} skipToken={0} reducedMotion={false} heightPx={230} />
    </div>
  );
}
function Landing() {
  const [on, setOn] = useState(true);
  return (
    <>
      <button
        type="button"
        id="start"
        style={{ position: 'absolute', top: -40 }}
        hidden={q.has('t')}
        onClick={() => setOn(!on)}
      >
        start
      </button>
      <Skyline
        {...base('c')}
        size={(q.get('size') ?? 'full') as SkylineProps['size']}
        towers={towersOf('c').map((t) => ({ index: t.index, state: t.index ? 'empty' : 'active' }))}
        average={null}
        specimen={on ? { dayId: q.get('day') ?? DAY } : null}
      />
    </>
  );
}

const t = q.get('t');
const app = <View />;
createRoot(document.getElementById('root')!).render(
  t === null ? app : <ArtClock value={{ t: Number(t) }}>{app}</ArtClock>,
);

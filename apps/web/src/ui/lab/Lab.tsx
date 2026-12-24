import { formatGain, formatMoney, TIERS, type TierId } from '@quantillion/shared';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Banner,
  Chip,
  type Column,
  CommandStrip,
  type CommandStripHandle,
  type CommandStripProps,
  DataTable,
  Dialog,
  KeycapButton,
  OptionText,
  ProgressPips,
  Quoted,
  SearchField,
  StatusLine,
  type StatusLineProps,
  type StripSignal,
  TimerLine,
  useIsPhone,
  useVisualViewport,
} from '../index';

const params = new URLSearchParams(location.search);
const PROMPT = 'Name a river that flows through more than one country';
const SCOPE = 'Any river whose main stem crosses or forms an international border. As of 30 Nov 2026.';
const FROZEN = 1_000_000;
const frozen = () => FROZEN;
const noop = () => {};

/* ---------- status messages: exact copy from PLAN.md 1.5 ---------- */
const STATUS: Record<string, StatusLineProps> = {
  empty: {},
  checking: { children: 'Checking…' },
  unknown: {
    tone: 'note',
    children: (
      <>
        <Quoted>missisippi delta</Quoted> is not on this sheet. Try another.
      </>
    ),
  },
  close: {
    tone: 'note',
    children: (
      <>
        Close. Check the spelling of <Quoted>zambeezy</Quoted>.
      </>
    ),
  },
  suggest: {
    tone: 'note',
    children: (
      <>
        Did you mean <strong>Okavango</strong>? Press Enter to confirm, or keep typing.
      </>
    ),
    short: (
      <>
        Did you mean <strong>Okavango</strong>?
      </>
    ),
    actions: (
      <KeycapButton size="sm" keycap="enter">
        Confirm
      </KeycapButton>
    ),
  },
  ambiguous: {
    tone: 'note',
    children: (
      <>
        <Quoted>red</Quoted> could be more than one. Type the one you mean.
      </>
    ),
    short: (
      <>
        <Quoted>red</Quoted> could be more than one:
      </>
    ),
    actions: ['Red River (Asia)', 'Red River (US)'].map((o) => (
      <Chip key={o} onClick={noop}>
        <OptionText>{o}</OptionText>
      </Chip>
    )),
    actionsAt: 'below',
  },
  locked: {
    tone: 'note',
    children: 'No more tries for this prompt. The clock is still running.',
  },
  closing: { tone: 'note', children: 'Clock closed. Settling…' },
  retrying: { tone: 'error', children: 'Connection lost. Retrying…' },
};

function Case({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="lab-case">
      <p className="t-caption">{name}</p>
      {children}
    </div>
  );
}

function Strip(props: Partial<CommandStripProps> & Pick<CommandStripProps, 'mode'>) {
  const [value, setValue] = useState(props.value ?? '');
  return <CommandStrip label={PROMPT} onSubmit={noop} {...props} value={value} onChange={setValue} />;
}

/** A working strip: unknown text is rejected, "zambezi" is accepted. */
function LiveStrip() {
  const strip = useRef<CommandStripHandle>(null);
  const [value, setValue] = useState('');
  const [signal, setSignal] = useState<StripSignal | null>(null);
  const [said, setSaid] = useState('');
  const [stamped, setStamped] = useState(false);
  return (
    <>
      <CommandStrip
        ref={strip}
        id="lab-live"
        label={PROMPT}
        mode={stamped ? 'stamped' : 'live'}
        stamp={stamped ? { text: 'Zambezi', profit: 600 } : null}
        value={value}
        onChange={setValue}
        signal={signal}
        describedBy="lab-live-status"
        onSubmit={(text) => {
          if (text.trim().toLowerCase() === 'zambezi') {
            setStamped(true);
            setSaid('');
            return;
          }
          setSaid(text);
          setSignal((s) => ({ token: (s?.token ?? 0) + 1, kind: 'reject' }));
          strip.current?.selectAll();
        }}
      />
      <StatusLine id="lab-live-status" tone="note">
        {said ? (
          <>
            <Quoted>{said}</Quoted> is not on this sheet. Try another.
          </>
        ) : null}
      </StatusLine>
    </>
  );
}

const TIMERS = [
  ['countdown', 'countdown', 3000],
  ['running, 25 s', 'running', 25_000],
  ['running, 18 s', 'running', 17_600],
  ['running, 9 s', 'running', 8_700],
  ['last 5 seconds', 'running', 4_400],
  ['closed', 'closed', 0],
] as const;

interface Row {
  prompt: string;
  answer: string;
  tier: TierId;
}
const ROWS: Row[] = [
  { prompt: 'A fruit', answer: 'Mangosteen', tier: 'edge' },
  { prompt: 'A river that flows through more than one country', answer: 'Zambezi', tier: 'offindex' },
  { prompt: 'A chemical element', answer: 'Gold', tier: 'consensus' },
  { prompt: 'A bank', answer: 'No answer', tier: 'none' },
  { prompt: 'A language', answer: 'Basque', tier: 'crowded' },
  { prompt: 'A Greek letter', answer: 'Xi', tier: 'darkpool' },
  { prompt: 'A colour', answer: 'Eau de nil', tier: 'fattail' },
];
const TierName = ({ tier }: { tier: TierId }) => (
  <span style={{ color: TIERS[tier].ink, fontWeight: 600 }}>{TIERS[tier].name}</span>
);
const ViewAll = () => (
  <KeycapButton variant="quiet" size="sm">
    View all answers
  </KeycapButton>
);
const COLUMNS: Column<Row>[] = [
  { key: 'n', header: '#', cell: (_, i) => i + 1, width: '32px' },
  { key: 'prompt', header: 'Prompt', cell: (r) => r.prompt, hideOnPhone: true },
  {
    key: 'answer',
    header: 'Your answer',
    cell: (r) => <strong style={{ fontWeight: 600 }}>{r.answer}</strong>,
    phoneNote: (r) => r.prompt,
    rowHeader: true,
  },
  { key: 'tier', header: 'Tier', cell: (r) => <TierName tier={r.tier} />, width: '150px', hideOnPhone: true },
  {
    key: 'profit',
    header: 'Profit',
    align: 'right',
    cell: (r) => formatMoney(TIERS[r.tier].profit),
    phoneNote: (r) => <TierName tier={r.tier} />,
    width: '72px',
  },
  {
    key: 'all',
    header: 'All answers',
    headerHidden: true,
    cell: ViewAll,
    align: 'right',
    width: '170px',
    hideOnPhone: true,
  },
];

function LabDialog({ kind, onClose }: { kind: string | null; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('ALL');
  const search = useRef<HTMLInputElement>(null);
  const rows = ROWS.filter((r) => r.answer.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <Dialog open={kind === 'help'} onClose={onClose} title="How it works">
        <ol style={{ display: 'grid', gap: 14, listStyle: 'decimal', paddingLeft: 28 }} className="t-body">
          <li>Seven prompts. Each asks you to name one thing.</li>
          <li>You have 25 seconds. Type an answer and press Enter.</li>
          <li>Wrong or unlisted answers cost only time. Keep trying.</li>
          <li>Your first accepted answer is locked in: one per prompt.</li>
          <li>The rarer your answer, the more you make and the taller you build.</li>
          <li>Everyone gets the same sheet each day. It resets at midnight, New York time.</li>
        </ol>
      </Dialog>
      <Dialog
        open={kind === 'answers'}
        onClose={onClose}
        width="wide"
        title={PROMPT}
        subtitle="152 accepted answers · frozen 30 Nov 2026"
        initialFocus={search}
        toolbar={
          <div style={{ display: 'grid', gap: 12 }}>
            <SearchField ref={search} label="Search answers" value={q} onChange={setQ} />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {['ALL', 'Fat Tail', 'Dark Pool', 'Edge', 'Off-Index', 'Crowded Trade', 'Consensus'].map((f, i) => (
                <Chip
                  key={f}
                  selected={filter === f}
                  count={[152, 1, 118, 12, 9, 4, 8][i]}
                  onClick={() => setFilter(f)}
                >
                  {f}
                </Chip>
              ))}
            </div>
          </div>
        }
      >
        <DataTable
          dense
          caption="Accepted answers"
          rows={[...rows, ...rows, ...rows]}
          rowKey={(_, i) => i}
          highlight={(r) => r.answer === 'Zambezi'}
          empty={`No answer matches “${q}”.`}
          columns={[
            { key: 'a', header: 'Answer', cell: (r) => r.answer, rowHeader: true },
            { key: 't', header: 'Tier', cell: (r) => <TierName tier={r.tier} />, width: '160px' },
            {
              key: 'b',
              header: 'Profit',
              align: 'right',
              cell: (r) => formatMoney(TIERS[r.tier].profit),
              width: '72px',
            },
          ]}
        />
      </Dialog>
    </>
  );
}

/* ---------- composition check ---------- */
function Sheet({ state }: { state: string }) {
  const { keyboard } = useVisualViewport();
  const strip = useRef<CommandStripHandle>(null);
  useEffect(() => strip.current?.focus(), []);
  if (state === 'landing') {
    return (
      <main className="lab-sheet">
        <header className="lab-head">
          <span className="t-kicker" style={{ color: 'var(--ink)' }}>
            Quantillion
          </span>
          <span className="t-caption">Sheet No. 12</span>
        </header>
        <div className="lab-prompt">
          <h1 className="t-prompt">Name the answer nobody else names.</h1>
          <p className="t-scope" style={{ maxWidth: '62ch' }}>
            Seven prompts. 25 seconds each. One answer scores, and the rarer it is, the taller you build.
          </p>
        </div>
        <CommandStrip ref={strip} mode="start" label="Answer" value="" onChange={noop} onSubmit={noop} />
        <p className="t-caption" style={{ textAlign: 'center', paddingTop: 20 }}>
          SHEET No. 12 · THU 24 DEC 2026 · the same seven prompts for everyone
        </p>
        <div className="lab-ground" />
      </main>
    );
  }
  const reveal = state === 'reveal' || state === 'miss';
  const tier = TIERS[state === 'miss' ? 'none' : 'darkpool'];
  const typed: Record<string, string> = {
    typed: 'okavango',
    unknown: 'missisippi delta',
    suggest: 'okavnago',
    ambiguous: 'red',
    urgent: 'okav',
    closed: 'okav',
  };
  const ms = state === 'urgent' ? 3_400 : state === 'typed' ? 17_600 : 12_300;
  return (
    <main className="lab-sheet" data-round={reveal ? undefined : ''}>
      {keyboard ? null : (
        <header className="lab-head">
          <span className="t-kicker" style={{ color: 'var(--ink)' }}>
            Quantillion
          </span>
          <span className="t-caption">Sheet No. 12</span>
        </header>
      )}
      <ProgressPips done={reveal ? 4 : 3} current={4} profit={1_800} compact={keyboard} />
      <div className="lab-prompt">
        {keyboard ? null : <span className="t-kicker">Prompt 4 of 7 · Geography</span>}
        <h1 className="t-prompt">{PROMPT}</h1>
        <p className="t-scope">{SCOPE}</p>
      </div>
      {reveal ? null : (
        <TimerLine
          phase={state === 'countdown' ? 'countdown' : state === 'closed' ? 'closed' : 'running'}
          endsAt={FROZEN + (state === 'countdown' ? 3000 : ms)}
          durationMs={25_000}
          now={frozen}
        />
      )}
      <div style={{ height: reveal ? 0 : 14 }} className="only-wide" />
      <CommandStrip
        ref={strip}
        label={PROMPT}
        mode={reveal ? 'stamped' : state === 'countdown' ? 'ready' : state === 'closed' ? 'closed' : 'live'}
        stamp={reveal ? { text: state === 'miss' ? 'No Fill' : 'Okavango', profit: tier.profit } : null}
        value={typed[state] ?? ''}
        onChange={noop}
        onSubmit={noop}
      />
      {reveal ? (
        <>
          <div className="lab-verdict">
            <p className="t-kicker" style={{ color: tier.ink }}>
              {tier.name}
            </p>
            <p className="t-profit">{formatGain(tier.profit)}</p>
            <p className="t-verdict">{tier.line}</p>
          </div>
          <div className="lab-actions">
            <KeycapButton variant="primary" keycap="enter">
              Next prompt
            </KeycapButton>
          </div>
        </>
      ) : (
        <StatusLine {...(STATUS[state === 'closed' ? 'closing' : state] ?? {})} />
      )}
      <div className="lab-ground" />
    </main>
  );
}

export function Lab() {
  const phone = useIsPhone();
  useVisualViewport();
  const [dialog, setDialog] = useState<string | null>(params.get('dialog'));
  const [clock, setClock] = useState(() => Date.now() + 25_000);
  const state = params.get('state');
  if (state) return <Sheet state={state} />;
  return (
    <main className="lab">
      <h1 className="t-prompt">Quantillion UI primitives</h1>
      <p className="t-scope" style={{ paddingTop: 12 }}>
        Compositions: ?state=landing, countdown, live, typed, unknown, close, suggest, ambiguous, locked, urgent,
        closed, reveal, miss. Dialogs: ?dialog=help, answers.
      </p>

      <section>
        <h2 className="t-heading">Command strip</h2>
        <div className="lab-grid">
          <Case name="start">
            <Strip mode="start" />
          </Case>
          <Case name="start, busy">
            <Strip mode="start" busy />
          </Case>
          <Case name="ready (countdown)">
            <Strip mode="ready" placeholder={phone ? 'Rarer builds taller' : 'Type any answer. Rarer builds taller.'} />
          </Case>
          <Case name="live, working: try anything, then zambezi">
            <LiveStrip />
          </Case>
          <Case name="live, text ready to send">
            <Strip mode="live" value="okavango" />
          </Case>
          <Case name="live, request in flight">
            <Strip mode="live" value="okavango" busy />
          </Case>
          <Case name="live, near the 60-character limit">
            <Strip mode="live" value="the river that runs past my grandmother's old house in" />
          </Case>
          <Case name="closed">
            <Strip mode="closed" value="okav" />
          </Case>
          <Case name="stamped">
            <Strip mode="stamped" stamp={{ text: 'Okavango', profit: 850 }} />
          </Case>
          <Case name="stamped, long answer">
            <Strip mode="stamped" stamp={{ text: 'The Hongkong and Shanghai Banking Corporation', profit: 1_000 }} />
          </Case>
          <Case name="stamped, miss">
            <Strip mode="stamped" stamp={{ text: 'No Fill', profit: 0 }} />
          </Case>
        </div>
      </section>

      <section>
        <h2 className="t-heading">Timer line</h2>
        <div className="lab-grid">
          {TIMERS.map(([name, phase, ms]) => (
            <Case key={name} name={name}>
              <TimerLine phase={phase} endsAt={FROZEN + ms} durationMs={25_000} now={frozen} />
            </Case>
          ))}
          <Case name="live clock">
            <TimerLine phase="running" endsAt={clock} durationMs={25_000} />
            <KeycapButton size="sm" onClick={() => setClock(Date.now() + 25_000)}>
              Restart
            </KeycapButton>
          </Case>
        </div>
      </section>

      <section>
        <h2 className="t-heading">Status line</h2>
        <div className="lab-grid">
          {Object.entries(STATUS).map(([name, props]) => (
            <Case key={name} name={name}>
              <StatusLine {...props} />
            </Case>
          ))}
        </div>
      </section>

      <section>
        <h2 className="t-heading">Progress</h2>
        <div className="lab-grid">
          <Case name="first prompt">
            <ProgressPips done={0} current={1} profit={0} />
          </Case>
          <Case name="fourth prompt">
            <ProgressPips done={3} current={4} profit={1_800} />
          </Case>
          <Case name="all done">
            <ProgressPips done={7} current={7} profit={4_300} />
          </Case>
          <Case name="compact">
            <ProgressPips done={3} current={4} profit={1_800} compact />
          </Case>
        </div>
      </section>

      <section>
        <h2 className="t-heading">Buttons and chips</h2>
        <div className="lab-grid">
          <Case name="primary: default, busy, disabled">
            <div className="lab-row">
              <KeycapButton variant="primary" keycap="enter">
                Next prompt
              </KeycapButton>
              <KeycapButton variant="primary" keycap="enter" busy>
                Next prompt
              </KeycapButton>
              <KeycapButton variant="primary" disabled>
                Copy result
              </KeycapButton>
              <KeycapButton variant="primary" keycap="check">
                Copied
              </KeycapButton>
            </div>
          </Case>
          <Case name="secondary, quiet, small">
            <div className="lab-row">
              <KeycapButton>Play a practice sheet</KeycapButton>
              <KeycapButton disabled>Play a practice sheet</KeycapButton>
              <KeycapButton size="sm" keycap="enter">
                Confirm
              </KeycapButton>
              <KeycapButton variant="quiet">How it works</KeycapButton>
            </div>
          </Case>
          <Case name="full width">
            <KeycapButton variant="primary" keycap="enter" full>
              See results
            </KeycapButton>
          </Case>
          <Case name="chips: options, filters">
            <div className="lab-row" style={{ gap: 8 }}>
              <Chip onClick={noop}>Red River (Asia)</Chip>
              <Chip onClick={noop} selected count={152}>
                ALL
              </Chip>
              <Chip onClick={noop} selected={false} count={12}>
                Edge
              </Chip>
              <Chip onClick={noop} disabled count={0}>
                Consensus
              </Chip>
            </div>
          </Case>
        </div>
      </section>

      <section>
        <h2 className="t-heading">Banners</h2>
        <div className="lab-grid lab-grid--2">
          <Banner>You are offline.</Banner>
          <Banner tone="error" action={{ label: 'Retry', onClick: noop }}>
            Connection lost. Your sheet is saved on the server.
          </Banner>
        </div>
      </section>

      <section>
        <h2 className="t-heading">Dialogs and search</h2>
        <div className="lab-row">
          <KeycapButton onClick={() => setDialog('help')}>Open help</KeycapButton>
          <KeycapButton onClick={() => setDialog('answers')}>Open all answers</KeycapButton>
        </div>
        <LabDialog kind={dialog} onClose={() => setDialog(null)} />
      </section>

      <section>
        <h2 className="t-heading">Table</h2>
        <DataTable
          caption="Your seven answers"
          columns={COLUMNS}
          rows={ROWS}
          rowKey={(r) => r.prompt}
          highlight={(r) => r.tier === 'fattail'}
        />
      </section>

      <section>
        <h2 className="t-heading">Type</h2>
        <div className="lab-grid">
          <p className="t-prompt">{PROMPT}</p>
          <p className="t-total">430</p>
          <p className="t-profit">{formatGain(850)}</p>
          <p className="t-verdict">{TIERS.darkpool.line}</p>
          <p className="t-kicker">Prompt 4 of 7 · Geography</p>
          <p className="t-scope">{SCOPE}</p>
          <p className="t-hand">not your score</p>
        </div>
      </section>

      <section>
        <h2 className="t-heading">Colour</h2>
        <div className="lab-swatches">
          {[
            'paper',
            'card',
            'ink',
            'ink-2',
            'ink-3',
            'rule',
            'grid-major',
            'blue',
            'vermilion',
            'amber-ink',
            'pencil',
            'strip',
            'strip-amber',
            'strip-text',
            'strip-dim',
            'strip-err',
          ].map((c) => (
            <div key={c} className="t-axis">
              <i style={{ background: `var(--${c})` }} />
              {c}
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

import { TIERS } from '@quantillion/shared';
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import { PaperSheet, Skyline } from '../../art';
import {
  averageProfit,
  type GameActions,
  type GameState,
  modeOf,
  promptOf,
  resultOf,
  revealIndex,
  screenOf,
  skylineTowers,
} from '../../state';
import { CommandStrip, type CommandStripHandle, ProgressPips, type StripMode, usePrefersReducedMotion } from '../../ui';
import { Header } from '../Header';
import { HelpDialog } from '../Help';
import { Landing } from '../Landing';
import { Results } from '../Results';
import { RevealPanel } from '../Reveal';
import { RoundPanel, RoundStatus, STATUS_ID } from '../Round';
import { BootView, FatalView, SystemBanner } from '../System';
import { useRowHeights, useStageLayout } from './layout';
import './stage.css';

type Screen = 'boot' | 'fatal' | 'landing' | 'round' | 'reveal' | 'results';

/** The prompt sits on clean paper: where the grid stops, per layout. */
const CLEAR = {
  wide: { y: 'var(--clear-y)', w: 'max(720px, 46vw)', h: 'max(230px, 24vh)' },
  phone: { y: '190px', w: '125%', h: '190px' },
  keyboard: { y: '100px', w: '125%', h: '150px' },
} as const;

export function Stage({ game, actions }: { game: GameState; actions: GameActions }) {
  const { layout, height, short, low, split, tiny, bar, sky } = useStageLayout();
  const reducedMotion = usePrefersReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const strip = useRef<CommandStripHandle>(null);

  useRowHeights(root);

  const phase = screenOf(game);
  const playing = phase === 'countdown' || phase === 'answering' || phase === 'closing';
  const screen: Screen = playing ? 'round' : phase;
  const prompt = promptOf(game);
  const result = screen === 'reveal' ? resultOf(game) : null;
  const run = screen === 'landing' ? null : game.run;
  const dayId = run?.dayId ?? game.day?.dayId;
  const practice = run !== null && modeOf(game) === 'practice';
  const compact = layout === 'keyboard';

  /* ---------- Focus and keys (PLAN.md 1.13, 1.14) ---------- */

  useEffect(() => {
    actions.attachInput(strip.current?.input ?? null);
    return () => actions.attachInput(null);
  }, [actions]);

  // Not while the start request is out: by then the input has the focus for the phone keyboard.
  const atStart = game.phase === 'landing';
  const wide = layout === 'wide';
  useEffect(() => {
    if (atStart && wide) strip.current?.focus();
  }, [atStart, wide]);

  useEffect(() => {
    if (screen === 'reveal' || screen === 'results') strip.current?.blur();
  }, [screen]);

  // A click on the paper must not cost a round: Enter still starts, and letters still reach the box.
  useEffect(() => {
    if (!atStart && !playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target !== document.body || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (document.querySelector('dialog[open]')) return;
      if (playing && (e.key.length === 1 || e.key === 'Backspace')) strip.current?.focusInput();
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (atStart) actions.start();
      else {
        strip.current?.focusInput();
        actions.submit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [atStart, playing, actions]);

  /* ---------- Moving between screens ---------- */

  const lastScreen = useRef(screen);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || lastScreen.current === screen) return;
    const from = lastScreen.current;
    lastScreen.current = screen;
    if (window.scrollY > 0) window.scrollTo(0, 0);
    // Slots glide only between screens, never when the window or the keyboard changes size.
    if (from === 'boot' || from === 'fatal') return;
    el.dataset.moving = '';
    const timer = setTimeout(() => delete el.dataset.moving, 340);
    return () => {
      clearTimeout(timer);
      delete el.dataset.moving;
    };
  }, [screen]);

  // Beside the words a low window still has room for a chart with its axis.
  const roomy = split && (screen === 'landing' || height >= 360);
  let size: 'full' | 'compact' | 'mini' = wide ? 'full' : 'compact';
  if (wide && low) size = 'compact';
  if (!wide && screen !== 'results' && ((low && !roomy) || screen === 'reveal')) size = 'mini';
  const towers = skylineTowers(game);

  /* ---------- The strip ---------- */

  const toConfirm = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab' || e.shiftKey || e.target !== strip.current?.input || game.feedback.kind !== 'suggest') return;
    const confirm = root.current?.querySelector<HTMLElement>('.stage-status button');
    if (!confirm) return;
    e.preventDefault();
    confirm.focus();
  };

  const locked = game.feedback.kind === 'locked';
  let mode: StripMode = 'stamped';
  if (screen === 'landing') mode = 'start';
  else if (phase === 'countdown') mode = 'ready';
  else if (phase === 'answering') mode = locked ? 'closed' : 'live';
  else if (phase === 'closing') mode = 'closed';
  const stripShown = screen === 'landing' || screen === 'round' || screen === 'reveal';

  return (
    <div className="stage-page">
      <PaperSheet
        dayId={dayId ?? undefined}
        sheetLabel={practice ? 'PRACTICE SHEET' : undefined}
        clear={CLEAR[layout]}
        frame={wide && !low}
      >
        <main
          ref={root}
          className="stage"
          data-screen={screen}
          data-layout={layout}
          data-short={short || undefined}
          data-low={low || undefined}
          data-split={split || undefined}
          data-tiny={tiny || undefined}
          data-bar={bar || undefined}
          style={
            {
              '--sky-fill-w': `${sky.width}px`,
              '--sky-fill-h': `${sky.height}px`,
              '--sky-zoom': sky.zoom,
            } as CSSProperties
          }
        >
          <div className="stage-header">
            <Header game={game} actions={actions} />
          </div>

          {screen === 'round' || screen === 'reveal' ? (
            <div className="stage-progress">
              {compact && screen === 'round' ? null : (
                <ProgressPips
                  total={game.config.rounds}
                  done={game.run?.rounds.filter((r) => r.status === 'done').length ?? 0}
                  current={game.round + 1}
                  // The total moves when the verdict lands, not before.
                  profit={(game.run?.total ?? 0) - (game.animating ? (result?.profit ?? 0) : 0)}
                  compact={compact}
                />
              )}
            </div>
          ) : null}

          <div className="stage-banner">
            <SystemBanner game={game} actions={actions} />
          </div>

          <div className="stage-sky" hidden={screen === 'fatal' && compact}>
            <Skyline
              towers={towers}
              size={size}
              revealIndex={revealIndex(game)}
              skipToken={game.skipToken}
              onRevealDone={actions.revealDone}
              average={run ? averageProfit(run) : null}
              // For the moment a sheet is finished, like the count of the total.
              drawAverage={screen === 'results' && !game.alreadyPlayed}
              specimen={screen === 'landing' && dayId ? { dayId } : null}
              // A practice sheet has plans of its own, like its prompts.
              plans={screen === 'round' || screen === 'reveal' ? (practice ? run?.runId : dayId) : null}
              reducedMotion={reducedMotion}
            />
          </div>

          {screen === 'boot' ? <BootView /> : null}
          {screen === 'fatal' ? <FatalView game={game} actions={actions} /> : null}
          {screen === 'landing' ? <Landing game={game} actions={actions} /> : null}
          {screen === 'round' ? <RoundPanel game={game} actions={actions} /> : null}
          {screen === 'reveal' ? (
            <h1 className="stage-question">
              <span data-question="">{prompt?.text}</span>
            </h1>
          ) : null}

          {/* biome-ignore lint/a11y/noStaticElementInteractions: Tab from the box goes to Confirm, not to the box's own key. */}
          <div className="stage-strip" data-hidden={stripShown ? undefined : ''} onKeyDown={toConfirm}>
            <CommandStrip
              ref={strip}
              mode={mode}
              value={game.input}
              onChange={actions.setInput}
              onSubmit={() => actions.submit()}
              onEscape={() => {
                if (game.feedback.kind === 'suggest') actions.dismiss();
              }}
              onStart={actions.start}
              // After a reload the suggestion stands under an empty box.
              confirms={game.feedback.kind === 'suggest'}
              busy={game.phase === 'starting'}
              placeholder={
                game.round > 0
                  ? 'Type one answer'
                  : wide
                    ? 'Type any answer. Rarer builds taller.'
                    : 'Rarer builds taller'
              }
              label={prompt?.text ?? 'Your answer'}
              describedBy={playing ? STATUS_ID : undefined}
              stamp={result ? { text: result.answer?.display ?? TIERS.none.name, profit: result.profit } : null}
              signal={game.nudge > 0 ? { token: game.nudge, kind: 'reject' } : null}
            />
          </div>

          {screen === 'round' ? <RoundStatus game={game} actions={actions} /> : null}
          {screen === 'reveal' ? <RevealPanel game={game} actions={actions} /> : null}
          {screen === 'results' ? <Results game={game} actions={actions} /> : null}
        </main>
        <HelpDialog game={game} actions={actions} />
      </PaperSheet>
    </div>
  );
}

import { TIERS } from '@quantillion/shared';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { heroSize, revealMs, TowerHero } from '../../art';
import { type GameActions, type GameState, resultOf } from '../../state';
import { KeycapButton, Quoted, usePrefersReducedMotion } from '../../ui';
import { useStageLayout } from '../Stage/layout';
import { CountUp } from './CountUp';
import { Reading } from './Reading';
import './reveal.css';
import { useAdvance } from './useAdvance';
import { aliasOf, beatsOf } from './verdict';

export interface RevealPanelProps {
  game: GameState;
  actions: Pick<GameActions, 'advance' | 'revealDone'>;
}

const count = (n: number) => n.toLocaleString('en-US');

/**
 * The verdict, in the Stage's `.stage-reveal` slot below the command strip.
 *
 * Wide: one band between the strip and the skyline, where the tower goes up.
 * Phone and keyboard layouts: TowerHero, the verdict, a gap for the Stage's mini skyline, and the button.
 *
 * It owns the keys, the taps and the focus of the reveal while `screenOf(game)` is 'reveal'.
 */
export function RevealPanel({ game, actions }: RevealPanelProps) {
  const result = resultOf(game);
  const phone = useStageLayout().layout !== 'wide';
  const reduced = usePrefersReducedMotion();
  const root = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const waiting = game.phase === 'starting';
  const animating = game.phase === 'reveal' && game.animating;
  const playing = animating && !reduced;
  const tier = result?.tier ?? 'none';
  const { revealDone } = actions;

  useAdvance({ active: game.phase === 'reveal' && result !== null, animating, advance: actions.advance });

  // Also closes the phone keyboard. After a failed start the focus comes back from the input.
  const settledHere = game.phase === 'reveal';
  // biome-ignore lint/correctness/useExhaustiveDependencies: focus moves once per round and after each failure.
  useEffect(() => {
    if (settledHere) button.current?.focus({ preventScroll: true });
  }, [settledHere, game.round, game.error]);

  // The drawing reports its own end. This catches the case where no drawing could play.
  useEffect(() => {
    if (!animating) return;
    const id = setTimeout(revealDone, revealMs(tier) + 700);
    return () => clearTimeout(id);
  }, [animating, tier, revealDone]);

  // reset.css shortens every CSS animation under reduced motion, so the one allowed fade is played here.
  useLayoutEffect(() => {
    if (reduced) root.current?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' });
  }, [reduced]);

  const [spoken, setSpoken] = useState('');
  const total = game.run?.total ?? 0;
  const def = TIERS[tier];
  const display = result?.answer?.display;
  useEffect(() => {
    const words = display
      ? `${display}. ${def.name}. Plus ${def.bps} basis points. Total ${total}.`
      : `${def.name}. ${def.line} Total ${total}.`;
    // Once the live region exists and the focus has moved.
    const id = setTimeout(() => setSpoken(words), 120);
    return () => clearTimeout(id);
  }, [display, def, total]);

  if (!result) return null;
  const beats = beatsOf(tier);
  const alias = aliasOf(result);
  const fact = result.answer?.fact;
  // 'rate' is shown by the system banner.
  const failed = game.error === 'start' && game.phase === 'reveal';
  const vars = {
    '--ink-tier': def.ink,
    '--t-name': `${beats.name}ms`,
    '--t-line': `${beats.line}ms`,
    '--t-notes': `${beats.notes}ms`,
    '--t-next': `${beats.next}ms`,
  } as CSSProperties;

  const next = (
    <div className="rv-next">
      <KeycapButton
        ref={button}
        data-reveal-next=""
        variant="primary"
        keycap="enter"
        full={phone}
        busy={waiting}
        onClick={() => actions.advance()}
      >
        {game.run?.phase === 'finished' ? 'See results' : 'Next prompt'}
      </KeycapButton>
      {failed ? (
        <p className="rv-error" role="alert">
          Couldn't open the prompt. Try again.
        </p>
      ) : null}
    </div>
  );

  return (
    <section
      ref={root}
      className="rv stage-reveal"
      aria-label="Result"
      data-tier={tier}
      data-playing={playing || undefined}
      data-compact={phone || undefined}
      style={vars}
    >
      <p className="visually-hidden" role="status">
        {spoken}
      </p>
      {phone ? <Hero game={game} reduced={reduced} onDone={revealDone} /> : null}
      <Reading tier={tier} seed={result.seed} playing={playing} />

      <div className="rv-body">
        <p className="rv-score">
          <CountUp tier={tier} playing={playing} />
          <span className="rv-score__unit"> bps</span>
        </p>
        <div className="rv-verdict">
          <h2 className="rv-name">{def.name}</h2>
          <p className="t-verdict rv-line">{def.line}</p>
          {alias && display ? (
            <p className="rv-note">
              <Quoted>{alias}</Quoted> counts as {display}.
            </p>
          ) : null}
          {fact ? (
            <aside className="rv-fact" aria-label={`About ${display}`}>
              <p>{fact}</p>
            </aside>
          ) : null}
          {result.tally ? (
            <p className="rv-note rv-tally">
              Named by {count(result.tally.count)} of {count(result.tally.total)} daily players.
            </p>
          ) : null}
        </div>
        {phone ? null : next}
      </div>
      {phone ? next : null}
    </section>
  );
}

/** Below this height of the 100 bps level a tower is no longer worth drawing at full detail. */
const MIN_HERO = 50;

/** The new tower, as large as the free space allows. */
function Hero({ game, reduced, onDone }: { game: GameState; reduced: boolean; onDone: () => void }) {
  const cell = useRef<HTMLDivElement>(null);
  const [heightPx, setHeightPx] = useState(0);
  const result = resultOf(game);
  const bps = result?.bps ?? 0;
  // A resumed or already finished reveal is drawn complete.
  const [animate] = useState(game.animating);

  useLayoutEffect(() => {
    const el = cell.current;
    if (!el) return;
    const read = () => {
      // The label above the roof has a fixed size: on a short phone it needs more than heroSize leaves.
      const roof = Math.max(10, bps);
      const cap = ((el.clientHeight - 18 - (roof === 100 ? 0 : 66)) / roof) * 100;
      let h = Math.floor(Math.min(300, (el.clientHeight - 22) / 1.29, cap));
      while (h >= MIN_HERO && heroSize(h).w > el.clientWidth) h -= 4;
      // Too little room (landscape phones): the Stage's mini skyline shows the build alone.
      setHeightPx(h >= MIN_HERO ? h : 0);
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [bps]);

  return (
    <div className="rv-hero" ref={cell}>
      {result && heightPx > 0 ? (
        <TowerHero
          tier={result.tier}
          seed={result.seed}
          animate={animate}
          skipToken={game.skipToken}
          onDone={onDone}
          reducedMotion={reduced}
          heightPx={heightPx}
        />
      ) : null}
    </div>
  );
}

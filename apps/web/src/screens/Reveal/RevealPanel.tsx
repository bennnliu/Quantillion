import { speakMoney, TIERS } from '@quantillion/shared';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { heroDatum, heroSize, revealMs, TowerHero } from '../../art';
import { type GameActions, type GameState, resultOf } from '../../state';
import { KeycapButton, usePrefersReducedMotion } from '../../ui';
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
 * Wide: one band between the strip and the skyline, where the tower goes up. The band is as low as the words allow,
 * and the skyline takes the rest of the sheet.
 * Phone and keyboard layouts: TowerHero as large as the window allows, the verdict and the button. There is no second,
 * tiny skyline. What does not fit scrolls under the button.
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
  // A tap on the paper that finished the drawing took the focus with it.
  useEffect(() => {
    if (settledHere && !animating && document.activeElement === document.body)
      button.current?.focus({ preventScroll: true });
  }, [settledHere, animating]);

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
      ? `${display}. ${def.name}. ${def.line} Plus ${speakMoney(def.profit)}. Total ${speakMoney(total)}.`
      : `${def.name}. ${def.line} Total ${speakMoney(total)}.`;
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
    '--t-count': `${tier === 'none' ? beats.name : beats.countA}ms`,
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
        <div className="rv-score">
          <CountUp tier={tier} playing={playing} />
        </div>
        <div className="rv-verdict">
          <h2 className="rv-name">{def.name}</h2>
          <div className="t-verdict rv-line">{def.line}</div>
          {alias && display ? (
            <div className="rv-note rv-alias">
              “<bdi>{alias}</bdi>” counts as <bdi>{display}</bdi>.
            </div>
          ) : null}
        </div>
        <div className="rv-notes">
          {fact ? (
            <aside className="rv-fact" aria-label={`About ${display}`}>
              <div>{fact}</div>
            </aside>
          ) : null}
          {result.tally ? (
            <div className="rv-note rv-tally">
              Named by {count(result.tally.count)} of {count(result.tally.total)} daily players.
            </div>
          ) : null}
        </div>
        {phone ? null : next}
      </div>
      {phone ? next : null}
    </section>
  );
}

/**
 * Height of the $1,000 level for a cell of this size. It never looks at the tier: every tower of a window is drawn on
 * the same scale, so a Fat Tail is always taller than a Dark Pool answer.
 */
export function heroHeight(width: number, height: number): number {
  // Jsdom, or a sheet that is not laid out yet.
  if (width <= 0 || height <= 0) return 0;
  let h = Math.min(420, Math.max(128, heroDatum(height)));
  while (h > 128 && heroSize(h).w > width) h -= 2;
  return h;
}

/** The new tower. Its cell has a height that depends on the window alone (`--rv-hero` in reveal.css). */
function Hero({ game, reduced, onDone }: { game: GameState; reduced: boolean; onDone: () => void }) {
  const cell = useRef<HTMLDivElement>(null);
  const [heightPx, setHeightPx] = useState(0);
  const result = resultOf(game);
  // A resumed or already finished reveal is drawn complete.
  const [animate] = useState(game.animating);

  useLayoutEffect(() => {
    const el = cell.current;
    if (!el) return;
    const read = () => setHeightPx(heroHeight(el.clientWidth, el.clientHeight));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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

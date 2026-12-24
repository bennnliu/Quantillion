import { type RefObject, useEffect, useRef, useState } from 'react';
import { type GameActions, type GameState, shareText, useResetCountdown } from '../../state';
import { Banner, KeycapButton } from '../../ui';
import { Credits } from '../Credits';
import { useStageLayout } from '../Stage/layout';

const COPIED_MS = 2_000;
/** A second Enter from the last prompt must not open a practice sheet. */
const ENTER_GUARD_MS = 400;

type Copy = 'idle' | 'copied' | 'blocked';

function useCopy(text: string) {
  const [copy, setCopy] = useState<Copy>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const run = async () => {
    clearTimeout(timer.current);
    try {
      // Missing on plain http and in some embedded frames: that throws here too.
      await navigator.clipboard.writeText(text);
      setCopy('copied');
      timer.current = setTimeout(() => setCopy('idle'), COPIED_MS);
    } catch {
      setCopy('blocked');
    }
  };
  return [copy, run, () => setCopy('idle')] as const;
}

export function ResultActions({
  game,
  actions,
  heading,
}: {
  game: GameState;
  actions: GameActions;
  heading: RefObject<HTMLElement | null>;
}) {
  const run = game.run!;
  const practice = run.mode === 'practice';
  const busy = game.phase === 'starting';
  const text = shareText(run, game.config.standalone ? null : window.location.origin);
  const [copy, copyResult, dismiss] = useCopy(text);
  const copyRef = useRef<HTMLButtonElement>(null);
  // Beside the schedule there is room for one long label a row: the way back becomes a link.
  const wide = useStageLayout().layout === 'wide';
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (copy !== 'blocked') return;
    const el = box.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.select();
    // As tall as its text, however that wraps: the link stands on the last line.
    const fitHeight = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    };
    fitHeight();
    el.parentElement?.parentElement?.scrollIntoView?.({ block: 'nearest' });
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(fitHeight);
    watch.observe(el.parentElement!);
    return () => watch.disconnect();
  }, [copy]);

  // The practice button shows the Enter key, so Enter works before anything has been focused.
  const { practice: play } = actions;
  useEffect(() => {
    if (!practice || busy) return;
    const since = performance.now();
    const onKey = (e: KeyboardEvent) => {
      const idle = e.target === document.body || e.target === heading.current;
      if (e.key !== 'Enter' || e.repeat || !idle || performance.now() - since < ENTER_GUARD_MS) return;
      e.preventDefault();
      play();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [practice, busy, play, heading]);

  const close = () => {
    dismiss();
    copyRef.current?.focus();
  };
  const button = (
    <KeycapButton
      ref={copyRef}
      variant={practice ? (wide ? 'secondary' : 'quiet') : 'primary'}
      keycap={copy === 'copied' ? 'check' : undefined}
      onClick={copyResult}
    >
      {copy === 'copied' ? 'Copied' : 'Copy result'}
    </KeycapButton>
  );
  // A card laid over the drawing or the score, never over another control. Nothing moves when it opens.
  const fallback =
    copy === 'blocked' ? (
      // biome-ignore lint/a11y/noStaticElementInteractions: Esc closes the box from the text inside it.
      <div className="results__fallback" onKeyDown={(e) => e.key === 'Escape' && close()}>
        <label>
          <span className="t-scope">Copy this:</span>
          <textarea
            ref={box}
            readOnly
            rows={text.split('\n').length}
            value={text}
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
        <KeycapButton size="sm" onClick={close}>
          Close
        </KeycapButton>
      </div>
    ) : null;

  const backButton = game.daily ? (
    <KeycapButton variant={wide ? 'quiet' : 'secondary'} busy={busy} onClick={actions.showDaily}>
      Back to today’s result
    </KeycapButton>
  ) : null;

  return (
    <div className="results__actions">
      <div className="results__buttons">
        {practice ? (
          <>
            <KeycapButton variant="primary" keycap="enter" busy={busy} onClick={actions.practice}>
              New practice sheet
            </KeycapButton>
            {wide ? button : backButton}
          </>
        ) : (
          <>
            {button}
            <KeycapButton busy={busy} onClick={actions.practice}>
              Play a practice sheet
            </KeycapButton>
          </>
        )}
      </div>
      {fallback}
      <span className="visually-hidden" role="status">
        {copy === 'copied' ? 'Result copied' : ''}
      </span>
      {game.error === 'start' ? (
        <p className="t-scope results__error" role="alert">
          Couldn’t open the prompt. Try again.
        </p>
      ) : null}
      {game.newDay ? (
        <Banner action={{ label: 'Open it', onClick: actions.reload }}>A new sheet is ready.</Banner>
      ) : null}
      {practice || !game.newDay ? (
        <div className="results__last">
          {practice ? (wide ? backButton : button) : null}
          {game.newDay ? null : <NextSheet game={game} actions={actions} />}
          {wide && !practice ? <Credits brief /> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Alone in its component: it renders again every quarter second. */
function NextSheet({ game, actions }: { game: GameState; actions: GameActions }) {
  const left = useResetCountdown({ game, actions });
  if (left === null) return null;
  return (
    <p className="t-scope results__next">
      Next sheet in <b role="timer">{left}</b>
    </p>
  );
}

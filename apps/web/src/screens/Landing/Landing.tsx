import { useRef } from 'react';
import { type GameActions, type GameState, useResetCountdown } from '../../state';
import { KeycapButton } from '../../ui';
import { openHelp, TierLegend } from '../Help';
import { useFit } from '../Stage/layout';
import './landing.css';

/**
 * The words around the start control. The control itself is the command strip and the specimen is the skyline:
 * the Stage keeps both mounted from screen to screen.
 */
export function Landing({ game, actions }: { game: GameState; actions: GameActions }) {
  const { day, error, config } = game;
  const lead = useRef<HTMLElement>(null);
  useFit(lead, '');
  return (
    <>
      <section className="stage-lead landing-lead" ref={lead} aria-labelledby="landing-title">
        <h1 className="landing-title" id="landing-title">
          Name the answer <em>nobody else names.</em>
        </h1>
        <p className="landing-sub">
          Seven prompts, 25 seconds each. The rarer your answer, the taller you build. Scored in basis points (bps).
        </p>
        <TierLegend />
      </section>

      <div className="stage-under landing-under">
        {error === 'start' ? (
          <p className="landing-error" role="alert">
            Couldn't open the prompt. Try again.
          </p>
        ) : day ? (
          <>
            <p className="landing-same">The same seven prompts for everyone.</p>
            <ResetClock game={game} actions={actions} />
          </>
        ) : null}
      </div>

      <footer className="stage-foot landing-foot">
        <p>
          {config.standalone
            ? 'No account. Nothing leaves this device.'
            : 'No account. One anonymous cookie keeps your place.'}
        </p>
        <KeycapButton variant="quiet" aria-haspopup="dialog" onClick={openHelp}>
          How it works
        </KeycapButton>
      </footer>
    </>
  );
}

/** Ticks on its own so that the rest of the sheet does not re-render every second. */
function ResetClock(props: { game: GameState; actions: GameActions }) {
  const left = useResetCountdown(props);
  return (
    <p className="landing-reset">
      New sheet in <b>{left}</b> (midnight, New York).
    </p>
  );
}

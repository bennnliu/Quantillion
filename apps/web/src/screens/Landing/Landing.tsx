import { dayLabel } from '@quantillion/shared';
import { type GameActions, type GameState, useResetCountdown } from '../../state';
import { KeycapButton } from '../../ui';
import { openHelp, TierLegend } from '../Help';
import './landing.css';

/**
 * The words around the start control. The control itself is the command strip and the specimen is the skyline:
 * the Stage keeps both mounted from screen to screen.
 */
export function Landing({ game, actions }: { game: GameState; actions: GameActions }) {
  const { day, error } = game;
  return (
    <>
      <section className="stage-lead landing-lead" aria-labelledby="landing-title">
        <h1 className="landing-title" id="landing-title">
          Name the answer <em>nobody else names.</em>
        </h1>
        <p className="landing-sub">
          Seven prompts. 25 seconds each. One answer scores, and the rarer it is, the taller you build.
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
            <p className="landing-sheet">
              <span>
                Sheet No. {day.sheetNo} · {dayLabel(day.dayId)}
              </span>
              <span className="landing-dot"> · </span>
              <span>the same seven prompts for everyone</span>
            </p>
            <ResetClock game={game} actions={actions} />
          </>
        ) : null}
      </div>

      <footer className="stage-foot landing-foot">
        <p>No account. One anonymous cookie keeps your place.</p>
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
      New sheet in <b>{left}</b> (midnight, New York)
    </p>
  );
}

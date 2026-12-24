import { useEffect, useRef } from 'react';
import type { GameActions, GameState } from '../../state';
import { KeycapButton } from '../../ui';
import './system.css';

/** First load. Stays blank for a moment so that a fast server shows no flash of loading text. */
export function BootView() {
  return (
    <div className="q-view" role="status">
      <div className="q-view__boot">
        <span className="q-view__datum" aria-hidden="true" />
        <p className="t-kicker">Unrolling the sheet…</p>
      </div>
    </div>
  );
}

/** The first load failed: nothing to show but the way to try again. */
export function FatalView({ actions }: { game: GameState; actions: GameActions }) {
  const retry = useRef<HTMLButtonElement>(null);
  useEffect(() => retry.current?.focus({ preventScroll: true }), []);
  return (
    <div className="q-view">
      <div className="q-view__card" role="alert">
        <p className="t-kicker">No connection</p>
        <h1 className="t-prompt">Can't reach the exchange.</h1>
        <p className="t-body">Check your connection and try again.</p>
        <KeycapButton ref={retry} variant="primary" keycap="enter" onClick={actions.retry}>
          Retry
        </KeycapButton>
      </div>
    </div>
  );
}

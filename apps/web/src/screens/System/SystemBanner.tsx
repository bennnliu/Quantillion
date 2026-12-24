import type { GameActions, GameState } from '../../state';
import { Banner } from '../../ui';
import './system.css';

/** Conditions that sit above any screen (PLAN.md 1.11). Renders nothing when all is well. */
export function SystemBanner({ game, actions }: { game: GameState; actions: GameActions }) {
  // The first load has its own full view.
  if (game.phase === 'boot' || game.phase === 'fatal') return null;
  let banner = null;
  if (game.net === 'down') {
    banner = (
      <Banner tone="error" action={{ label: 'Retry', onClick: actions.retry }}>
        Connection lost. Your sheet is saved on the server.
      </Banner>
    );
  } else if (game.offline) {
    banner = <Banner>You are offline.</Banner>;
  } else if (game.error === 'rate') {
    banner = <Banner tone="error">Too many requests. Wait a moment and try again.</Banner>;
  }
  return banner && <div className="q-system">{banner}</div>;
}

import { dayLabel } from '@quantillion/shared';
import { type GameActions, type GameState, modeOf } from '../../state';
import { ProgressPips, useVisualViewport } from '../../ui';
import { Credits } from '../Credits';
import { openHelp } from '../Help';
import './header.css';

export function Header({ game }: { game: GameState; actions: GameActions }) {
  const { keyboard } = useVisualViewport();
  const playing = game.phase === 'countdown' || game.phase === 'answering' || game.phase === 'closing';
  const practice = game.run !== null && modeOf(game) === 'practice';
  // A daily run keeps the day it was opened on, even past midnight.
  const dayId = game.run?.dayId ?? game.day?.dayId;
  const sheetNo = game.run?.sheetNo ?? game.day?.sheetNo;
  // With the phone keyboard open there is room for one row: progress takes the place of the masthead.
  const collapsed = keyboard && playing;

  return (
    <header className="q-header" data-collapsed={collapsed || undefined}>
      {collapsed ? (
        <ProgressPips
          compact
          total={game.config.rounds}
          done={game.run?.rounds.filter((r) => r.status === 'done').length ?? 0}
          current={game.round + 1}
          profit={game.run?.total ?? 0}
        />
      ) : (
        <>
          <div className="q-header__name">
            <div className="q-header__mark">
              <svg className="q-header__glyph" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M1 21.500h22M3.500 23V13h4.500v10M10 23V2h5v21M17 23V9h4v14M12.500 2V0" />
              </svg>
              Quantillion
            </div>
            <Credits link={!playing} />
          </div>
          <div className="q-header__sheet">
            {practice ? (
              'Practice sheet'
            ) : dayId && sheetNo ? (
              // One element: text that a translator has moved cannot be removed piece by piece.
              <span>
                Sheet No. {sheetNo}
                <span className="q-header__dot" aria-hidden="true">
                  {' · '}
                </span>
                <span className="q-header__date">{dayLabel(dayId)}</span>
              </span>
            ) : null}
          </div>
          <button
            type="button"
            className="q-header__help"
            aria-label="How it works"
            aria-haspopup="dialog"
            onClick={openHelp}
          >
            <span aria-hidden="true">?</span>
          </button>
        </>
      )}
    </header>
  );
}

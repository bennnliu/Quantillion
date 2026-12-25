import { formatMoney, MAX_PROFIT, MAX_PROFIT_PER_ROUND, RANKS } from '@quantillion/shared';
import { useEffect } from 'react';
import { type GameActions, type GameState, screenOf } from '../../state';
import { Dialog } from '../../ui';
import { Credits } from '../Credits';
import { closeHelp, openHelp, useHelpOpen } from './store';
import { TierLegend } from './TierLegend';
import './help.css';

const RULES = [
  'Seven prompts. Each asks you to name one thing.',
  'You have 25 seconds. Type an answer and press Enter.',
  'Wrong or unlisted answers cost only time. Keep trying.',
  'Your first accepted answer is locked in: one per prompt.',
  `The rarer your answer, the more you make and the taller you build: up to ${formatMoney(MAX_PROFIT_PER_ROUND)} each.`,
  'Everyone gets the same sheet each day. It resets at midnight, New York time.',
];

/** `?` opens help where no one is typing against the clock. */
const KEY_SCREENS = new Set(['landing', 'reveal', 'results']);

/** Where Enter does the one thing to do on each screen. Results have no such control. */
const PRIMARY: Partial<Record<ReturnType<typeof screenOf>, string>> = {
  landing: '.q-strip__start',
  countdown: '.q-strip__input',
  answering: '.q-strip__input',
  closing: '.q-system .q-btn, .q-strip__input',
  reveal: '[data-reveal-next]',
};

export function HelpDialog({ game }: { game: GameState; actions: GameActions }) {
  const open = useHelpOpen();
  const screen = screenOf(game);
  const listens = KEY_SCREENS.has(screen);

  useEffect(() => {
    if (!listens) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      const el = e.target as HTMLElement | null;
      // A box that can be typed in keeps its characters.
      if (el instanceof HTMLInputElement && !el.readOnly && el.tabIndex !== -1) return;
      e.preventDefault();
      openHelp();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [listens]);

  // The flag lives outside React: do not leave it set for the next mount.
  useEffect(() => closeHelp, []);

  return (
    <Dialog
      open={open}
      onClose={closeHelp}
      title="How it works"
      // Back to the game rather than to "?": otherwise typing is lost and Enter opens this dialog again.
      returnFocus={() => document.querySelector<HTMLElement>(PRIMARY[screen] ?? 'none')}
    >
      <div className="q-help">
        <ol className="q-help__rules">
          {RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ol>
        <TierLegend lines />
        <p>Profit is play money: it is simply your score. A perfect sheet makes {formatMoney(MAX_PROFIT)}.</p>
        <div>
          <h3 className="q-help__heading">Your rank for the whole sheet</h3>
          <ul className="q-ranks">
            {RANKS.map((rank, i) => (
              <li key={rank.id} className="q-ranks__step">
                <span className="q-ranks__name">{rank.name}</span>
                <span className="q-ranks__from">
                  {i ? `from ${formatMoney(rank.min)}` : `under ${formatMoney(RANKS[1]!.min)}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p>Tiers are set by our editors, not by live voting. Counts of players, where shown, are real.</p>
        {game.config.standalone ? (
          <p>
            No account. Nothing leaves this device: answers are checked inside this page, and your place is kept here if
            the browser allows it.
          </p>
        ) : (
          <p>
            No account. One anonymous cookie keeps your place. Answers are checked on our server, and everything you
            enter is saved with your game under a random id, so leave out personal details. Cloudflare counts visits for
            us, without cookies.
          </p>
        )}
        <div>
          <h3 className="q-help__heading">Credits</h3>
          <Credits />
        </div>
      </div>
    </Dialog>
  );
}

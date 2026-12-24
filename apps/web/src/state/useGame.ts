import { useEffect, useState, useSyncExternalStore } from 'react';
import { type GameActions, GameController, type GameOptions } from './controller';
import type { GameState } from './machine';
import { formatHms } from './view';

export interface Game {
  game: GameState;
  actions: GameActions;
}

/** The whole game. Call it once, in App. Options are read on the first render only. */
export function useGame(options?: GameOptions): Game {
  const [controller] = useState(() => new GameController(options));
  const game = useSyncExternalStore(controller.subscribe, controller.getState);
  useEffect(() => {
    controller.connect();
    return () => controller.disconnect();
  }, [controller]);
  return { game, actions: controller };
}

/** Re-renders with the server time every `everyMs` while `active`. */
function useServerNow(actions: Pick<GameActions, 'serverNow'>, active: boolean, everyMs: number): number {
  const [, setNow] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(actions.serverNow()), everyMs);
    return () => clearInterval(id);
  }, [actions, active, everyMs]);
  return actions.serverNow();
}

export interface RoundClock {
  /** Whole seconds for "CLOCK STARTS IN 3". 0 once the clock runs. */
  startsIn: number;
  /** Clock time left, 0..roundMs. Full during the countdown. */
  remainingMs: number;
  /** Whole seconds to print: 25 at the start, 0 only at zero. */
  seconds: number;
  /** remainingMs / roundMs, 1..0. */
  fraction: number;
}

/** Clock of the round on screen. null when no round is being played. Call it in the timer component only. */
export function useRoundClock({ game, actions }: Game, everyMs = 100): RoundClock | null {
  const current = game.phase === 'countdown' || game.phase === 'answering' ? (game.run?.current ?? null) : null;
  const now = useServerNow(actions, current !== null, everyMs);
  if (game.phase === 'closing') return { startsIn: 0, remainingMs: 0, seconds: 0, fraction: 0 };
  if (!current) return null;
  const roundMs = current.deadlineAt - current.startsAt;
  const remainingMs = Math.min(roundMs, Math.max(0, current.deadlineAt - now));
  return {
    startsIn: Math.max(0, Math.ceil((current.startsAt - now) / 1000)),
    remainingMs,
    seconds: Math.ceil(remainingMs / 1000),
    fraction: roundMs > 0 ? remainingMs / roundMs : 0,
  };
}

/** "hh:mm:ss" until the next sheet, or null before the session has loaded. */
export function useResetCountdown({ game, actions }: Game): string | null {
  const now = useServerNow(actions, game.day !== null, 250);
  return game.day ? formatHms(game.day.resetsAt - now) : null;
}

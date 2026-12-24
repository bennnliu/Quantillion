import { useSyncExternalStore } from 'react';

/** The help dialog's open flag. It is pure presentation, so it stays out of the game state. */
let open = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (open === next) return;
  open = next;
  for (const listener of [...listeners]) listener();
}

export const openHelp = () => set(true);
export const closeHelp = () => set(false);

export function useHelpOpen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => open,
    () => false,
  );
}

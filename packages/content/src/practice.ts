import { conflictTest, type Conflicts } from './schedule';

const MAX_RESTARTS = 20;

/**
 * One prompt per slot, in slot order. Prefers prompts outside `avoid`; never picks a conflict pair
 * unless MAX_RESTARTS draws all ended without a free prompt (impossible with the planned bank).
 */
export function pickPractice(
  slots: readonly (readonly string[])[],
  conflicts: Conflicts,
  avoid: ReadonlySet<string>,
  random: () => number,
): string[] {
  const conflicting = conflictTest(conflicts);
  const pick = (ids: readonly string[]) => ids[Math.min(ids.length - 1, Math.floor(random() * ids.length))]!;
  for (let attempt = 0; attempt <= MAX_RESTARTS; attempt++) {
    const picked: string[] = [];
    for (const ids of slots) {
      const free = ids.filter((id) => !picked.some((other) => conflicting(id, other)));
      const fresh = free.filter((id) => !avoid.has(id));
      if (fresh.length) picked.push(pick(fresh));
      else if (free.length) picked.push(pick(free));
      else break;
    }
    if (picked.length === slots.length) return picked;
  }
  return slots.map(pick);
}

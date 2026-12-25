import { hash8 } from '@quantillion/shared';
import { plannedPrompt, plannedSlots } from './plan';
import type { ContentIssue } from './validate';

export const SCHEDULE_ROWS = 420;
/** Smallest allowed distance, in days, between two uses of a prompt: nothing repeats within a month. */
export const MIN_GAP_DAYS = 30;
const ATTEMPTS = 200;

export type Conflicts = readonly (readonly [string, string])[];

/** Small seeded generator returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function conflictTest(conflicts: Conflicts): (a: string, b: string) => boolean {
  const pairs = new Set(conflicts.flatMap(([a, b]) => [`${a} ${b}`, `${b} ${a}`]));
  return (a, b) => pairs.has(`${a} ${b}`);
}

export interface GenerateOptions {
  conflicts: Conflicts;
  /** Seven lists of ids, each longer than MIN_GAP_DAYS. Defaults to the content plan. */
  slots?: readonly (readonly string[])[];
  rows?: number;
  /** Existing rows; those before sheet `from` are kept as they are. */
  keep?: readonly (readonly string[])[];
  /** First sheet number to (re)generate. */
  from?: number;
}

/** Reproducible: the same input always gives the same rows. */
export function generateSchedule(o: GenerateOptions): string[][] {
  const slots = o.slots ?? plannedSlots();
  const total = o.rows ?? SCHEDULE_ROWS;
  const from = o.from ?? 1;
  // With exactly MIN_GAP_DAYS prompts the first month would repeat for ever, sheet by sheet.
  if (slots.some((ids) => ids.length <= MIN_GAP_DAYS))
    throw new Error(`Every slot needs more than ${MIN_GAP_DAYS} prompts.`);
  if (!Number.isInteger(total) || total <= 0) throw new Error('The row count must be a positive whole number.');
  if (!Number.isInteger(from) || from < 1 || from > total) throw new Error(`--from must be between 1 and ${total}.`);
  const kept = (o.keep ?? []).slice(0, from - 1).map((row) => [...row]);
  if (kept.length !== from - 1)
    throw new Error(`Cannot start at sheet ${from}: only ${kept.length} earlier sheets exist.`);

  const conflicting = conflictTest(o.conflicts);
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const rows = fill(kept, slots, total, conflicting, attempt);
    if (rows) return rows;
  }
  throw new Error(`No valid order from sheet ${from} on. Start at a different sheet or remove conflicts.`);
}

/** All rows, or null if this attempt hits a day without a valid sheet. */
function fill(
  kept: readonly string[][],
  slots: readonly (readonly string[])[],
  total: number,
  conflicting: (a: string, b: string) => boolean,
  attempt: number,
): string[][] | null {
  const rows = [...kept];
  const lastUse = new Map(rows.flatMap((row, day) => row.map((id): [string, number] => [id, day])));
  while (rows.length < total) {
    const day = rows.length;
    const choices = slots.map((ids, s) => {
      const random = mulberry32(Number.parseInt(hash8(`quantillion:${day}:${s + 1}:${attempt}`), 16));
      // Longest unused first, give or take a few days, so that no prompt is forgotten and the order keeps changing.
      return ids
        .map((id) => ({ id, last: lastUse.get(id) ?? -total }))
        .filter(({ last }) => day - last >= MIN_GAP_DAYS)
        .map(({ id, last }) => ({ id, rank: last + 4 * random() }))
        .sort((a, b) => a.rank - b.rank)
        .map(({ id }) => id);
    });
    const row = pickRow(choices, conflicting);
    if (!row) return null;
    rows.push(row);
    for (const id of row) lastUse.set(id, day);
  }
  return rows;
}

/** One id from each list, the earliest ones that go together. */
function pickRow(
  choices: readonly (readonly string[])[],
  conflicting: (a: string, b: string) => boolean,
  row: string[] = [],
): string[] | null {
  const next = choices[row.length];
  if (!next) return row;
  for (const id of next) {
    if (row.some((other) => conflicting(id, other))) continue;
    const full = pickRow(choices, conflicting, [...row, id]);
    if (full) return full;
  }
  return null;
}

const error = (code: string, message: string): ContentIssue => ({ level: 'error', code, message });

export function validateConflicts(raw: unknown): { conflicts: [string, string][]; issues: ContentIssue[] } {
  const isPair = (p: unknown): p is [string, string] =>
    Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'string');
  if (!Array.isArray(raw) || !raw.every(isPair)) {
    return { conflicts: [], issues: [error('CONFLICTS_SHAPE', 'conflicts.json must be a list of [id, id] pairs.')] };
  }
  const issues: ContentIssue[] = [];
  const seen = new Set<string>();
  for (const pair of raw) {
    const name = pair.join(' / ');
    for (const id of pair) {
      if (!plannedPrompt(id))
        issues.push(error('CONFLICT_UNKNOWN_ID', `Conflict ${name}: "${id}" is not a prompt id.`));
    }
    const [a, b] = pair.map((id) => plannedPrompt(id)?.slot);
    if (a !== undefined && a === b)
      issues.push(error('CONFLICT_SAME_SLOT', `Conflict ${name}: both are in slot ${a}, so they never meet.`));
    const key = [...pair].sort().join(' ');
    if (seen.has(key)) issues.push(error('CONFLICT_DUPLICATE', `Conflict ${name} is listed twice.`));
    seen.add(key);
  }
  return { conflicts: raw, issues };
}

export function validateSchedule(raw: unknown, conflicts: Conflicts): { schedule: string[][]; issues: ContentIssue[] } {
  const isRow = (r: unknown): r is string[] => Array.isArray(r) && r.every((x) => typeof x === 'string');
  if (!Array.isArray(raw) || !raw.every(isRow) || raw.length === 0) {
    return {
      schedule: [],
      issues: [error('SCHEDULE_SHAPE', 'schedule.json must be a non-empty list of rows of prompt ids.')],
    };
  }
  const issues: ContentIssue[] = [];
  const conflicting = conflictTest(conflicts);
  const lastUse = new Map<string, number>();
  for (const [i, row] of raw.entries()) {
    const sheet = `Sheet ${i + 1}`;
    if (row.length !== 7) issues.push(error('SCHEDULE_ROW', `${sheet} has ${row.length} prompts instead of 7.`));
    for (const [s, id] of row.entries()) {
      const slot = plannedPrompt(id)?.slot;
      if (slot === undefined) issues.push(error('SCHEDULE_UNKNOWN_ID', `${sheet}: "${id}" is not a prompt id.`));
      else if (slot !== s + 1)
        issues.push(error('SCHEDULE_SLOT', `${sheet}: "${id}" is in place ${s + 1} but belongs to slot ${slot}.`));
      for (const other of row.slice(s + 1)) {
        if (conflicting(id, other))
          issues.push(error('SCHEDULE_CONFLICT', `${sheet} has the conflict pair ${id} / ${other}.`));
      }
      const last = lastUse.get(id);
      if (last !== undefined && i - last < MIN_GAP_DAYS)
        issues.push(
          error(
            'SCHEDULE_GAP',
            `"${id}" is on sheets ${last + 1} and ${i + 1}; the gap must be at least ${MIN_GAP_DAYS} days.`,
          ),
        );
      lastUse.set(id, i);
    }
  }
  return { schedule: raw, issues };
}

/** The most characters that `npm run format` leaves on one line. */
const LINE_WIDTH = 120;

/** schedule.json as `npm run format` writes it, so that a new schedule only changes the lines of changed sheets. */
export function formatSchedule(rows: readonly (readonly string[])[]): string {
  const lines = rows.map((row, i) => {
    const comma = i < rows.length - 1 ? ',' : '';
    const ids = row.map((id) => JSON.stringify(id));
    const line = `  [${ids.join(', ')}]${comma}`;
    return line.length <= LINE_WIDTH ? line : `  [\n    ${ids.join(',\n    ')}\n  ]${comma}`;
  });
  return `[\n${lines.join('\n')}\n]\n`;
}

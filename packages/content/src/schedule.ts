import { hash8 } from '@quantillion/shared';
import { plannedPrompt, plannedSlots } from './plan';
import type { ContentIssue } from './validate';

/** Days in which every prompt is used exactly once (= prompts per slot). */
export const CYCLE_DAYS = 6;
export const SCHEDULE_ROWS = 420;
/** Smallest allowed distance, in days, between two uses of a prompt. */
export const MIN_GAP_DAYS = 3;
const RETRIES_PER_SLOT = 500;
const CYCLE_ATTEMPTS = 100;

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

function shuffled(ids: readonly string[], seed: string): string[] {
  const random = mulberry32(Number.parseInt(hash8(seed), 16));
  const out = [...ids];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function conflictTest(conflicts: Conflicts): (a: string, b: string) => boolean {
  const pairs = new Set(conflicts.flatMap(([a, b]) => [`${a} ${b}`, `${b} ${a}`]));
  return (a, b) => pairs.has(`${a} ${b}`);
}

export interface GenerateOptions {
  conflicts: Conflicts;
  /** Seven lists of six ids. Defaults to the content plan. */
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
  if (slots.some((ids) => ids.length !== CYCLE_DAYS))
    throw new Error(`Every slot needs exactly ${CYCLE_DAYS} prompts.`);
  if (!Number.isInteger(total) || total <= 0 || total % CYCLE_DAYS)
    throw new Error(`The row count must be a multiple of ${CYCLE_DAYS}.`);
  if (!Number.isInteger(from) || from < 1 || from > total) throw new Error(`--from must be between 1 and ${total}.`);
  const kept = (o.keep ?? []).slice(0, from - 1).map((row) => [...row]);
  if (kept.length !== from - 1)
    throw new Error(`Cannot start at sheet ${from}: only ${kept.length} earlier sheets exist.`);

  const conflicting = conflictTest(o.conflicts);
  const rows = kept;
  while (rows.length < total) {
    const cycle = Math.floor(rows.length / CYCLE_DAYS);
    let next: string[][] | null = null;
    for (let attempt = 0; attempt < CYCLE_ATTEMPTS && !next; attempt++) {
      next = fillCycle(rows, cycle, attempt, slots, total, conflicting);
    }
    if (!next)
      throw new Error(
        `No valid order for sheets ${rows.length + 1} to ${(cycle + 1) * CYCLE_DAYS}. Start at a different sheet.`,
      );
    rows.push(...next);
  }
  return rows;
}

/** The rows from rows.length to the end of the cycle, or null if this attempt hits a dead end. */
function fillCycle(
  rows: readonly string[][],
  cycle: number,
  attempt: number,
  slots: readonly (readonly string[])[],
  total: number,
  conflicting: (a: string, b: string) => boolean,
): string[][] | null {
  const start = rows.length;
  const end = (cycle + 1) * CYCLE_DAYS;
  const out: string[][] = Array.from({ length: end - start }, () => []);
  for (const [s, ids] of slots.entries()) {
    const used = new Set(rows.slice(cycle * CYCLE_DAYS).map((row) => row[s]));
    const usable = (id: string, d: number) => {
      const day = start + d;
      if (out[d]!.some((other) => conflicting(id, other))) return false;
      for (let gap = 1; gap < MIN_GAP_DAYS; gap++) {
        // Days before this one, and the first days again when the last cycle wraps round.
        if (day - gap < start && rows[day - gap]?.[s] === id) return false;
        if (day + gap >= total && rows[day + gap - total]?.[s] === id) return false;
      }
      return true;
    };
    let order: string[] | null = null;
    for (let r = 0; r < RETRIES_PER_SLOT && !order; r++) {
      const retry = attempt * RETRIES_PER_SLOT + r;
      const candidate = shuffled(ids, `quantillion:${cycle}:${s + 1}:${retry}`).filter((id) => !used.has(id));
      if (candidate.length === out.length && candidate.every(usable)) order = candidate;
    }
    if (!order) return null;
    for (const [d, id] of order.entries()) out[d]!.push(id);
  }
  return out;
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
  if (raw.length % CYCLE_DAYS)
    issues.push(error('SCHEDULE_LENGTH', `${raw.length} rows is not a multiple of ${CYCLE_DAYS}.`));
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
      for (let gap = 1; gap < Math.min(MIN_GAP_DAYS, raw.length); gap++) {
        const again = (i + gap) % raw.length;
        if (raw[again]!.includes(id))
          issues.push(
            error(
              'SCHEDULE_GAP',
              `"${id}" is on sheets ${i + 1} and ${again + 1}; the gap must be at least ${MIN_GAP_DAYS} days.`,
            ),
          );
      }
    }
  }
  for (let start = 0; start < raw.length; start += CYCLE_DAYS) {
    const ids = raw.slice(start, start + CYCLE_DAYS).flat();
    const repeated = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
    if (repeated.length)
      issues.push(
        error(
          'SCHEDULE_CYCLE',
          `Sheets ${start + 1} to ${start + CYCLE_DAYS} use ${repeated.join(', ')} more than once.`,
        ),
      );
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

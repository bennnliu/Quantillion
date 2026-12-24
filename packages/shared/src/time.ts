import { SHEET_EPOCH_DAY, TIME_ZONE } from './constants';

const DAY_MS = 86_400_000;
const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

interface WallTime {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
  ss: number;
}

function wallTime(epochMs: number): WallTime {
  const out: Record<string, number> = {};
  for (const p of partsFmt.formatToParts(new Date(epochMs))) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return { y: out.year!, m: out.month!, d: out.day!, hh: out.hour!, mm: out.minute!, ss: out.second! };
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Calendar day in America/New_York, as YYYY-MM-DD. The only definition of "today" in the game. */
export function dayIdFor(epochMs: number): string {
  const w = wallTime(epochMs);
  return `${pad(w.y, 4)}-${pad(w.m)}-${pad(w.d)}`;
}

export function isDayId(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/** Whole calendar days from a to b (b - a). Both are YYYY-MM-DD. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

/** Sheet No. 1 is SHEET_EPOCH_DAY. Days before it clamp to 1. */
export function sheetNoFor(dayId: string): number {
  return Math.max(1, daysBetween(SHEET_EPOCH_DAY, dayId) + 1);
}

/** Epoch ms of the next midnight in America/New_York strictly after epochMs. Correct across DST changes. */
export function nextResetAt(epochMs: number): number {
  const w = wallTime(epochMs);
  // Wall-clock ms elapsed since local midnight, then step to the next local midnight and correct for a DST shift.
  const sinceMidnight = ((w.hh * 60 + w.mm) * 60 + w.ss) * 1000 + (epochMs % 1000);
  let t = epochMs - sinceMidnight + DAY_MS;
  for (let i = 0; i < 3; i++) {
    const x = wallTime(t);
    const off = ((x.hh * 60 + x.mm) * 60 + x.ss) * 1000;
    if (off === 0) break;
    t += off > DAY_MS / 2 ? DAY_MS - off : -off;
  }
  return t;
}

/** "THU 24 DEC 2026" for a day id. */
export function dayLabel(dayId: string): string {
  const d = new Date(`${dayId}T12:00:00Z`);
  const wd = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][d.getUTCDay()]!;
  const mo = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][d.getUTCMonth()]!;
  return `${wd} ${pad(d.getUTCDate())} ${mo} ${d.getUTCFullYear()}`;
}

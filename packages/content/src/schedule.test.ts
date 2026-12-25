import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkSheetFiles } from './check';
import { contentRoot } from './load';
import { PROMPT_PLAN, plannedPrompt, plannedSlots } from './plan';
import { pickPractice } from './practice';
import {
  conflictTest,
  formatSchedule,
  generateSchedule,
  MIN_GAP_DAYS,
  mulberry32,
  SCHEDULE_ROWS,
  validateConflicts,
  validateSchedule,
} from './schedule';

const { schedule, conflicts, issues } = checkSheetFiles();
const conflicting = conflictTest(conflicts);
const hasConflict = (row: readonly string[]) => row.some((a) => row.some((b) => conflicting(a, b)));
const codes = (rows: unknown) => new Set(validateSchedule(rows, conflicts).issues.map((i) => i.code));
const editRow = (change: (rows: string[][]) => void) => {
  const rows = schedule.map((r) => [...r]);
  change(rows);
  return rows;
};

describe('plan', () => {
  it('has 31 prompts per slot, one for each day of the longest month', () => {
    expect(PROMPT_PLAN).toHaveLength(217);
    expect(plannedSlots().map((s) => s.length)).toEqual(Array(7).fill(31));
    expect(new Set(PROMPT_PLAN.map((p) => p.id)).size).toBe(217);
  });
});

describe('committed schedule.json and conflicts.json', () => {
  it('are valid', () => {
    expect(issues).toEqual([]);
    expect(schedule.length).toBeGreaterThanOrEqual(SCHEDULE_ROWS);
  });

  it('hold the required properties on every row, checked independently of the validator', () => {
    const lastUse = new Map<string, number>();
    schedule.forEach((row, day) => {
      expect(row.map((id) => plannedPrompt(id)?.slot)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(hasConflict(row)).toBe(false);
      for (const id of row) {
        expect(day - (lastUse.get(id) ?? -99)).toBeGreaterThanOrEqual(MIN_GAP_DAYS);
        lastUse.set(id, day);
      }
    });
    // Any 34 days hold the whole bank, and the first month does so without a repeat.
    expect(new Set(schedule.slice(0, 31).flat()).size).toBe(217);
    for (let d = 0; d + 34 <= schedule.length; d++) expect(new Set(schedule.slice(d, d + 34).flat()).size).toBe(217);
  });
});

describe('formatSchedule', () => {
  it('writes the committed file unchanged, so a new schedule only shows real changes', () => {
    expect(formatSchedule(schedule)).toBe(readFileSync(join(contentRoot(), 'schedule.json'), 'utf8'));
  });
});

describe('generateSchedule', () => {
  it('is reproducible', () => {
    expect(generateSchedule({ conflicts })).toEqual(generateSchedule({ conflicts }));
  });

  it.each([1, 2, 6, 7, 10, 12, 200, 420])('keeps earlier rows and stays valid from sheet %i', (from) => {
    const rows = generateSchedule({ conflicts, keep: schedule, from });
    expect(rows.slice(0, from - 1)).toEqual(schedule.slice(0, from - 1));
    expect(rows).toHaveLength(SCHEDULE_ROWS);
    expect(validateSchedule(rows, conflicts).issues).toEqual([]);
  });

  it('can extend the schedule', () => {
    const rows = generateSchedule({ conflicts, keep: schedule, from: 421, rows: 432 });
    expect(rows.slice(0, 420)).toEqual(schedule.slice(0, 420));
    expect(validateSchedule(rows, conflicts).issues).toEqual([]);
  });

  it('refuses bad input', () => {
    expect(() => generateSchedule({ conflicts, from: 5 })).toThrow(/only 0 earlier/);
    expect(() => generateSchedule({ conflicts, from: Number.NaN })).toThrow(/--from/);
    expect(() => generateSchedule({ conflicts, rows: 0 })).toThrow(/whole number/);
    expect(() => generateSchedule({ conflicts, slots: [['a']] })).toThrow(/more than 30/);
    const impossible = plannedSlots()[1]!.map((id): [string, string] => ['currency', id]);
    expect(() => generateSchedule({ conflicts: impossible, rows: 6 })).toThrow(/No valid order/);
  });
});

describe('validateSchedule and validateConflicts', () => {
  it('report each broken rule', () => {
    expect(codes('x')).toContain('SCHEDULE_SHAPE');
    expect(codes(editRow((r) => void r[0]!.pop()))).toContain('SCHEDULE_ROW');
    expect(
      codes(
        editRow((r) => {
          r[0]![0] = 'nope';
        }),
      ),
    ).toContain('SCHEDULE_UNKNOWN_ID');
    expect(codes(editRow((r) => void r[0]!.reverse()))).toContain('SCHEDULE_SLOT');
    expect(
      codes(
        editRow((r) => {
          r[1] = [...r[0]!];
        }),
      ),
    ).toContain('SCHEDULE_GAP');
    expect(codes(editRow((r) => Object.assign(r[0]!, { 0: 'market-animal', 3: 'trading-slang' })))).toContain(
      'SCHEDULE_CONFLICT',
    );
    const conflict = (raw: unknown) => validateConflicts(raw).issues.map((i) => i.code);
    expect(conflict([['bank']])).toEqual(['CONFLICTS_SHAPE']);
    expect(conflict([['bank', 'nope']])).toEqual(['CONFLICT_UNKNOWN_ID']);
    expect(conflict([['bank', 'sp500']])).toEqual(['CONFLICT_SAME_SLOT']);
    expect(
      conflict([
        ['bank', 'central-bank'],
        ['central-bank', 'bank'],
      ]),
    ).toEqual(['CONFLICT_DUPLICATE']);
  });
});

describe('pickPractice', () => {
  const slots = plannedSlots();
  it('gives one prompt per slot, no conflicts, nothing from avoid', () => {
    const random = mulberry32(1);
    let previous: string[] = [];
    for (let i = 0; i < 3000; i++) {
      const avoid = new Set([...schedule[i % 420]!, ...previous]);
      const sheet = pickPractice(slots, conflicts, avoid, random);
      expect(sheet.every((id, s) => slots[s]!.includes(id))).toBe(true);
      expect(hasConflict(sheet)).toBe(false);
      expect(sheet.filter((id) => avoid.has(id))).toEqual([]);
      previous = sheet;
    }
  });

  it('ignores avoid when a slot has nothing else, and always terminates', () => {
    const everything = new Set(slots.flat());
    expect(hasConflict(pickPractice(slots, conflicts, everything, mulberry32(2)))).toBe(false);
    expect(pickPractice(slots, conflicts, new Set(), () => 1)).toHaveLength(7);
    expect(pickPractice([['a'], ['b']], [['a', 'b']], new Set(), () => 0)).toEqual(['a', 'b']);
  });
});

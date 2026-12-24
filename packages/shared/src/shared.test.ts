import { describe, expect, it } from 'vitest';
import {
  AnswerRequestSchema,
  PromptFileSchema,
  RANKS,
  SCORING_TIER_IDS,
  TIERS,
  TIER_IDS,
  dayIdFor,
  dayLabel,
  hash8,
  nextResetAt,
  rankFor,
  sheetNoFor,
  slugify,
} from './index';

describe('tiers and ranks', () => {
  it('has seven tiers with the agreed points and floors of 5 bps', () => {
    expect(TIER_IDS.map((t) => TIERS[t].bps)).toEqual([0, 10, 15, 30, 60, 85, 100]);
    for (const t of TIER_IDS) expect(TIERS[t].floors * 5).toBe(TIERS[t].bps);
    expect(SCORING_TIER_IDS).toHaveLength(6);
    expect(new Set(TIER_IDS.map((t) => TIERS[t].glyph)).size).toBe(7);
  });
  it('rank bands cover 0..700 with no gaps', () => {
    expect(RANKS[0]!.min).toBe(0);
    expect(RANKS[RANKS.length - 1]!.max).toBe(700);
    for (let i = 1; i < RANKS.length; i++) expect(RANKS[i]!.min).toBe(RANKS[i - 1]!.max + 1);
    expect(rankFor(0).id).toBe('hugger');
    expect(rankFor(149).id).toBe('hugger');
    expect(rankFor(150).id).toBe('picker');
    expect(rankFor(700).id).toBe('quantillionaire');
  });
});

describe('time', () => {
  it('uses New York calendar days', () => {
    expect(dayIdFor(Date.parse('2026-12-24T04:59:59Z'))).toBe('2026-12-23');
    expect(dayIdFor(Date.parse('2026-12-24T05:00:00Z'))).toBe('2026-12-24');
    expect(dayIdFor(Date.parse('2027-07-01T03:59:59Z'))).toBe('2027-06-30');
    expect(dayIdFor(Date.parse('2027-07-01T04:00:00Z'))).toBe('2027-07-01');
  });
  it('finds the next reset across DST changes', () => {
    expect(nextResetAt(Date.parse('2026-12-24T12:00:00Z'))).toBe(Date.parse('2026-12-25T05:00:00Z'));
    expect(nextResetAt(Date.parse('2026-12-25T05:00:00Z'))).toBe(Date.parse('2026-12-26T05:00:00Z'));
    // Spring forward: 14 Mar 2027 (23 h day). Fall back: 7 Nov 2027 (25 h day).
    expect(nextResetAt(Date.parse('2027-03-14T06:00:00Z'))).toBe(Date.parse('2027-03-15T04:00:00Z'));
    expect(nextResetAt(Date.parse('2027-03-14T04:59:59Z'))).toBe(Date.parse('2027-03-14T05:00:00Z'));
    expect(nextResetAt(Date.parse('2027-11-07T05:30:00Z'))).toBe(Date.parse('2027-11-08T05:00:00Z'));
    expect(nextResetAt(Date.parse('2027-11-07T03:59:59Z'))).toBe(Date.parse('2027-11-07T04:00:00Z'));
    for (let t = Date.parse('2027-01-01T00:00:00Z'); t < Date.parse('2028-01-01T00:00:00Z'); t += 3_600_000 * 7) {
      const r = nextResetAt(t);
      expect(r).toBeGreaterThan(t);
      expect(r - t).toBeLessThanOrEqual(25 * 3_600_000);
      expect(dayIdFor(r)).not.toBe(dayIdFor(r - 1));
    }
  });
  it('numbers sheets from the epoch day', () => {
    expect(sheetNoFor('2026-12-24')).toBe(1);
    expect(sheetNoFor('2026-12-25')).toBe(2);
    expect(sheetNoFor('2027-12-24')).toBe(366);
    expect(dayLabel('2026-12-24')).toBe('THU 24 DEC 2026');
  });
});

describe('slug and schemas', () => {
  it('slugifies awkward names', () => {
    expect(slugify('C++')).toBe('c-plus-plus');
    expect(slugify('C#')).toBe('c-sharp');
    expect(slugify('Polish złoty')).toBe('polish-zloty');
    expect(slugify('S&P 500')).toBe('s-and-p-500');
    expect(slugify("Where Are the Customers' Yachts?")).toBe('where-are-the-customers-yachts');
    expect(hash8('currency:usd')).toMatch(/^[0-9a-f]{8}$/);
  });
  it('validates answer requests', () => {
    expect(AnswerRequestSchema.safeParse({ text: 'vanna', attemptId: 'abcdefgh' }).success).toBe(true);
    expect(AnswerRequestSchema.safeParse({ text: '  ', attemptId: 'abcdefgh' }).success).toBe(false);
    expect(AnswerRequestSchema.safeParse({ text: '', attemptId: 'abcdefgh', final: true }).success).toBe(true);
    expect(
      AnswerRequestSchema.safeParse({ text: '', attemptId: 'abcdefgh', suggestionId: 'sg_12345678' }).success,
    ).toBe(true);
    expect(AnswerRequestSchema.safeParse({ text: 'x'.repeat(61), attemptId: 'abcdefgh' }).success).toBe(false);
    expect(AnswerRequestSchema.safeParse({ text: 'x', attemptId: 'abcdefgh', extra: 1 }).success).toBe(false);
  });
  it('validates a prompt file and applies defaults', () => {
    const answers = Array.from({ length: 12 }, (_, i) => ({ display: `Answer ${i}` }));
    const r = PromptFileSchema.safeParse({
      id: 'currency',
      slot: 1,
      text: 'Name a currency in circulation.',
      label: 'Currency',
      category: 'World markets',
      scope: 'National and supranational currencies in ISO 4217.',
      asOf: '2026-11-30',
      difficulty: 1,
      target: 150,
      sources: ['https://www.six-group.com/'],
      answers,
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.tail).toEqual([]);
      expect(r.data.strip.suffix).toEqual([]);
      expect(r.data.answers[0]!.aliases).toEqual([]);
    }
  });
});

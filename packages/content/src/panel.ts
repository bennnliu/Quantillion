import { matchAnswer, type PromptIndex } from '@quantillion/engine';
import type { ScoringTierId } from '@quantillion/shared';

export type PanelFile = Record<string, string[]>;

export interface PanelRow {
  persona: string;
  /** 1 = the first answer that came to mind. */
  position: number;
  text: string;
  kind: 'exact' | 'ambiguous' | 'suggest' | 'close' | 'unknown';
  /** Set when accepted. */
  answer: { id: string; display: string; tier: ScoringTierId } | null;
  /** Possible answers when ambiguous or suggested. */
  options: string[];
}

export interface PanelViolation {
  rule: 'TOP5_TOO_RARE' | 'UNANIMOUS_TOO_RARE';
  display: string;
  tier: ScoringTierId;
  personas: string[];
}

export interface PanelReport {
  rows: PanelRow[];
  rejected: PanelRow[];
  violations: PanelViolation[];
}

const FIRST_ANSWERS = 5;
const SELDOM: readonly ScoringTierId[] = ['rare', 'veryrare', 'jackpot'];

/** How one prompt judges the panel's answers, and which tiers break the calibration rules. */
export function judgePanel(index: PromptIndex, answers: ReadonlyMap<string, readonly string[]>): PanelReport {
  const rows: PanelRow[] = [];
  for (const [persona, texts] of answers) {
    for (const [i, text] of texts.entries()) {
      const m = matchAnswer(index, text, { allowFuzzy: true });
      const hit = m.kind === 'exact' ? index.answers.get(m.answerId)! : null;
      const ids = m.kind === 'ambiguous' ? m.answerIds : m.kind === 'suggest' ? [m.answerId] : [];
      rows.push({
        persona,
        position: i + 1,
        text,
        kind: m.kind,
        answer: hit && { id: hit.id, display: hit.display, tier: hit.tier },
        options: ids.map((id) => index.answers.get(id)?.display ?? id),
      });
    }
  }

  const violations: PanelViolation[] = [];
  const hits = new Map<string, PanelRow[]>();
  for (const row of rows) if (row.answer) hits.set(row.answer.id, [...(hits.get(row.answer.id) ?? []), row]);
  for (const group of hits.values()) {
    const { display, tier } = group[0]!.answer!;
    if (!SELDOM.includes(tier)) continue;
    const early = [...new Set(group.filter((r) => r.position <= FIRST_ANSWERS).map((r) => r.persona))];
    const everyone = [...new Set(group.map((r) => r.persona))];
    if (early.length >= 2) violations.push({ rule: 'TOP5_TOO_RARE', display, tier, personas: early });
    else if (answers.size >= 3 && everyone.length === answers.size) {
      violations.push({ rule: 'UNANIMOUS_TOO_RARE', display, tier, personas: everyone });
    }
  }
  return { rows, rejected: rows.filter((r) => r.kind !== 'exact' && r.kind !== 'ambiguous'), violations };
}

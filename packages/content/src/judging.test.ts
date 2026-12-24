import { buildIndex, matchAnswer } from '@quantillion/engine';
import { describe, expect, it } from 'vitest';
import { checkPromptFile } from './check';

/** Judgements of the real prompts that testers once found wrong. */
function judge(id: string) {
  const { index } = buildIndex(checkPromptFile(id).prompt!);
  return (text: string): string | string[] => {
    const found = matchAnswer(index, text, { allowFuzzy: true });
    const name = (answerId: string) => index.answers.get(answerId)!.display;
    if (found.kind === 'exact') return name(found.answerId);
    return found.kind === 'ambiguous' ? found.answerIds.map(name) : found.kind;
  };
}

const CASES: [prompt: string, text: string, expected: string | string[]][] = [
  ['algorithm', 'A* search', 'A*'],
  ['algorithm', 'search', 'unknown'],
  ['bond-type', 'bank', 'unknown'],
  ['bond-type', 'bank bond', 'Bank bond'],
  ['bond-type', 'japan', 'unknown'],
  ['bond-type', 'Japanese bonds', 'JGB'],
  ['bond-type', 'uk', 'unknown'],
  ['bond-type', 'UK bond', 'Gilt'],
  ['economic-indicator', 'trade', 'unknown'],
  ['economic-indicator', 'trade data', 'Trade balance'],
  ['option-strategy', 'long put spread', 'Bear put spread'],
  ['option-strategy', 'long call spread', 'Bull call spread'],
  ['option-strategy', 'short put spread', 'Bull put spread'],
  ['stock-index', 'all share index', 'unknown'],
  ['stock-index', 'composite index', 'unknown'],
  ['stock-index', 'JSE All Share Index', 'FTSE/JSE All Share'],
  ['stock-index', 'Shanghai Composite Index', 'SSE Composite'],
  ['theorem', 'gauss', ['Gauss-Markov theorem', 'Divergence theorem', 'Gauss-Bonnet theorem', "Gauss's lemma"]],
  ['theorem', 'gauss theorem', 'Divergence theorem'],
  ['sp500', 'NXP Semiconductors N.V.', 'NXP Semiconductors'],
  ['sp500', 'Chubb Limited', 'Chubb'],
  ['dow-ever', 'Alcoa Limited', 'Alcoa'],
  ['global-company', 'Medtronic', 'Medtronic'],
  ['global-company', 'Seagate', 'Seagate'],
  ['global-company', 'Schlumberger', 'SLB'],
  ['global-company', 'Volvo AB', 'Volvo'],
  ['global-company', 'Maersk A/S', 'Maersk'],
  ['global-company', 'Eni S.p.A.', 'Eni'],
  ['global-company', 'Tesla', 'unknown'],
];

describe('judging the real prompts', () => {
  const judges = new Map([...new Set(CASES.map(([id]) => id))].map((id) => [id, judge(id)]));
  it.each(CASES)('%s: %s', (id, text, expected) => expect(judges.get(id)!(text)).toEqual(expected));
});

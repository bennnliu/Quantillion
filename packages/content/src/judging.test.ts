import { buildIndex, matchAnswer, normalize } from '@quantillion/engine';
import { describe, expect, it } from 'vitest';
import { checkPromptFile } from './check';
import { PROMPT_PLAN } from './plan';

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
  ['programming-language', 'J ++', 'J++'],
  ['programming-language', 'C♯', 'C#'],
  ['quant-model', 'C.I.R.++', 'CIR++'],
  ['economic-indicator', 'Kenyan CPI', 'Consumer Price Index'],
  ['broker-platform', 'Marex Group', 'Marex'],
  ['broker-platform', 'ING Group', 'ING'],
  ['bank', 'ING Groep N.V.', 'ING'],
  ['bank', 'DBS Group Holdings Ltd', 'DBS'],
  ['exchange', 'London Stock Exchange Group plc', 'London Stock Exchange'],
  ['hedge-fund', 'Elliott Management Corporation', 'Elliott Management'],
  ['exchange', 'Nepal Stock Exchange', 'Nepal Stock Exchange'],
  ['exchange', 'UK Group', 'unknown'],
  ['order-type', 'gtt', 'Good till triggered'],
  ['order-type', 'cover order', 'Cover order'],
  ['bond-type', 'sgb', 'Sovereign Gold Bond'],
  ['bond-type', 'airline bond', 'unknown'],
  ['investor', 'nikhil kamath', 'Nikhil Kamath'],
  ['investor', 'kamath', ['Nithin Kamath', 'Nikhil Kamath']],
  ['investor', 'wilson', []],
  ['investor', 'buffett', 'Warren Buffett'],
  ['mathematician', 'euler', 'Leonhard Euler'],
  ['economist', 'keynes', 'John Maynard Keynes'],
  ['nobel-econ', 'miller', []],
  ['finance-film', 'wolf of dalal street', 'unknown'],
  ['bank', 'caixa', ['CaixaBank', 'Caixa Econômica Federal', 'Caixa Geral de Depósitos']],
  ['theorem', 'Jordan theorem', 'Jordan curve theorem'],
  ['theorem', "Hoelder's inequality", "Hölder's inequality"],
];

/** Words that testers scored with although they name nothing (r05b-1), and more of their kind. */
const NOTHING = [
  ...'company business firm bank trade market money fund general global national international american state'.split(
    ' ',
  ),
  ...'nepal ghana iraq cyprus malta japan china india canada france mexico qatar bermuda panama jamaica kenyan'.split(
    ' ',
  ),
  ...'members investors power car seven venture partners equity union access child industrial standard value'.split(
    ' ',
  ),
  ...'basis quantitative atlantic useless open revenue earnings news lab the and is it on of'.split(' '),
];

/** Where such a word is what people call a listed answer. */
const SAYS_ENOUGH = new Set([
  'commodity power',
  'economic-indicator earnings',
  'financial-instrument equity',
  'order-type market',
]);

describe('words that name nothing', () => {
  it.each(PROMPT_PLAN.map((p) => p.id))('%s', (id) => {
    const { index } = buildIndex(checkPromptFile(id).prompt!);
    const scored = NOTHING.filter((w) => matchAnswer(index, w, { allowFuzzy: false }).kind === 'exact');
    // The word is the answer itself.
    const names = new Set([...index.answers.values()].map((a) => normalize(a.display)));
    expect(scored.filter((w) => !names.has(normalize(w)) && !SAYS_ENOUGH.has(`${id} ${w}`))).toEqual([]);
  });
});

describe('judging the real prompts', () => {
  const judges = new Map([...new Set(CASES.map(([id]) => id))].map((id) => [id, judge(id)]));
  it.each(CASES)('%s: %s', (id, text, expected) => expect(judges.get(id)!(text)).toEqual(expected));
});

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
  // Round 3
  ['trading-slang', 'otm', 'Out of the money'],
  ['trading-slang', 'out of the money', 'Out of the money'],
  ['trading-slang', 'atm', 'At the money'],
  ['trading-slang', 'at the money', 'At the money'],
  ['trading-slang', 'itm', 'In the money'],
  ['trading-slang', 'strong hands', 'Strong hands'],
  ['trading-slang', 'gap down', 'Gap down'],
  ['trading-slang', 'pain trade', 'Pain trade'],
  ['crash-bubble', 'crash', 'unknown'],
  ['crash-bubble', 'the crash', 'unknown'],
  ['crash-bubble', 'bitcoin', 'unknown'],
  ['crash-bubble', 'crypto', 'unknown'],
  ['crash-bubble', 'ai', 'unknown'],
  ['crash-bubble', 'nft', 'unknown'],
  [
    'crash-bubble',
    'stock market crash',
    ['Wall Street Crash of 1929', 'Black Monday', '2008 financial crisis', 'COVID-19 crash'],
  ],
  [
    'crash-bubble',
    'recession',
    ['Great Recession', 'Early 1980s recession', 'Recession of 1937-38', 'Early 2000s recession'],
  ],
  ['crash-bubble', 'crypto crash', 'Crypto winter'],
  ['tax', 'inflation', 'unknown'],
  ['tax', 'inflation tax', 'Inflation tax'],
  ['tax', 'entry tax', 'Entry tax'],
  ['bond-type', 'agency', 'Agency bond'],
  ['bond-type', 'revenue', 'Revenue bond'],
  ['bond-type', 'social', 'Social bond'],
  ['bond-type', 'blue', 'Blue bond'],
  ['bond-type', 'global', 'Global bond'],
  ['bond-type', 'foreign', 'Foreign bond'],
  ['bond-type', 'secured', 'Secured bond'],
  ['bond-type', 'senior', 'Senior bond'],
  ['bond-type', 'premium', 'Premium bond'],
  ['bond-type', 'climate', 'Climate bond'],
  ['bond-type', 'income', 'Income bond'],
  ['bond-type', 'serial', 'Serial bond'],
  ['bond-type', 'baby', 'Baby bond'],
  ['bond-type', 'death', 'Death bond'],
  ['bond-type', 'registered', 'Registered bond'],
  ['investor', 'tom basso', 'Tom Basso'],
  ['investor', 'tom russo', 'Thomas Russo'],
  ['central-bank', 'national bank', 'unknown'],
  ['central-bank', 'saudi national bank', 'unknown'],
  ['chart-pattern', 'inverse h&s', 'Head and shoulders'],
  ['chart-pattern', 'ihs', 'Head and shoulders'],
  ['chart-pattern', 'reverse h&s', 'Head and shoulders'],
  ['chart-pattern', 'h&s', 'Head and shoulders'],
  ['stock-index', 'spy', 'unknown'],
  ['stock-index', 'qqq', 'unknown'],
  ['stock-index', 'nyse', 'unknown'],
  ['stock-index', 'bombay stock exchange', 'unknown'],
  ['stock-index', 'mothers', 'unknown'],
  ['stock-index', 'nyse index', 'NYSE Composite'],
  ['stock-index', 'asx', 'S&P/ASX 200'],
  ['cryptocurrency', 'binance', 'unknown'],
  ['cryptocurrency', 'ftx', 'unknown'],
  ['cryptocurrency', 'usd', 'unknown'],
  ['cryptocurrency', 'binance coin', 'BNB'],
  ['theorem', 'little theorem', ["Fermat's little theorem", "Little's law", "Wedderburn's little theorem"]],
  ['theorem', 'little fermat', "Fermat's little theorem"],
  ['theorem', 'second welfare theorem', 'Second welfare theorem'],
  ['theorem', "Picard's little theorem", "Picard's little theorem"],
  ['theorem', "Sperner's lemma", "Sperner's lemma"],
  ['theorem', 'sperner', "Sperner's theorem"],
  ['currency', 'cable', 'Pound sterling'],
  ['dow-ever', 'eastman', 'Eastman Kodak'],
  ['dow-ever', 'sherwin', 'Sherwin-Williams'],
  ['broker-platform', 'grow', 'Groww'],
  ['candlestick', 'three inside down', 'Three inside down'],
  ['candlestick', 'gap down', 'Falling window'],
  ['technical-indicator', 'death cross', 'Death cross'],
  ['financial-instrument', 'inverse etf', 'Inverse ETF'],
  ['option-strategy', 'naked option', ['Naked call', 'Naked put']],
  ['finance-book', 'john hull', 'unknown'],
  ['finance-book', 'capital', ['Das Kapital', 'Capital in the Twenty-First Century']],
  ['ml-model', 'clustering', ['K-means', 'Hierarchical clustering', 'DBSCAN', 'Spectral clustering']],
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
  'bond-type global',
  'bond-type revenue',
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

/** Everyday terms of the field that paid Dark Pool. */
describe('basic terms', () => {
  it.each([
    ['trading-slang', ['Flat', 'Fade', 'Done', 'Crowded trade']],
    ['algorithm', ['Memoization']],
  ])('%s: below Dark Pool', (id, names) => {
    const { answers } = checkPromptFile(id).prompt!;
    expect(names.map((n) => answers.find((a) => a.display === n)?.tier)).toEqual(names.map(() => 'edge'));
  });
});

const OPPOSITES = `up down, top bottom, in out, buy sell, strong weak, call put, gain loss, gains loss, rising falling,
  first second, great little, upper lower, uptick downtick, on off, golden death, smooth wrinkle, deficit surplus,
  steepener flattener, import export, long short, bull bear`
  .split(',')
  .map((pair) => pair.trim().split(' '));
/** Prompts whose scope line counts both directions once, and "white swan" and the like, where both name one animal. */
const DIRECTION_FREE = new Set(['chart-pattern', 'option-strategy', 'market-animal']);
/** One saying, and two names that hold both directions. */
const SAME_THING = new Set(['Sell the news < buy the rumor']);

describe('no alias says the opposite of its answer', () => {
  it.each(PROMPT_PLAN.map((p) => p.id).filter((id) => !DIRECTION_FREE.has(id)))('%s', (id) => {
    const words = (text: string) => text.toLowerCase().split(/[^a-z]+/);
    const found = checkPromptFile(id).prompt!.answers.flatMap(({ display, aliases }) =>
      aliases
        .filter((alias) =>
          OPPOSITES.flatMap(([a, b]) => [
            [a!, b!],
            [b!, a!],
          ]).some(([own, other]) => {
            const [d, w] = [words(display), words(alias)];
            return d.includes(own!) && !d.includes(other!) && w.includes(other!) && !w.includes(own!);
          }),
        )
        .map((alias) => `${display} < ${alias}`),
    );
    expect(found.filter((line) => !SAME_THING.has(line))).toEqual([]);
  });
});

/** What the scope line calls optional, and the names that need it all the same: countries, general words, one letter. */
describe('a word that the scope line calls optional', () => {
  it.each([
    ['bond-type', / bond$/i, ['Bank', 'Canada']],
    ['distribution', / distribution$/i, []],
    ['stat-test', / test$/i, []],
    ['theorem', / theorem$/i, ['Japanese']],
    ['quant-model', / model$/i, []],
    ['risk-metric', / ratio$/i, ['d']],
  ])('%s', (id, word, exceptions) => {
    const { index } = buildIndex(checkPromptFile(id).prompt!);
    const refused = [...index.answers.values()]
      .map((a) => a.display)
      .filter((name) => word.test(name))
      .map((name) => name.replace(word, ''))
      .filter((rest) => matchAnswer(index, rest, { allowFuzzy: false }).kind === 'unknown');
    expect(refused).toEqual(exceptions);
  });
});

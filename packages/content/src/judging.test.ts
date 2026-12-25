import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildIndex, matchAnswer, normalize } from '@quantillion/engine';
import { describe, expect, it } from 'vitest';
import { checkPromptFile } from './check';
import { contentRoot } from './load';
import { PROMPT_PLAN } from './plan';

/** Judgements of the real prompts that testers once found wrong. */
function judge(id: string) {
  const { index } = buildIndex(checkPromptFile(id).prompt!);
  return (text: string): string | string[] => {
    const found = matchAnswer(index, text, { allowFuzzy: true });
    const name = (answerId: string) => index.answers.get(answerId)!.display;
    if (found.kind === 'exact') return name(found.answerId);
    if (found.kind === 'suggest') return `? ${name(found.answerId)}`;
    return found.kind === 'ambiguous' ? found.answerIds.map(name) : found.kind;
  };
}

type Case = [prompt: string, text: string, expected: string | string[]];

const CASES: Case[] = [
  ['economic-indicator', 'prices', ['Consumer Price Index', 'Producer Price Index', 'House prices', 'Stock market']],
  ['economic-indicator', 'growth', ['Gross domestic product', 'Population growth', 'Loan growth']],
  ['economic-indicator', 'deficit', ['Federal budget balance', 'Trade balance', 'Current account']],
  ['economic-indicator', 'spending', ['Consumer spending', 'Government spending', 'Construction spending']],
  ['order-type', 'dark pool', 'unknown'],
  ['programming-language', 'LaTeX', 'unknown'],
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
  ['crash-bubble', 'ai', '? AI bubble'],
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
  [
    'finance-book',
    'john hull',
    ['Options, Futures, and Other Derivatives', 'Risk Management and Financial Institutions'],
  ],
  ['finance-book', 'capital', ['Das Kapital', 'Capital in the Twenty-First Century']],
  ['ml-model', 'clustering', ['K-means', 'Hierarchical clustering', 'DBSCAN', 'Spectral clustering']],
  // Round 4. "? X" asks "Did you mean X?". Wool and potatoes have no listed contract any more.
  ['mathematician', 'Carl Gauss', 'Carl Friedrich Gauss'],
  ['mathematician', 'C. F. Gauss', 'Carl Friedrich Gauss'],
  ['mathematician', 'Niels Abel', 'Niels Henrik Abel'],
  ['mathematician', 'Pierre Fermat', 'Pierre de Fermat'],
  ['mathematician', 'Sir Isaac Newton', 'Isaac Newton'],
  ['mathematician', 'Gottfried Leibniz', 'Gottfried Wilhelm Leibniz'],
  ['mathematician', 'John Neumann', 'John von Neumann'],
  ['mathematician', 'W. R. Hamilton', 'William Rowan Hamilton'],
  ['mathematician', 'L. Euler', 'Leonhard Euler'],
  ['economist', 'John Keynes', 'John Maynard Keynes'],
  ['economist', 'John Mill', 'John Stuart Mill'],
  ['economist', 'M. Friedman', 'Milton Friedman'],
  ['economist', 'P. Krugman', 'Paul Krugman'],
  ['economist', 'K. Marx', 'Karl Marx'],
  ['investor', 'W. Buffett', 'Warren Buffett'],
  ['investor', 'B. Graham', 'Benjamin Graham'],
  ['investor', 'G. Soros', 'George Soros'],
  ['investor', 'John Keynes', 'John Maynard Keynes'],
  ['investor', 'Paul Tudor Jones II', 'Paul Tudor Jones'],
  ['nobel-econ', 'M. Friedman', 'Milton Friedman'],
  ['nobel-econ', 'P. Krugman', 'Paul Krugman'],
  ['nobel-econ', 'J. Nash', 'John Nash'],
  ['central-bank', 'Bank England', '? Bank of England'],
  ['risk-metric', 'Value Risk', '? Value at Risk'],
  ['financial-ratio', 'Return equity', '? Return on equity'],
  ['finance-film', 'The Wolf Wall Street', '? The Wolf of Wall Street'],
  ['finance-film', 'pursuit happiness', '? The Pursuit of Happyness'],
  ['finance-book', 'The Wealth Nations', '? The Wealth of Nations'],
  ['finance-book', 'Reminiscences a Stock Operator', '? Reminiscences of a Stock Operator'],
  ['finance-film', 'wolf of wall st', '? The Wolf of Wall Street'],
  ['crash-bubble', 'russian financial crisis', 'Russian financial crisis of 1998'],
  ['crash-bubble', 'financial crisis of 2008', '2008 financial crisis'],
  ['crash-bubble', '2008 global financial crisis', '2008 financial crisis'],
  ['crash-bubble', 'asian financial crisis 1997', 'Asian financial crisis'],
  ['crash-bubble', '1997 asian financial crisis', 'Asian financial crisis'],
  ['crash-bubble', 'south sea bubble of 1720', 'South Sea Bubble'],
  ['crash-bubble', 'tulip mania of 1637', 'Tulip mania'],
  ['crash-bubble', 'covid-19 market crash', 'COVID-19 crash'],
  ['crash-bubble', '.com bubble', 'Dot-com bubble'],
  ['crash-bubble', '87 crash', 'Black Monday'],
  ['currency', 'brazilian reais', 'Brazilian real'],
  ['currency', 'swedish kronor', 'Swedish krona'],
  ['currency', 'icelandic kronur', 'Icelandic króna'],
  ['currency', 'NT dollar', 'New Taiwan dollar'],
  ['currency', 'NT dollars', 'New Taiwan dollar'],
  ['currency', 'NT$', 'New Taiwan dollar'],
  ['economic-indicator', 'non-farms', 'Nonfarm payrolls'],
  ['economic-indicator', 'nonfarms', 'Nonfarm payrolls'],
  ['economic-indicator', 'non farm', 'Nonfarm payrolls'],
  ['central-bank', 'Fed Reserve', '? Federal Reserve'],
  ['central-bank', 'reserve bank of south africa', 'South African Reserve Bank'],
  ['central-bank', 'central bank china', "? People's Bank of China"],
  ['central-bank', 'Royal Bank of Australia', 'unknown'],
  ['quant-model', 'wiener process', 'Geometric Brownian motion'],
  ['quant-model', 'hull and white', '? Hull-White'],
  ['risk-metric', 'basis point value', 'DV01'],
  ['risk-metric', 'value at risk (VaR)', 'Value at Risk'],
  ['risk-metric', 'net stable funding ratio', 'Net stable funding ratio'],
  ['economic-indicator', 'consumer price index (CPI)', 'Consumer Price Index'],
  ['order-type', 'opening auction', 'Auction order'],
  ['order-type', 'closing auction', 'Auction order'],
  ['commodity', 'Brent oil', 'Crude oil'],
  ['commodity', 'arabica coffee', 'Coffee'],
  ['commodity', 'potatoes', 'unknown'],
  ['commodity', 'wool', 'unknown'],
  ['tax', 'tarrif', '? Tariff'],
  ['mathematician', 'Riemman', '? Bernhard Riemann'],
  ['stat-test', 'Studnet t test', '? t-test'],
  ['finance-book', 'hull', ['Options, Futures, and Other Derivatives', 'Risk Management and Financial Institutions']],
  ['bank', 'TD Canada Trust', 'TD Bank'],
  ['bank', 'Bank of America Merrill Lynch', 'Bank of America'],
  ['bank', 'Credit Swiss', 'Credit Suisse'],
  ['economist', 'A. Keynes', 'unknown'],
  ['economist', 'Lord Keynes', 'John Maynard Keynes'],
  ['economist', 'J. Mill', ['John Stuart Mill', 'James Mill']],
  ['economist', 'R. Friedman', 'unknown'],
  ['investor', 'J.P. Morgan Jr', 'unknown'],
  ['investor', 'George Buffett', 'unknown'],
  ['mathematician', 'T. Hales', 'Thomas Hales'],
  ['mathematician', 'J. Bernoulli', ['Jacob Bernoulli', 'Johann Bernoulli']],
  ['mathematician', 'R. Robinson', '? Raphael Robinson'],
  ['currency', 'A$', 'Australian dollar'],
  ['currency', 'NB dollar', 'unknown'],
  ['currency', 'kronor', ['Swedish krona', 'Icelandic króna']],
  ['trading-slang', 'at money', 'unknown'],
  ['trading-slang', 'in at the money', 'unknown'],
  ['trading-slang', 'out money', '? Out of the money'],
  ['risk-metric', 'value at risk (cvar)', 'unknown'],
  ['risk-metric', 'VaR (value at risk)', 'Value at Risk'],
  ['financial-ratio', 'return on equity (ROA)', 'unknown'],
  ['crash-bubble', 'bear market', 'unknown'],
  ['crash-bubble', 'black monday 1929', 'Wall Street Crash of 1929'],
  ['crash-bubble', 'black monday 1930', 'unknown'],
  ['crash-bubble', 'wall street crash of 1987', 'unknown'],
  ['crash-bubble', 'flash crash 2015', 'unknown'],
  ['crash-bubble', 'financial crisis 1997', 'unknown'],
  ['crash-bubble', 'asian financial crisis 1998', '? Asian financial crisis'],
  ['crash-bubble', '1907 panic', 'Panic of 1907'],
  ['crash-bubble', 'taiwan bubble', '? Taiwan bubble of 1990'],
  ['stock-index', 's&p 2010', 'unknown'],
  ['finance-film', 'wall street 2010', 'unknown'],
  ['central-bank', 'royal bank of canada', 'unknown'],
  ['bank', 'royal bank of', 'unknown'],

  // Abbreviations that no list holds are asked, and one that a list holds counts at once.
  ['economist', 'JMK', '? John Maynard Keynes'],
  ['finance-film', 'TBS', '? The Big Short'],
  ['finance-book', 'WOWS', '? The Wolf of Wall Street'],
  ['quant-model', 'Geo Brownian Motion', '? Geometric Brownian motion'],
  ['quant-model', 'GBM', 'Geometric Brownian motion'],
  ['option-strategy', 'BCS', ['Bull call spread', 'Bear call spread']],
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
  'business-school union',
  'chip-company on',
  'economic-school american',
  'bond-type revenue',
  'commodity power',
  'economic-indicator earnings',
  'financial-instrument equity',
  'money-song money',
  'order-type market',
]);

describe('words that name nothing', () => {
  // In the second batch only firms and people: elsewhere such a word is often the thing itself ("power" is a function).
  const checked = PROMPT_PLAN.filter((p, i) => i < 42 || p.slot === 2 || p.slot === 5).map((p) => p.id);
  it.each(checked)('%s', (id) => {
    const { index } = buildIndex(checkPromptFile(id).prompt!);
    const scored = NOTHING.filter((w) => matchAnswer(index, w, { allowFuzzy: false }).kind === 'exact');
    // The word is the answer itself.
    const names = new Set([...index.answers.values()].map((a) => normalize(a.display)));
    expect(scored.filter((w) => !names.has(normalize(w)) && !SAYS_ENOUGH.has(`${id} ${w}`))).toEqual([]);
  });
});

/** Three for each prompt of the second batch: [prompt, text, display name or "unknown"]. */
const MORE_CASES = JSON.parse(readFileSync(join(contentRoot(), 'src/judging-cases.json'), 'utf8')) as Case[];

describe('judging the real prompts', () => {
  const judges = new Map(PROMPT_PLAN.map(({ id }) => [id, judge(id)]));
  it.each([...CASES, ...MORE_CASES])('%s: %s', (id, text, expected) => expect(judges.get(id)!(text)).toEqual(expected));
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

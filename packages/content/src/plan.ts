/** The 42 prompts of the content plan (PLAN-content.md section 1). Ids and slots never change after the first release. */
export interface PlannedPrompt {
  id: string;
  slot: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  text: string;
  /** Number of answers the plan asks for. */
  target: number;
  difficulty: 1 | 2 | 3;
}

export const PROMPT_PLAN: readonly PlannedPrompt[] = [
  { id: 'market-animal', slot: 1, text: 'Name an animal used in market or finance slang.', target: 45, difficulty: 1 },
  { id: 'currency', slot: 1, text: 'Name a currency in circulation.', target: 150, difficulty: 1 },
  {
    id: 'finance-film',
    slot: 1,
    text: 'Name a film or TV series about money, markets or business.',
    target: 110,
    difficulty: 1,
  },
  { id: 'country-exchange', slot: 1, text: 'Name a country that has a stock exchange.', target: 125, difficulty: 1 },
  { id: 'commodity', slot: 1, text: 'Name a commodity traded on a futures exchange.', target: 85, difficulty: 1 },
  { id: 'cryptocurrency', slot: 1, text: 'Name a cryptocurrency or token.', target: 200, difficulty: 1 },
  { id: 'sp500', slot: 2, text: 'Name a company in the S&P 500.', target: 500, difficulty: 1 },
  {
    id: 'global-company',
    slot: 2,
    text: 'Name a listed company based outside the United States.',
    target: 350,
    difficulty: 1,
  },
  {
    id: 'dow-ever',
    slot: 2,
    text: 'Name a company that has been in the Dow Jones Industrial Average.',
    target: 120,
    difficulty: 2,
  },
  { id: 'hedge-fund', slot: 2, text: 'Name a hedge fund firm.', target: 150, difficulty: 2 },
  { id: 'broker-platform', slot: 2, text: 'Name a broker or trading platform.', target: 100, difficulty: 1 },
  { id: 'bank', slot: 2, text: 'Name a bank, living or dead.', target: 200, difficulty: 1 },
  { id: 'stock-index', slot: 3, text: 'Name a stock market index.', target: 150, difficulty: 1 },
  { id: 'central-bank', slot: 3, text: 'Name a central bank.', target: 170, difficulty: 2 },
  { id: 'exchange', slot: 3, text: 'Name a stock or derivatives exchange.', target: 150, difficulty: 2 },
  {
    id: 'economic-indicator',
    slot: 3,
    text: 'Name an economic indicator or data release.',
    target: 130,
    difficulty: 2,
  },
  { id: 'bond-type', slot: 3, text: 'Name a type of bond.', target: 60, difficulty: 2 },
  {
    id: 'financial-instrument',
    slot: 3,
    text: 'Name a financial instrument or type of security.',
    target: 110,
    difficulty: 1,
  },
  { id: 'chart-pattern', slot: 4, text: 'Name a chart pattern.', target: 60, difficulty: 2 },
  { id: 'candlestick', slot: 4, text: 'Name a candlestick pattern.', target: 95, difficulty: 2 },
  { id: 'technical-indicator', slot: 4, text: 'Name a technical indicator.', target: 150, difficulty: 2 },
  { id: 'option-strategy', slot: 4, text: 'Name an options strategy.', target: 55, difficulty: 2 },
  { id: 'order-type', slot: 4, text: 'Name an order type or order instruction.', target: 60, difficulty: 2 },
  { id: 'trading-slang', slot: 4, text: 'Name a piece of trading slang.', target: 150, difficulty: 1 },
  { id: 'investor', slot: 5, text: 'Name a famous investor or trader.', target: 250, difficulty: 1 },
  { id: 'crash-bubble', slot: 5, text: 'Name a market crash, panic or bubble.', target: 75, difficulty: 2 },
  { id: 'finance-book', slot: 5, text: 'Name a book about markets, money or investing.', target: 180, difficulty: 2 },
  { id: 'nobel-econ', slot: 5, text: 'Name a winner of the Nobel prize in economics.', target: 100, difficulty: 2 },
  { id: 'economist', slot: 5, text: 'Name an economist.', target: 300, difficulty: 1 },
  { id: 'tax', slot: 5, text: 'Name a kind of tax.', target: 100, difficulty: 1 },
  { id: 'programming-language', slot: 6, text: 'Name a programming language.', target: 230, difficulty: 1 },
  { id: 'python-package', slot: 6, text: 'Name a Python package.', target: 300, difficulty: 2 },
  { id: 'excel-function', slot: 6, text: 'Name an Excel function.', target: 450, difficulty: 1 },
  { id: 'financial-ratio', slot: 6, text: 'Name a financial ratio or valuation multiple.', target: 80, difficulty: 2 },
  { id: 'ml-model', slot: 6, text: 'Name a machine learning model or algorithm.', target: 120, difficulty: 2 },
  { id: 'algorithm', slot: 6, text: 'Name an algorithm or data structure.', target: 200, difficulty: 2 },
  { id: 'distribution', slot: 7, text: 'Name a probability distribution.', target: 110, difficulty: 3 },
  { id: 'theorem', slot: 7, text: 'Name a theorem, lemma or inequality.', target: 300, difficulty: 3 },
  { id: 'quant-model', slot: 7, text: 'Name a model from quantitative finance.', target: 70, difficulty: 3 },
  { id: 'risk-metric', slot: 7, text: 'Name a risk or performance measure.', target: 55, difficulty: 3 },
  { id: 'mathematician', slot: 7, text: 'Name a mathematician.', target: 350, difficulty: 2 },
  { id: 'stat-test', slot: 7, text: 'Name a statistical test.', target: 100, difficulty: 3 },
];

/** Prompts whose answers are people, who can be named by surname. */
export const PEOPLE_PROMPTS: ReadonlySet<string> = new Set(['investor', 'economist', 'nobel-econ', 'mathematician']);

const byId = new Map(PROMPT_PLAN.map((p) => [p.id, p]));

export function plannedPrompt(id: string): PlannedPrompt | undefined {
  return byId.get(id);
}

/** Planned prompt ids per slot (index 0 = slot 1), sorted by id so that generated schedules are reproducible. */
export function plannedSlots(): string[][] {
  return [1, 2, 3, 4, 5, 6, 7].map((slot) =>
    PROMPT_PLAN.filter((p) => p.slot === slot)
      .map((p) => p.id)
      .sort(),
  );
}

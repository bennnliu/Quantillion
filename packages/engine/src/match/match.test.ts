import { type AnswerData, type PromptData, PromptFileSchema, slugify } from '@quantillion/shared';
import { describe, expect, it, test } from 'vitest';
import bankFile from '../../../content/fixtures/fx-bank.json';
import colourFile from '../../../content/fixtures/fx-colour.json';
import elementFile from '../../../content/fixtures/fx-element.json';
import fruitFile from '../../../content/fixtures/fx-fruit.json';
import greekFile from '../../../content/fixtures/fx-greek.json';
import languageFile from '../../../content/fixtures/fx-language.json';
import riverFile from '../../../content/fixtures/fx-river.json';
import { buildIndex, candidateKeys, editDistance, isBlank, matchAnswer, normalize, stem, tokenize } from './index';

/** Same expansion as PLAN-content.md §3 (the content package depends on this one, so it cannot be imported here). */
function expand(json: unknown): PromptData {
  const file = PromptFileSchema.parse(json);
  const tail = file.tail.map((line) => {
    const [display = '', ...aliases] = line.split('|');
    return { display, aliases };
  });
  const answers = [...file.answers, ...tail].map((a) => ({
    id: slugify(a.display),
    tier: 'darkpool',
    ...a,
    aliases: a.aliases ?? [],
  })) as AnswerData[];
  return { ...file, answers } as PromptData;
}

const prompts = {
  bank: expand(bankFile),
  colour: expand(colourFile),
  element: expand(elementFile),
  fruit: expand(fruitFile),
  greek: expand(greekFile),
  language: expand(languageFile),
  river: expand(riverFile),
};
type Fixture = keyof typeof prompts;
const fixtures = Object.keys(prompts) as Fixture[];
const indexes = Object.fromEntries(fixtures.map((f) => [f, buildIndex(prompts[f]).index])) as Record<
  Fixture,
  ReturnType<typeof buildIndex>['index']
>;

const judge = (data: PromptData) => {
  const { index } = buildIndex(data);
  return (text: string, allowFuzzy = true): string => {
    const out = matchAnswer(index, text, { allowFuzzy });
    if (out.kind === 'ambiguous') return `ask:${out.answerIds.join(',')}`;
    return 'answerId' in out ? `${out.kind}:${out.answerId}` : out.kind;
  };
};

/** "exact:nile", "ambiguous:a,b", "suggest:x", "close" or "unknown". */
function run(fixture: Fixture, text: string, allowFuzzy = true): string {
  const out = matchAnswer(indexes[fixture], text, { allowFuzzy });
  if (out.kind === 'ambiguous') return `ambiguous:${out.answerIds.join(',')}`;
  return 'answerId' in out ? `${out.kind}:${out.answerId}` : out.kind;
}

function answer(display: string, extra: Partial<AnswerData> = {}): AnswerData {
  return { id: slugify(display) || 'x', display, aliases: [], tier: 'darkpool', ...extra };
}

function prompt(answers: AnswerData[], extra: Partial<PromptData> = {}): PromptData {
  return { ...prompts.greek, id: 'test', strip: { prefix: [], suffix: [] }, ambiguous: [], answers, ...extra };
}

describe('tokenize', () => {
  test.each<[string, string[]]>([
    ['', []],
    ['  ?! ', []],
    ['股票', []],
    ["Liar's Poker", ['liars', 'poker']],
    ['Liar’s “Poker”', ['liars', 'poker']],
    ['S&P 500', ['s', 'and', 'p', '500']],
    ['P/E', ['pe']],
    ['A.I.G.', ['aig']],
    ['Nestlé S.A.', ['nestle', 'sa']],
    ['A. G. Edwards', ['ag', 'edwards']],
    ['BRK.B', ['brk', 'b']],
    ['A.NET', ['anet']],
    ['A* search', ['a*', 'search']],
    ['E*TRADE', ['e', 'trade']],
    ["Gauss's lemma", ['gausss', 'lemma']],
    ['Black–Scholes', ['black', 'scholes']],
    ['C++', ['c++']],
    ['F#, C#', ['f#', 'c#']],
    ['# 1 + 2', ['1', '2']],
    ['ŁØSSÆĐ ẞ ı', ['lossaed', 'ss', 'i']],
    ['São Francisco', ['sao', 'francisco']],
    ['The Big Short', ['big', 'short']],
    ['An apple', ['an', 'apple']],
    ['the the', ['the']],
    ['the', ['the']],
    ['A', ['a']],
    ['Ｃｏｂｏｌ\t\u00a0x', ['cobol', 'x']],
  ])('%j', (text, tokens) => expect(tokenize(text)).toEqual(tokens));
});

describe('normalize', () => {
  test.each([
    ['P/E', 'pe'],
    ['S&P 500', 'sandp500'],
    ['AT&T', 'atandt'],
    ['Black–Scholes', 'blackscholes'],
    ['The Big Short', 'bigshort'],
    ['C++', 'c++'],
    ['BRK.B', 'brkb'],
    ['Złoty', 'zloty'],
    ['A', 'a'],
  ])('%s -> %s', (text, key) => expect(normalize(text)).toBe(key));
});

describe('stem', () => {
  test.each([
    ['bonds', 'bond'],
    ['taxes', 'tax'],
    ['futures', 'future'],
    ['currencies', 'currency'],
    ['churches', 'church'],
    ['crashes', 'crash'],
    ['losses', 'loss'],
    ['gauss', 'gauss'],
    ['basis', 'basis'],
    ['status', 'status'],
    ['gas', 'gas'],
    ['c++', 'c++'],
  ])('%s -> %s', (word, stemmed) => expect(stem([word])).toEqual([stemmed]));
  it('touches only the last token', () => expect(stem(['futures', 'options'])).toEqual(['futures', 'option']));
  it('accepts no tokens', () => expect(stem([])).toEqual([]));
});

describe('rulings', () => {
  it.each([
    ['C #', 'c#'],
    ['c  ++', 'c++'],
    ['F #', 'f#'],
  ])('%j is typed as %s', (typed, key) => expect(normalize(typed)).toBe(key));

  it('leaves other spaced signs alone', () => {
    expect(tokenize('abc #')).toEqual(['abc']);
    expect(tokenize('C #1')).toEqual(['c', '1']);
    expect(tokenize('S&P')).toEqual(['s', 'and', 'p']);
  });

  it('reaches the language with a space before the signs', () => {
    expect(['C #', 'C ++', 'F #'].map((t) => run('language', t))).toEqual([
      'exact:c-sharp',
      'exact:c-plus-plus',
      'exact:f-sharp',
    ]);
  });

  it.each([
    ['House', 'houses'],
    ['Purchase', 'purchases'],
    ['Case', 'cases'],
    ['Base', 'bases'],
    ['Size', 'sizes'],
    ['Gas', 'gases'],
    ['Lens', 'lenses'],
    ['Loss', 'losses'],
    ['Moses', 'moses'],
    ['Yes', 'yes'],
  ])('%s is matched exactly by "%s"', (display, typed) => {
    const { index } = buildIndex(prompt([answer(display)]));
    expect(matchAnswer(index, typed, { allowFuzzy: false })).toEqual({ kind: 'exact', answerId: slugify(display) });
  });

  it('prefers the longer singular and keeps "bases" away from "basis"', () => {
    const { index } = buildIndex(prompt([answer('Cas'), answer('Case'), answer('Basis')]));
    expect(matchAnswer(index, 'cases', { allowFuzzy: false })).toEqual({ kind: 'exact', answerId: 'case' });
    expect(matchAnswer(index, 'bases', { allowFuzzy: false })).toEqual({ kind: 'unknown' });
  });
});

describe('candidateKeys', () => {
  const strip = { prefix: [['bank'], ['bank', 'of']], suffix: [['bank'], ['management'], ['capital', 'management']] };
  test.each<[string, string[]]>([
    ['', []],
    ['Nomura', ['nomura']],
    ['Bonds', ['bonds', 'bond']],
    ['Bank of Americas', ['bankofamericas', 'bankofamerica', 'ofamericas', 'ofamerica', 'americas', 'america']],
    ['Apollo Capital Management', ['apollocapitalmanagement', 'apollocapital', 'apollo']],
    ['Bank of Tokyo Bank', ['bankoftokyobank', 'bankoftokyo', 'oftokyobank', 'oftokyo', 'tokyobank', 'tokyo']],
    ['Bank', ['bank']],
    ['a bond', ['bond', 'abond']],
    ['A G Bond', ['agbond', 'gbond']],
    ["Euler's Bank", ['eulersbank', 'eulerbank', 'eulers', 'euler']],
  ])('%j', (text, keys) => expect(candidateKeys(text, strip)).toEqual(keys));
});

function plainDistance(a: string, b: string): number {
  const at = (i: number, j: number): number => {
    if (i === 0 || j === 0) return i + j;
    const known = memo.get(i * 100 + j);
    if (known !== undefined) return known;
    let d = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, at(i - 2, j - 2) + 1);
    memo.set(i * 100 + j, d);
    return d;
  };
  const memo = new Map<number, number>();
  return at(a.length, b.length);
}

describe('editDistance', () => {
  test.each([
    ['', '', 2, 0],
    ['python', 'python', 2, 0],
    ['python', 'pyton', 2, 1],
    ['python', 'pythonn', 2, 1],
    ['python', 'pithon', 2, 1],
    ['python', 'pyhton', 2, 1],
    ['ab', 'ba', 1, 1],
    ['abcd', 'badc', 2, 2],
    ['ca', 'abc', 5, 3],
    ['kitten', 'sitting', 5, 3],
    ['', 'abc', 5, 3],
    ['kitten', 'sitting', 2, 3],
    ['kitten', 'sitting', 1, 2],
    ['short', 'muchlonger', 2, 3],
    ['abc', 'abd', 0, 1],
  ])('%j / %j, max %i -> %i', (a, b, max, d) => {
    expect(editDistance(a, b, max)).toBe(d);
    expect(editDistance(b, a, max)).toBe(d);
  });

  it('agrees with a plain full-matrix version at every cut-off', () => {
    let seed = 7;
    const next = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 16) % n;
    };
    const word = () => Array.from({ length: next(8) }, () => 'abc'[next(3)]).join('');
    for (let i = 0; i < 5000; i++) {
      const [a, b] = [word(), word()];
      const full = plainDistance(a, b);
      for (const max of [0, 1, 2, 3, 9])
        expect(editDistance(a, b, max), `${a}/${b}/${max}`).toBe(Math.min(full, max + 1));
    }
  });
});

/** Index of the given names, each "Display|alias|…", and what a typed text gives: the display, or the kind. */
function game(names: string[], strip: Partial<PromptData['strip']> = {}, extra: Partial<PromptData> = {}) {
  const answers = names.map((line) => {
    const [display = '', ...aliases] = line.split('|');
    return answer(display, { id: display, aliases });
  });
  const { index, issues } = buildIndex(prompt(answers, { strip: { prefix: [], suffix: [], ...strip }, ...extra }));
  expect(issues.filter((i) => i.level === 'error')).toEqual([]);
  return (text: string, allowFuzzy = true) => {
    const out = matchAnswer(index, text, { allowFuzzy });
    if (out.kind === 'exact') return out.answerId;
    return out.kind === 'suggest' ? `? ${out.answerId}` : out.kind;
  };
}

describe('the most literal reading wins', () => {
  it('removes the fewest optional words', () => {
    const say = game(['FTSE 100|ftse', 'FTSE All-Share', 'Hang Seng', 'Hang Seng Composite'], {
      suffix: ['index', 'all share index', 'composite index'],
    });
    expect(say('FTSE All-Share Index')).toBe('FTSE All-Share');
    expect(say('Hang Seng Composite Index')).toBe('Hang Seng Composite');
    expect(say('Hang Seng Index')).toBe('Hang Seng');
  });

  it('folds a plural before it removes a word', () => {
    const say = game(['Treasury bond|treasury', 'Treasury note', 'Discount note', 'Zero-coupon bond|discount'], {
      suffix: ['bond', 'note', 'notes'],
    });
    expect(say('Treasury notes')).toBe('Treasury note');
    expect(say('Discount notes')).toBe('Discount note');
    expect(say('treasuries')).toBe('Treasury bond');
  });

  it('does not remove an ending when removing a prefix is enough', () => {
    const say = game(['Loan growth|bank lending', 'Bank lending survey'], { prefix: ['us'], suffix: ['survey'] });
    expect(say('US Bank lending survey')).toBe('Bank lending survey');
    expect(say('US bank lending')).toBe('Loan growth');
  });

  it('removes the ending first when one word can go from either side', () => {
    const say = game(['Long put|put option', 'Naked put|short put'], { prefix: ['short'], suffix: ['option'] });
    expect(say('short put option')).toBe('Naked put');
  });

  it('stops at a key that two answers share instead of trying a looser one', () => {
    const say = game(['Alta', 'Alta East Bank', 'Alta East Group'], { suffix: ['bank', 'group', 'east', 'inc'] });
    expect(say('Alta East Inc', false)).toBe('unknown');
    expect(say('Alta East Bank')).toBe('Alta East Bank');
  });
});

describe('possessives', () => {
  const say = game(
    ["Gauss's lemma", 'Divergence theorem|gauss', "Heap's algorithm", 'Heap', "Fermat's Last Theorem", 'Nemenyi test'],
    { suffix: ['lemma', 'theorem', 'algorithm'] },
  );
  it.each([
    ['Gauss lemma', "Gauss's lemma"],
    ['Gausss lemma', "Gauss's lemma"],
    ['Gauss’s lemma', "Gauss's lemma"],
    ['Heap algorithm', "Heap's algorithm"],
    ['Fermat Last Theorem', "Fermat's Last Theorem"],
    ["Nemenyi's test", 'Nemenyi test'],
    ['gauss', 'Divergence theorem'],
  ])('%s is %s', (typed, display) => expect(say(typed, false)).toBe(display));
});

describe('initials and articles', () => {
  const company = game(
    [
      'AES Corporation|aes',
      'Eversource Energy|es',
      'American International Group|aig',
      'ASML',
      'Toyota',
      'Citigroup|c',
    ],
    { suffix: ['nv', 'sa', 'co', 'ltd', 'inc'] },
  );
  it.each([
    ['A.E.S.', 'AES Corporation'],
    ['A E S', 'AES Corporation'],
    ['A.I.G.', 'American International Group'],
    ['ASML N.V.', 'ASML'],
    ['ASML S.A.', 'ASML'],
    ['Toyota Co., Ltd.', 'Toyota'],
    ['a Toyota', 'Toyota'],
  ])('%s is %s', (typed, display) => expect(company(typed, false)).toBe(display));

  it('never drops an initial from a name that is not listed', () => {
    expect(game(['Parker Hannifin|ph'])('A.P.H.')).toBe('unknown');
    expect(game(['Parker Hannifin|ph'])('A P H')).toBe('unknown');
  });

  it('reads "a" before a word as an article first', () => {
    const say = game(['SIN', 'ASIN', 'A-Mark']);
    expect(['a sin', 'asin', 'A Mark'].map((t) => say(t))).toEqual(['SIN', 'ASIN', 'A-Mark']);
  });

  it('keeps A* and A.NET whole', () => {
    const say = game(['A*|a star', 'A.NET', 'A-0 System'], { suffix: ['algorithm', 'search'] });
    for (const t of ['A*', 'a star', 'a-star', 'A* algorithm', 'A* search algorithm']) expect(say(t), t).toBe('A*');
    for (const t of ['a', 'star', '.NET', 'net']) expect(say(t), t).toBe('unknown');
    expect(say('ANET')).toBe('A.NET');
    expect(say('A0 System')).toBe('A-0 System');
  });
});

describe('what is left must name something', () => {
  it('does not shorten a name to a common word', () => {
    const say = game(['Corporation tax|company tax', 'Trade tax', 'Property tax|rates', 'Income tax'], {
      suffix: ['tax', 'duty'],
    });
    for (const t of ['company', 'trade', 'rate', 'income', 'a trade', 'incomes']) expect(say(t), t).toBe('unknown');
    expect(say('company taxes')).toBe('Corporation tax');
    expect(say('income tax duty')).toBe('Income tax');
  });

  it('does not shorten any name to a country', () => {
    const say = game(
      ['Shanghai Stock Exchange|china stock exchange|shanghai', 'American Stock Exchange', 'Jamaica Stock Exchange'],
      { suffix: ['stock exchange', 'exchange', 'bourse', 'group', '{legal}'] },
    );
    for (const t of ['china', 'american', 'jamaica', 'China Group', 'Jamaica Inc']) expect(say(t), t).toBe('unknown');
    expect(say('shanghai')).toBe('Shanghai Stock Exchange');
    expect(say('China exchange')).toBe('Shanghai Stock Exchange');
    expect(say('Jamaican bourse')).toBe('unknown');
    expect(say('Jamaica bourse')).toBe('Jamaica Stock Exchange');
  });

  it('scores no single word that is not written, whatever the word', () => {
    const say = game(
      ['Useless Coin', 'Child & Co|child and co', 'Power Corporation', 'Element Capital', 'Silicon Valley Bank'],
      {
        suffix: ['coin', 'capital', 'bank', 'and co', '{legal}'],
      },
    );
    for (const t of ['useless', 'child', 'power', 'the power', 'element', 'elements'])
      expect(say(t), t).toBe('unknown');
    expect(say('Power Corp')).toBe('Power Corporation');
    expect(say('silicon valley')).toBe('Silicon Valley Bank');
  });

  it('counts a rest only with an optional word that the listed name had', () => {
    const say = game(['Useless Coin'], { suffix: ['coin', 'token', 'coins'] });
    expect([say('useless coins'), say('useless token')]).toEqual(['Useless Coin', 'unknown']);
  });

  it('does not take the singular of a listed word for the name', () => {
    const say = game(['Citizens', 'Jobs|payrolls', 'Trie|tries']);
    // At most a question ("Did you mean Citizens?"), never a score.
    for (const t of ['citizen', 'job', 'payroll', 'try']) expect(['Citizens', 'Jobs', 'Trie'], t).not.toContain(say(t));
    expect(['Citizens', 'jobs', 'tries'].map((t) => say(t))).toEqual(['Citizens', 'Jobs', 'Trie']);
  });

  it('does not shorten a name to an optional word', () => {
    const say = game(['Capital Fund Management'], { suffix: ['capital', 'fund', 'management', 'llc'] });
    expect(say('capital')).toBe('unknown');
    expect(say('Capital Fund Management LLC')).toBe('Capital Fund Management');
  });

  it('always accepts a common word that the author listed', () => {
    expect(game(['Trade balance|trade'])('trade')).toBe('Trade balance');
  });
});

describe('plurals in -is and -us', () => {
  const say = game(['CPI', 'Kiwi', 'Romanian leu|leu', 'M2', 'Basis', 'BI', 'Axi', 'Pari', 'Malawi']);
  it.each([
    ['CPIs', 'CPI'],
    ['kiwis', 'Kiwi'],
    ['leus', 'Romanian leu'],
    ['M2s', 'M2'],
    ['basis', 'Basis'],
    ['basi', 'unknown'],
    ['BIS', 'unknown'],
    ['axis', 'unknown'],
    ['Paris', 'unknown'],
    ['Malawis', 'Malawi'],
  ])('%s -> %s', (typed, expected) => expect(say(typed, false)).toBe(expected));
});

describe('country prefixes', () => {
  const say = game(['CPI|consumer price index', 'GDP', 'Unemployment rate'], { prefix: ['{country}', 'monthly'] });
  it.each(['French CPI', 'U.S. CPI', 'United States CPI', "Japan's CPI", 'NZ CPI', 'Euro zone CPI', 'US monthly CPI'])(
    '%s',
    (typed) => expect(say(typed, false)).toBe('CPI'),
  );
  it('leaves other words in place', () => {
    expect(say('Martian CPI', false)).toBe('unknown');
    expect(say('South Korean unemployment rate', false)).toBe('Unemployment rate');
  });
});

describe('suggestions', () => {
  it('never reads an everyday word or a place as a typo', () => {
    const say = game(['Monkey', 'Horse', 'Indra', 'Tokyu', 'Las Vegas Sands|sands', 'Greed'], { suffix: ['market'] });
    for (const t of ['money', 'house', 'india', 'Tokyo', 's&j', 'green', 'money market'])
      expect(say(t), t).toBe('unknown');
    expect(say('monky')).toBe('? Monkey');
  });

  it('asks to check the spelling of a text that would be ambiguous', () => {
    const ambiguous = [{ text: 'dollar', answers: ['US dollar', 'Fiji dollar'] }];
    const say = game(['US dollar', 'Fiji dollar', 'Dolart'], {}, { ambiguous });
    expect(say('dollar')).toBe('ambiguous');
    expect(say('dolar')).toBe('close');
  });

  it('takes a place in a longer text as spelled on purpose', () => {
    const say = game(['Bank of Canada|central bank of canada']);
    expect(say('Central bank of Panama')).toBe('unknown');
    expect(say('Centrel bank of Canada')).toBe('? Bank of Canada');
  });

  it('allows two edits from eight letters when one answer shares the first two', () => {
    expect(game(['Ichimoku'])('Ichimuko')).toBe('? Ichimoku');
    expect(game(['Ichimoku'])('Ochimuko')).toBe('unknown');
    expect(game(['Ichimoku'])('Itchimuko')).toBe('unknown');
    expect(game(['Marlinas', 'Marlings'])('Marlonxs')).toBe('unknown');
    expect(game(['Bananas'])('Bonanes')).toBe('unknown');
  });
});

test.each([
  ['', true],
  [' \t\u00a0', true],
  ['\u200b\u200b', true],
  ['\u2060\ufeff\u00ad', true],
  ['\u200ba', false],
  ['?', false],
  ['円', false],
])('isBlank(%j) is %s', (text, blank) => expect(isBlank(text)).toBe(blank));

describe('a suggestion never swaps one word for another', () => {
  const { index } = buildIndex(
    prompt([
      answer('Thomas Russo', { aliases: ['tom russo'] }),
      answer('Pairs trade'),
      answer('Danmarks Nationalbank', { aliases: ['nationalbanken'] }),
      answer('Energy tax'),
      answer('Fibonacci retracement'),
      answer('Stanley Druckenmiller'),
    ]),
  );
  test.each([
    // Two edits in one short word make another word.
    ['tom basso', 'unknown'],
    ['pain trade', 'unknown'],
    ['entry tax', 'unknown'],
    // Every word is spelled right.
    ['national bank', 'unknown'],
    // Slips spread over the words, or inside a long one.
    ['tom ruso', 'thomas-russo'],
    ['stanley ruckenmiller', 'stanley-druckenmiller'],
    ['pares trade', 'unknown'],
    ['pairs trad', 'pairs-trade'],
    ['fibonaci retracment', 'fibonacci-retracement'],
    ['stanley drukenmiler', 'stanley-druckenmiller'],
    ['fibonaciretracment', 'fibonacci-retracement'],
  ])('%s: %s', (text, expected) => {
    const out = matchAnswer(index, text, { allowFuzzy: true });
    expect(out.kind === 'suggest' ? out.answerId : out.kind).toBe(expected);
  });
});

describe('buildIndex', () => {
  test.each(fixtures)('%s has no errors', (f) => {
    expect(buildIndex(prompts[f]).issues.filter((i) => i.level === 'error')).toEqual([]);
  });

  it('reports a collision once and keeps the first answer', () => {
    const { index, issues } = buildIndex(
      prompt([answer('Citadel', { aliases: ['CITADEL!'] }), answer('Fort', { aliases: ['citadel'] })]),
    );
    expect(issues).toEqual([{ level: 'error', code: 'ALIAS_COLLISION', key: 'citadel', answers: ['citadel', 'fort'] }]);
    expect(index.exact.get('citadel')).toBe('citadel');
  });

  it('reports empty keys', () => {
    const { issues } = buildIndex(prompt([answer('Yen', { aliases: ['円', ''] })]));
    expect(issues).toEqual([
      { level: 'error', code: 'EMPTY_KEY', answer: 'yen', alias: '円' },
      { level: 'error', code: 'EMPTY_KEY', answer: 'yen', alias: '' },
    ]);
  });

  it('reports ambiguous entries that shadow an answer, name an unknown one or are empty', () => {
    const { index, issues } = buildIndex(
      prompt([answer('Alpha'), answer('Beta')], {
        ambiguous: [
          { text: 'ALPHA', answers: ['alpha', 'beta'] },
          { text: 'letter', answers: ['alpha', 'nope'] },
          { text: '?', answers: ['alpha', 'beta'] },
        ],
      }),
    );
    expect(issues).toEqual([
      { level: 'error', code: 'AMBIGUOUS_SHADOWS_EXACT', key: 'alpha' },
      { level: 'error', code: 'AMBIGUOUS_UNKNOWN_ANSWER', text: 'letter', answer: 'nope' },
      { level: 'error', code: 'EMPTY_KEY', answer: 'alpha', alias: '?' },
    ]);
    expect(index.ambiguous.size).toBe(0);
  });

  it('drops a derived key shared by two answers, for both', () => {
    const { index, issues } = buildIndex(
      prompt([answer('Alta Bank'), answer('Alta Group')], { strip: { prefix: [], suffix: ['bank', 'group'] } }),
    );
    expect(issues).toEqual([
      { level: 'warn', code: 'DERIVED_KEY_DROPPED', key: 'alta', answers: ['alta-bank', 'alta-group'] },
    ]);
    expect(matchAnswer(index, 'alta', { allowFuzzy: true })).toEqual({ kind: 'unknown' });
  });

  it('lets a primary key or a declared ambiguity win over a derived key', () => {
    const strip = { prefix: [], suffix: ['bank', 'group'] };
    const primary = buildIndex(prompt([answer('Alta Bank'), answer('Alta')], { strip }));
    expect(primary.issues).toEqual([]);
    expect(primary.index.exact.get('alta')).toBe('alta');

    const answers = ['alta-bank', 'alta-group'];
    const declared = buildIndex(
      prompt([answer('Alta Bank'), answer('Alta Group')], { strip, ambiguous: [{ text: 'Alta', answers }] }),
    );
    expect(declared.issues).toEqual([]);
    expect(matchAnswer(declared.index, 'alta', { allowFuzzy: false })).toEqual({
      kind: 'ambiguous',
      answerIds: answers,
    });
  });

  it('warns once per pair of near neighbours', () => {
    const { issues } = buildIndex(
      prompt([answer('Austria', { aliases: ['austrian'] }), answer('Austrias x', { aliases: ['austriam'] })]),
    );
    expect(issues).toEqual([
      { level: 'warn', code: 'NEAR_NEIGHBOURS', a: 'austria', b: 'austrias-x', keyA: 'austria', keyB: 'austriam' },
    ]);
  });

  it('keeps short keys, digits and noFuzzy answers out of the fuzzy list', () => {
    const { index } = buildIndex(
      prompt([answer('Gold'), answer('Nikkei 225', { aliases: ['nikkei'] }), answer('Ether', { noFuzzy: true })]),
    );
    expect(index.fuzzy).toEqual([{ key: 'nikkei', words: ['nikkei'], answerId: 'nikkei-225' }]);
  });
});

describe('matchAnswer on the fixtures', () => {
  test.each<[string, Fixture, string, string]>([
    ['exact', 'fruit', 'banana', 'exact:banana'],
    ['case and spacing', 'fruit', '  DRAGON-fruit ', 'exact:dragon-fruit'],
    ['alias', 'river', 'Donau', 'exact:danube'],
    ['accent typed', 'river', 'Paraná', 'exact:parana'],
    ['accent left out', 'river', 'sao francisco', 'exact:sao-francisco'],
    ['article', 'river', 'the Nile', 'exact:nile'],
    ['plural', 'fruit', 'cherries', 'exact:cherry'],
    ['plural in -es', 'fruit', 'peaches', 'exact:peach'],
    ['strip prefix', 'river', 'River Thames', 'exact:thames'],
    ['strip suffix', 'river', 'the Mekong River', 'exact:mekong'],
    ['strip both', 'river', 'rio amazon river', 'exact:amazon'],
    ['strip multi-token suffix', 'bank', 'Goldman Sachs & Co.', 'exact:goldman-sachs'],
    ['ambiguous', 'bank', 'Morgan', 'ambiguous:jpmorgan-chase,morgan-stanley'],
    ['ambiguous after strip', 'bank', 'morgan bank', 'ambiguous:jpmorgan-chase,morgan-stanley'],
    ['suggest', 'fruit', 'bannana', 'suggest:banana'],
    ['suggest on a swap', 'language', 'pyhton', 'suggest:python'],
    ['suggest with two edits at 9+', 'fruit', 'strowbery', 'suggest:strawberry'],
    ['suggest after strip', 'river', 'river thamse', 'suggest:thames'],
    ['close for the jackpot', 'colour', 'smaragdin', 'close'],
    ['close for the jackpot alias', 'river', 'cubangoo', 'close'],
    ['two edits under 9', 'fruit', 'bonono', 'unknown'],
    ['unknown', 'fruit', 'carburettor', 'unknown'],
    ['only strip words', 'river', 'river', 'unknown'],
    ['nothing matchable', 'river', '???', 'unknown'],
    ['empty', 'river', '', 'unknown'],
    ['different first letter', 'greek', 'ypsilon', 'unknown'],
    ['under 5 characters', 'river', 'nill', 'unknown'],
    ['ticker near-miss', 'element', 'pt', 'unknown'],
    ['digit', 'fruit', 'banan4', 'unknown'],
    ['digit after strip', 'river', 'river tham3s', 'unknown'],
    ['object property names', 'river', 'constructor', 'unknown'],
  ])('%s: %s %j -> %s', (_, fixture, text, expected) => expect(run(fixture, text)).toBe(expected));

  it('keeps C, C++, C#, F# apart', () => {
    expect(['c', 'C++', 'c#', 'f#', 'F'].map((t) => run('language', t))).toEqual([
      'exact:c',
      'exact:c-plus-plus',
      'exact:c-sharp',
      'exact:f-sharp',
      'unknown',
    ]);
  });

  it('does not let Upsilon and Epsilon suggest each other', () => {
    const only = (d: string) => buildIndex(prompt([answer(d)])).index;
    expect(matchAnswer(only('Epsilon'), 'upsilon', { allowFuzzy: true })).toEqual({ kind: 'unknown' });
    expect(matchAnswer(only('Upsilon'), 'epsilon', { allowFuzzy: true })).toEqual({ kind: 'unknown' });
  });

  it('answers close when two answers are near', () => {
    const { index } = buildIndex(prompt([answer('Marlin'), answer('Martin')]));
    expect(matchAnswer(index, 'marrin', { allowFuzzy: true })).toEqual({ kind: 'close' });
  });

  it('never suggests a noFuzzy answer', () => {
    const { index } = buildIndex(prompt([answer('Ether', { noFuzzy: true })]));
    expect(matchAnswer(index, 'ethr x', { allowFuzzy: true })).toEqual({ kind: 'unknown' });
    expect(matchAnswer(index, 'etherr', { allowFuzzy: true })).toEqual({ kind: 'unknown' });
  });

  it('turns typo tolerance off, but not ambiguity', () => {
    expect(run('fruit', 'bannana', false)).toBe('unknown');
    expect(run('colour', 'smaragdin', false)).toBe('unknown');
    expect(run('fruit', 'bananas', false)).toBe('exact:banana');
    expect(run('bank', 'Morgan', false)).toBe('ambiguous:jpmorgan-chase,morgan-stanley');
  });
});

describe.each(fixtures)('properties of %s', (f) => {
  const names = prompts[f].answers.flatMap((a) => [a.display, ...a.aliases].map((text) => ({ a, text })));

  it('resolves every display and alias to its own answer, however it is dressed up', () => {
    for (const { a, text } of names) {
      const variants = [
        text,
        text.toUpperCase(),
        text.toLowerCase(),
        `  ${text}. `,
        `the ${text}`,
        text.normalize('NFD'),
      ];
      for (const v of variants) expect(run(f, v, false), v).toBe(`exact:${a.id}`);
    }
  });

  it('never names the jackpot or a wrong answer for a one-letter typo', () => {
    const jackpot = prompts[f].answers.find((a) => a.tier === 'fattail')!;
    for (const { a, text } of names) {
      const key = normalize(text);
      for (let i = 1; i < key.length; i++) {
        for (const typo of [
          key.slice(0, i) + key.slice(i + 1),
          `${key.slice(0, i)}x${key.slice(i)}`,
          `${key.slice(0, i)}x${key.slice(i + 1)}`,
        ]) {
          const out = matchAnswer(indexes[f], typo, { allowFuzzy: true });
          if (out.kind !== 'suggest') continue;
          expect(out.answerId, typo).toBe(a.id);
          expect(out.answerId, typo).not.toBe(jackpot.id);
        }
      }
    }
  });
});

describe('performance', () => {
  const syllables = ['ba', 'cor', 'den', 'fil', 'gra', 'hem', 'lin', 'mor', 'nes', 'pol', 'ran', 'sti', 'tor', 'vek'];
  const word = (n: number) => [n, n / 14, n / 196, n / 2744].map((x) => syllables[Math.floor(x) % 14]).join('');
  /** Sized like the planned bank: about 6,900 answers, of which one prompt has 500. Names start with 14 letters. */
  const big = (size: number, offset: number) =>
    prompt(
      Array.from({ length: size }, (_, i) =>
        answer(`${word(offset + i)} ${word(i * 31 + 5)}`, {
          id: `a${i}`,
          aliases: [`${word(offset + i)} ${word(i * 13)}`, `${word(i * 17 + 3)} ${word(i)}`],
        }),
      ),
      { strip: { prefix: ['bank of'], suffix: ['group', 'capital management'] } },
    );

  it('builds 42 prompts and matches fast enough for one request', { timeout: 30_000 }, () => {
    const all = Array.from({ length: 42 }, (_, i) => big(i === 0 ? 500 : 156, i * 200));
    let built: ReturnType<typeof buildIndex>['index'][] = [];
    // About 0.3 s and 0.1 ms on a free machine. The limits leave room for a loaded one and still catch a search that
    // grows with the square of the list. Best of three, because other test files share the processor.
    const buildMs = Math.min(
      ...[1, 2, 3].map(() => {
        const t0 = performance.now();
        built = all.map((p) => buildIndex(p).index);
        return performance.now() - t0;
      }),
    );

    const typed = 'the bank of bacordenfil gramorneslinvek capital management';
    const t1 = performance.now();
    for (let i = 0; i < 420; i++) matchAnswer(built[0]!, typed, { allowFuzzy: true });
    const matchMs = (performance.now() - t1) / 420;
    expect(buildMs).toBeLessThan(5000);
    expect(matchMs).toBeLessThan(20);
  });
});

describe('signs, invisible characters and spellings', () => {
  const say = game([
    'C',
    'C#',
    'C++',
    'J',
    'J#',
    'J++',
    'Q',
    'Q#',
    'F#',
    'B-tree',
    'B+ tree',
    'k-means',
    'k-means++',
    'CIR|c.i.r.',
    'CIR++',
  ]);

  it.each([
    ['J #', 'J#'],
    ['J ++', 'J++'],
    ['Q #', 'Q#'],
    ['B + tree', 'B+ tree'],
    ['k-means ++', 'k-means++'],
    ['CIR ++', 'CIR++'],
    ['C.I.R.++', 'CIR++'],
    ['C + +', 'C++'],
    ['C♯', 'C#'],
    ['F♯', 'F#'],
    ['C\u200b#', 'C#'],
    ['C--', 'unknown'],
    ['C', 'C'],
  ])('reads %s as %s', (text, expected) => expect(say(text)).toBe(expected));

  it('reads %B as "percent B", and a bare letter as nothing', () => {
    const percent = game(['Bollinger %B|%b', 'Williams %R|%r']);
    expect(['%B', 'percent b', '%r'].map((t) => percent(t))).toEqual(['Bollinger %B', 'Bollinger %B', 'Williams %R']);
    expect([percent('b'), percent('R')]).toEqual(['unknown', 'unknown']);
  });

  it('accepts umlauts written out', () => {
    const names = game(["Gödel's incompleteness theorem|gödel", "Hölder's inequality", 'Wärtsilä']);
    expect(
      ["Goedel's incompleteness theorem", 'goedel', "Hoelder's inequality", 'Waertsilae'].map((t) => names(t)),
    ).toEqual(["Gödel's incompleteness theorem", "Gödel's incompleteness theorem", "Hölder's inequality", 'Wärtsilä']);
  });
});

describe('placeholders and open questions', () => {
  it('drops legal forms and countries for {legal} and {country}', () => {
    const bank = game(['UniCredit', 'DNB'], { suffix: ['{legal}'] });
    for (const t of ['UniCredit S.p.A.', 'UniCredit AG', 'UniCredit Ltd']) expect(bank(t), t).toBe('UniCredit');
    expect(bank('DNB ASA')).toBe('DNB');
    const cpi = game(['CPI'], { prefix: ['{country}'] });
    for (const t of ['USA CPI', 'Kenyan CPI', "Peru's CPI", 'UAE CPI', 'Luxembourg CPI']) expect(cpi(t), t).toBe('CPI');
  });

  it('asks without options when an ambiguous entry lists none', () => {
    const { index, issues } = buildIndex(
      prompt([answer('Fred Wilson')], { ambiguous: [{ text: 'Wilson', answers: [] }] }),
    );
    expect(issues).toEqual([]);
    expect(matchAnswer(index, 'wilson', { allowFuzzy: true })).toEqual({ kind: 'ambiguous', answerIds: [] });
    expect(matchAnswer(index, 'fred wilson', { allowFuzzy: true })).toEqual({ kind: 'exact', answerId: 'fred-wilson' });
  });
});

describe('round 4: parts that people leave out or add', () => {
  it('offers a name with a small word missing or too many, and never one small word for another', () => {
    const at = judge(
      prompt([answer('Bank of England'), answer('Hull-White'), answer('Out of the money'), answer('Wall Street')]),
    );
    expect(at('Bank England')).toBe('suggest:bank-of-england');
    expect(at('Bank England', false)).toBe('unknown');
    expect(at('Hull and White')).toBe('suggest:hull-white');
    expect(at('Wall St')).toBe('suggest:wall-street');
    expect(at('at the money')).toBe('unknown');
    expect(at('Wall Street of')).toBe('unknown');
    expect(at('England')).toBe('unknown');
  });

  it('keeps the jackpot unnamed', () => {
    const at = judge(prompt([answer('Bank of Botswana', { tier: 'fattail', fact: 'x' })]));
    expect(at('Bank Botswana')).toBe('close');
  });

  it('reads given names and initials in a prompt about people only', () => {
    const list = [
      answer('Carl Friedrich Gauss', { aliases: ['Gauss'] }),
      answer('Jacob Bernoulli'),
      answer('Johann Bernoulli'),
      answer('Raphael Robinson'),
      answer('Thales of Miletus', { aliases: ['Thales'] }),
      answer('Thomas Hales'),
    ];
    const at = judge(prompt(list, { strip: { prefix: ['{title}'], suffix: [] } }));
    for (const text of ['C. Gauss', 'C. F. Gauss', 'CF Gauss', 'Carl Gauss', 'Sir Gauss', 'Dr. Carl Gauss']) {
      expect(at(text, false), text).toBe('exact:carl-friedrich-gauss');
    }
    // The bare surname does not score, so this only asks.
    expect(at('R. Robinson')).toBe('suggest:raphael-robinson');
    expect(at('J. Bernoulli')).toBe('ask:jacob-bernoulli,johann-bernoulli');
    expect(at('T. Hales')).toBe('suggest:thomas-hales');
    for (const text of ['A. Gauss', 'B. Gauss', 'Friedrich Gauss', 'Carl Gauss Jr'])
      expect(at(text), text).toBe('unknown');
    expect(judge(prompt(list))('C. Gauss')).toBe('unknown');
  });

  it('takes a year that the answer has, and no other', () => {
    const at = judge(
      prompt([
        answer('Tulip mania', { aliases: ['1637'] }),
        answer('Panic of 1907'),
        answer('Great Slump'),
        answer('Rio crisis of 1989'),
      ]),
    );
    expect(at('Tulip mania of 1637', false)).toBe('exact:tulip-mania');
    expect(at('1907 panic', false)).toBe('exact:panic-of-1907');
    expect(at('Tulip mania 1987')).toBe('unknown');
    expect(at('Tulip mania 1638')).toBe('suggest:tulip-mania');
    expect(at('Great Slump of 1440')).toBe('unknown');
    expect(at('Great Slump of 1540')).toBe('suggest:great-slump');
    expect(at('Rio crisis')).toBe('suggest:rio-crisis-of-1989');
    expect(at('panic')).toBe('unknown');
    // Elsewhere a number like that may be a version or a size.
    expect(judge(prompt([answer('Great Slump')]))('Great Slump 1540')).toBe('unknown');
  });

  it('takes the abbreviation of the same answer in brackets', () => {
    const at = judge(
      prompt([
        answer('Value at risk', { aliases: ['VaR'] }),
        answer('Expected shortfall', { aliases: ['CVaR'] }),
        answer('Return on equity'),
      ]),
    );
    expect(at('Value at risk (VaR)', false)).toBe('exact:value-at-risk');
    expect(at('VaR [value at risk]', false)).toBe('exact:value-at-risk');
    expect(at('Return on equity (ROE)', false)).toBe('exact:return-on-equity');
    expect(at('Value at risk (CVaR)')).toBe('unknown');
    expect(at('Value at risk (stressed)')).toBe('unknown');
  });

  it('knows plurals without a plain "s", and currency signs', () => {
    const at = judge(
      prompt([
        answer('Swedish krona'),
        answer('Potato'),
        answer('New Taiwan dollar', { aliases: ['NT dollar'] }),
        answer('New Zealand dollar', { aliases: ['NZ dollar'] }),
      ]),
    );
    expect(at('Swedish kronor')).toBe('exact:swedish-krona');
    expect(at('potatoes')).toBe('exact:potato');
    expect(at('NT$')).toBe('exact:new-taiwan-dollar');
    expect(at('NA dollar')).toBe('unknown');
    expect(at('NA$')).toBe('unknown');
  });

  it('counts a wrong double letter as one slip', () => {
    const at = judge(prompt([answer('Tariff'), answer('Riemann')]));
    expect(at('tarrif')).toBe('suggest:tariff');
    expect(at('Riemman')).toBe('suggest:riemann');
  });
});

describe('abbreviations that no name lists', () => {
  const judge = (data: PromptData) => {
    const { index } = buildIndex(data);
    return (text: string, allowFuzzy = true): string => {
      const out = matchAnswer(index, text, { allowFuzzy });
      if (out.kind === 'ambiguous') return `ask:${out.answerIds.join(',')}`;
      return 'answerId' in out ? `${out.kind}:${out.answerId}` : out.kind;
    };
  };
  const at = judge(
    prompt([
      answer('Applied Mathematics and Statistics', { tier: 'offindex' }),
      answer('The Big Short', { tier: 'offindex' }),
      answer('Geometric Brownian motion', { aliases: ['GBM'], tier: 'edge' }),
      answer('Bull call spread', { tier: 'edge' }),
      answer('Bear call spread', { tier: 'edge' }),
      answer('Random walk', { tier: 'darkpool' }),
      answer('Iron condor', { tier: 'offindex' }),
      answer('Zero cost collar', { tier: 'fattail', fact: 'One.' }),
      answer('Zebra', { tier: 'edge' }),
    ]),
  );

  it('asks about the initials, with or without small words, dots and "the"', () => {
    for (const text of ['AMS', 'ams', 'A.M.S.', 'A M S', 'AMAS'])
      expect(at(text)).toBe('suggest:applied-mathematics-and-statistics');
    expect(at('BS')).toBe('suggest:the-big-short');
    expect(at('TBS')).toBe('suggest:the-big-short');
  });

  it('asks about words cut short', () => {
    expect(at('Geo Brownian Motion')).toBe('suggest:geometric-brownian-motion');
    expect(at('Ge Br Mo')).toBe('unknown');
  });

  it('asks which one when several fit, and scores a listed abbreviation at once', () => {
    expect(at('BCS')).toBe('ask:bull-call-spread,bear-call-spread');
    expect(at('GBM', false)).toBe('exact:geometric-brownian-motion');
  });

  it('never scores a guess, names the jackpot, or gives a rare answer for two letters', () => {
    expect(at('AMS', false)).toBe('unknown');
    expect(at('ZCC')).toBe('close');
    expect(at('RW')).toBe('unknown');
    expect(at('IC')).toBe('suggest:iron-condor');
    expect(at('Z')).toBe('unknown');
  });
});

describe('numbers and signs', () => {
  const at = judge(
    prompt([
      answer('Euler number', { aliases: ['2.7'] }),
      answer('Half', { aliases: ['1/2', '0.5'] }),
      answer('Twelve', { aliases: ['12'] }),
      answer('Pi', { aliases: ['3.14'] }),
      answer('Square root of 2', { aliases: ['root 2'] }),
      answer('Minus one', { aliases: ['-1'] }),
      answer('One', { aliases: ['1'] }),
      answer('Avogadro', { aliases: ['6 x 10^23'] }),
      answer('Chi-squared', { aliases: ['chi2'] }),
      answer('Micrometre', { aliases: ['μm'] }),
      answer('Metre', { aliases: ['m'] }),
    ]),
  );
  it.each([
    ['2.7', 'exact:euler-number'],
    ['27', 'unknown'],
    ['1/2', 'exact:half'],
    ['½', 'exact:half'],
    ['12', 'exact:twelve'],
    ['π', 'exact:pi'],
    ['√2', 'exact:square-root-of-2'],
    ['-1', 'exact:minus-one'],
    ['1', 'exact:one'],
    ['1%', 'unknown'],
    ['6 × 10^23', 'exact:avogadro'],
    ['χ²', 'exact:chi-squared'],
    ['µm', 'exact:micrometre'],
    ['m', 'exact:metre'],
  ])('reads %s', (text, expected) => expect(at(text, false)).toBe(expected));
});

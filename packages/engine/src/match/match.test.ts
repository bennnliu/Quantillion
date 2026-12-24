import { type AnswerData, type PromptData, PromptFileSchema, slugify } from '@quantillion/shared';
import { describe, expect, it, test } from 'vitest';
import bankFile from '../../../content/fixtures/fx-bank.json';
import colourFile from '../../../content/fixtures/fx-colour.json';
import elementFile from '../../../content/fixtures/fx-element.json';
import fruitFile from '../../../content/fixtures/fx-fruit.json';
import greekFile from '../../../content/fixtures/fx-greek.json';
import languageFile from '../../../content/fixtures/fx-language.json';
import riverFile from '../../../content/fixtures/fx-river.json';
import { buildIndex, candidateKeys, editDistance, matchAnswer, normalize, stem, tokenize } from './index';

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
    ['P/E', ['p', 'e']],
    ['Black–Scholes', ['black', 'scholes']],
    ['C++', ['c++']],
    ['F#, C#', ['f#', 'c#']],
    ['# 1 + 2', ['1', '2']],
    ['ŁØSSÆĐ ẞ ı', ['lossaed', 'ss', 'i']],
    ['São Francisco', ['sao', 'francisco']],
    ['The Big Short', ['big', 'short']],
    ['An apple', ['apple']],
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
    ['Bank of Americas', ['bankofamericas', 'americas', 'bankofamerica', 'america']],
    ['Apollo Capital Management', ['apollocapitalmanagement', 'apollo']],
    ['Bank of Tokyo Bank', ['bankoftokyobank', 'tokyo']],
    ['Capital Management', ['capitalmanagement']],
    ['Bank', ['bank']],
    ['Bank of', ['bankof']],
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
    expect(index.fuzzy).toEqual([{ key: 'nikkei', answerId: 'nikkei-225' }]);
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

  it('builds 42 prompts in under 1 s and matches in under 2 ms', () => {
    const all = Array.from({ length: 42 }, (_, i) => big(i === 0 ? 500 : 156, i * 200));
    const t0 = performance.now();
    const built = all.map((p) => buildIndex(p).index);
    const buildMs = performance.now() - t0;

    const typed = 'the bank of bacordenfil gramorneslinvek capital management';
    const t1 = performance.now();
    for (let i = 0; i < 420; i++) matchAnswer(built[0]!, typed, { allowFuzzy: true });
    const matchMs = (performance.now() - t1) / 420;
    expect(buildMs).toBeLessThan(1000);
    expect(matchMs).toBeLessThan(2);
  });
});

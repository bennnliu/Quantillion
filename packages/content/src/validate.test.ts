import { type PromptFile, SCORING_TIER_IDS } from '@quantillion/shared';
import { describe, expect, it } from 'vitest';
import { checkPromptFile } from './check';
import { expandPrompt, expandTailEntry } from './expand';
import { listIds } from './load';
import { hasErrors, validatePrompt } from './validate';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
/** Distinct words that are far apart from each other. */
const word = (i: number) => {
  const [x, y] = [LETTERS[i % 26]!, LETTERS[Math.floor(i / 26)]!];
  return `${x}${y}${x}${y}${x}${y}`.toUpperCase();
};

/** A valid `currency` file: 160 answers with every tier inside its band. */
function valid(): PromptFile {
  const tiers = [
    ...Array(6).fill('consensus'),
    ...Array(2).fill('crowded'),
    ...Array(20).fill('offindex'),
    ...Array(30).fill('edge'),
  ];
  return {
    id: 'currency',
    slot: 1,
    text: 'Name a currency in circulation.',
    label: 'Currency',
    category: 'World',
    scope: 'Official currencies of countries.',
    asOf: '2026-11-30',
    difficulty: 1,
    target: 150,
    strip: { prefix: [], suffix: ['coin'] },
    sources: ['https://example.com/list'],
    answers: [
      ...tiers.map((tier, i) => ({ display: word(i), aliases: [], tier })),
      { display: 'Ngultrum', aliases: ['btn'], tier: 'fattail', fact: 'It is pegged one to one to the Indian rupee.' },
    ],
    tail: Array.from({ length: 101 }, (_, i) => word(100 + i)),
    ambiguous: [],
    notes: 'Fact: https://example.com/a and https://example.org/b',
  };
}

const codes = (raw: unknown, id = 'currency') => validatePrompt(id, raw).issues.map((i) => `${i.level} ${i.code}`);
const edit = (change: (f: PromptFile) => void) => {
  const f = valid();
  change(f);
  return f;
};
const jackpot = (f: PromptFile) => f.answers.at(-1)!;

describe('open surnames', () => {
  const people = (tail: string[], ambiguous: PromptFile['ambiguous'] = []) =>
    expandPrompt({ ...valid(), id: 'investor', tail, ambiguous }).ambiguous;

  it('asks for the first name of an unclaimed surname, with options only when several share it', () => {
    const list = people(['Fred Wilson', 'Ann Zuul', 'Bob Zuul', 'Mia Vex|vex', 'Thales of Miletus', 'Cher']);
    expect(list).toEqual([
      { text: 'wilson', answers: [] },
      { text: 'zuul', answers: ['ann-zuul', 'bob-zuul'] },
    ]);
  });

  it('keeps an entry of the author and leaves other prompts alone', () => {
    const own = { text: 'Zuul', answers: ['ann-zuul', 'bob-zuul'] };
    expect(people(['Ann Zuul', 'Bob Zuul'], [own])).toEqual([own]);
    expect(expandPrompt({ ...valid(), tail: ['Fred Wilson'] }).ambiguous).toEqual([]);
  });
});

describe('expand', () => {
  it('turns a tail entry into a default-tier answer', () => {
    expect(expandTailEntry('Samoan tālā | tala|wst')).toEqual({
      id: 'samoan-tala',
      display: 'Samoan tālā',
      aliases: ['tala', 'wst'],
      tier: 'darkpool',
    });
  });

  it('fills defaults, keeps explicit values and drops authoring fields', () => {
    const p = expandPrompt(
      edit((f) => {
        f.answers.unshift(
          { display: 'C++', aliases: [] },
          { id: 'own', display: 'X', aliases: [], tier: 'edge', noFuzzy: true },
        );
      }),
    );
    expect(p.answers[0]).toEqual({ id: 'c-plus-plus', display: 'C++', aliases: [], tier: 'darkpool' });
    expect(p.answers[1]).toEqual({ id: 'own', display: 'X', aliases: [], tier: 'edge', noFuzzy: true });
    expect(p.answers).toHaveLength(162);
    for (const key of ['target', 'sources', 'notes', 'tail']) expect(p).not.toHaveProperty(key);
  });
});

describe('validatePrompt', () => {
  it('limits the scope line to 95 characters', () => {
    expect(codes(edit((f) => (f.scope = 'x'.repeat(95))))).toEqual([]);
    expect(codes(edit((f) => (f.scope = 'x'.repeat(96))))).toEqual(['error SCOPE_TOO_LONG']);
  });

  it('accepts a valid file without any issue', () => {
    expect(validatePrompt('currency', valid()).issues).toEqual([]);
  });

  it('accepts every fixture', () => {
    const ids = listIds('fixtures');
    expect(ids).toHaveLength(7);
    for (const id of ids) expect(checkPromptFile(id).issues.filter((i) => i.level !== 'note')).toEqual([]);
  });

  const cases: [string, string, PromptFile][] = [
    [
      'schema',
      'error SCHEMA',
      edit((f) => {
        f.text = 'Name a currency in circulation';
      }),
    ],
    [
      'not a planned id',
      'error NOT_IN_PLAN',
      edit((f) => {
        f.id = 'coins';
      }),
    ],
    [
      'file name',
      'error ID_MISMATCH',
      edit((f) => {
        f.id = 'bank';
      }),
    ],
    [
      'slot',
      'error SLOT_MISMATCH',
      edit((f) => {
        f.slot = 2;
      }),
    ],
    [
      'text differs from the plan',
      'warn TEXT_DIFFERS',
      edit((f) => {
        f.text = 'Name a currency.';
      }),
    ],
    [
      'target differs from the plan',
      'warn TARGET_DIFFERS',
      edit((f) => {
        f.target = 40;
      }),
    ],
    [
      'difficulty differs from the plan',
      'warn DIFFICULTY_DIFFERS',
      edit((f) => {
        f.difficulty = 3;
      }),
    ],
    [
      'freeze date',
      'error AS_OF',
      edit((f) => {
        f.asOf = '2026-01-01';
      }),
    ],
    [
      'under 40 answers',
      'error TOO_FEW_ANSWERS',
      edit((f) => {
        f.tail = [];
        f.answers.splice(0, 25);
      }),
    ],
    ['under 80% of target', 'warn BELOW_TARGET', edit((f) => void f.tail.splice(55))],
    [
      'fact sources',
      'warn FACT_SOURCES',
      edit((f) => {
        f.notes = 'https://example.com/a https://example.com/a';
      }),
    ],
    ['no jackpot', 'error JACKPOT_COUNT', edit((f) => void f.answers.pop())],
    [
      'two jackpots',
      'error JACKPOT_COUNT',
      edit((f) => {
        f.answers[0]!.tier = 'fattail';
      }),
    ],
    ['jackpot without fact', 'error JACKPOT_FACT', edit((f) => void delete jackpot(f).fact)],
    [
      'fact elsewhere',
      'error FACT_NOT_ALLOWED',
      edit((f) => {
        f.answers[0]!.fact = 'A fact that belongs somewhere else.';
      }),
    ],
    [
      'long jackpot',
      'warn JACKPOT_LENGTH',
      edit((f) => void Object.assign(jackpot(f), { display: 'One two three four', aliases: [] })),
    ],
    ['too few consensus', 'error CONSENSUS_COUNT', edit((f) => void f.answers.splice(0, 4))],
    ['consensus band', 'warn CONSENSUS_BAND', edit((f) => void f.answers.splice(0, 3))],
    [
      'crowded band',
      'warn CROWDED_BAND',
      edit((f) =>
        f.answers.slice(8, 11).forEach((a) => {
          a.tier = 'crowded';
        }),
      ),
    ],
    ['dark pool share', 'error DARKPOOL_SHARE', edit((f) => void f.tail.splice(10))],
    ['off-index band', 'warn OFFINDEX_BAND', edit((f) => void f.answers.splice(8, 15))],
    ['edge band', 'warn EDGE_BAND', edit((f) => void f.answers.splice(30, 25))],
    ['duplicate id', 'error DUPLICATE_ID', edit((f) => void f.tail.push('Ngultrum'))],
    ['blank display', 'error EMPTY_DISPLAY', edit((f) => void f.tail.push('|alias'))],
    ['blank alias', 'error EMPTY_ALIAS', edit((f) => void f.tail.push('Vatu||vuv'))],
    ['empty id', 'error EMPTY_ID', edit((f) => void f.tail.push('元|yuan'))],
    ['long tail alias', 'error ALIAS_TOO_LONG', edit((f) => void f.tail.push(`Vatu|${'v'.repeat(61)}`))],
    ['long tail display', 'error DISPLAY_TOO_LONG', edit((f) => void f.tail.push(`${'v'.repeat(81)}|vatu`))],
    ['untypeable display', 'error UNTYPEABLE', edit((f) => void f.tail.push('v'.repeat(61)))],
    [
      'too many aliases',
      'error TOO_MANY_ALIASES',
      edit((f) => void f.tail.push(`Vatu|${Array.from({ length: 31 }, (_, i) => `v${i}`).join('|')}`)),
    ],
    ['empty strip', 'error EMPTY_STRIP', edit((f) => void f.strip.suffix.push('-'))],
    ['unknown strip placeholder', 'error STRIP_PLACEHOLDER', edit((f) => void f.strip.prefix.push('{city}'))],
    ['alias collision', 'error ALIAS_COLLISION', edit((f) => void f.tail.push('Vatu|BTN'))],
    ['empty key', 'error EMPTY_KEY', edit((f) => void f.tail.push('Vatu|???'))],
    [
      'unknown ambiguous id',
      'error AMBIGUOUS_UNKNOWN_ANSWER',
      edit((f) => void f.ambiguous.push({ text: 'nu', answers: ['ngultrum', 'nope'] })),
    ],
    [
      'ambiguous lists the jackpot',
      'error AMBIGUOUS_JACKPOT',
      edit((f) => void f.ambiguous.push({ text: 'nu', answers: ['aaaaaa', 'ngultrum'] })),
    ],
    [
      'ambiguous shadows a name',
      'error AMBIGUOUS_SHADOWS_EXACT',
      edit((f) => void f.ambiguous.push({ text: 'btn', answers: ['ngultrum', 'aaaaaa'] })),
    ],
    [
      'ambiguous repeated text',
      'error AMBIGUOUS_DUPLICATE',
      edit(
        (f) =>
          void f.ambiguous.push(
            { text: 'nu', answers: ['ngultrum', 'aaaaaa'] },
            { text: 'NU', answers: ['ngultrum', 'aaaaaa'] },
          ),
      ),
    ],
    [
      'ambiguous repeated id',
      'error AMBIGUOUS_REPEATS_ID',
      edit((f) => void f.ambiguous.push({ text: 'nu', answers: ['ngultrum', 'ngultrum'] })),
    ],
    [
      'too many options',
      'warn AMBIGUOUS_OPTIONS',
      edit(
        (f) =>
          void f.ambiguous.push({ text: 'nu', answers: f.answers.slice(0, 5).map((a) => a.display.toLowerCase()) }),
      ),
    ],
    ['near neighbours', 'warn NEAR_NEIGHBOURS', edit((f) => void f.tail.push('Dollar', 'Dollat'))],
    ['near the jackpot', 'warn JACKPOT_NEAR_NEIGHBOUR', edit((f) => void f.tail.push('Ngultrun'))],
    ['derived key', 'warn DERIVED_KEY_DROPPED', edit((f) => void f.tail.push('Big zonk coin', 'Big zonks coin'))],
    ['country as an alias', 'error BARE_COUNTRY', edit((f) => void f.tail.push('Yen|japan'))],
    ['common word as an alias', 'error GENERIC_ALIAS', edit((f) => void f.tail.push('Yen|money'))],
    ['unknown placeholder', 'error STRIP_PLACEHOLDER', edit((f) => void f.strip.suffix.push('{city}'))],
    ['redundant alias', 'note REDUNDANT_ALIASES', edit((f) => void f.tail.push('Vatu|VATU'))],
  ];
  it.each(cases)('reports %s as %s', (_name, code, file) => {
    expect(codes(file)).toContain(code);
  });

  it('takes both placeholders, a famous everyday word and a country that is the answer', () => {
    const f = edit((x) => {
      x.strip = { prefix: ['{country}'], suffix: ['{legal}'] };
      x.answers[0]!.aliases.push('money');
    });
    expect(validatePrompt('currency', f).issues.filter((i) => i.level === 'error')).toEqual([]);
  });

  it('refuses a very common surname as an alias unless the holder is famous', () => {
    const people = (tier?: 'edge' | 'consensus') =>
      codes(
        {
          ...valid(),
          id: 'investor',
          answers: [...valid().answers, { display: 'Fred Wilson', aliases: ['wilson'], tier }],
        },
        'investor',
      );
    expect(people('edge')).toContain('error COMMON_SURNAME');
    expect(people()).toContain('error COMMON_SURNAME');
    expect(people('consensus')).not.toContain('error COMMON_SURNAME');
  });

  it('refuses an everyday word as an alias of a little-known person or company', () => {
    const alias = (display: string) =>
      codes({ ...valid(), id: 'investor', tail: [...valid().tail, `${display}|flower`] }, 'investor');
    expect(alias('Ann Bloom')).toContain('error EVERYDAY_WORD');
    expect(alias('Flower Ann')).not.toContain('error EVERYDAY_WORD');
  });

  it('names the answer in a schema error and both owners in a collision', () => {
    const bad = valid();
    Object.assign(bad.answers[2]!, { tier: 'gold' });
    expect(validatePrompt('currency', bad).issues[0]!.message).toContain(`answers[2] ("${word(2)}").tier`);
    const clash = validatePrompt(
      'currency',
      edit((f) => void f.tail.push('Vatu|BTN')),
    ).issues.find((i) => i.code === 'ALIAS_COLLISION')!;
    expect(clash.message).toContain('"Ngultrum" (alias "btn")');
    expect(clash.message).toContain('"Vatu" (alias "BTN")');
  });

  it('counts tiers', () => {
    const { counts } = validatePrompt('currency', valid());
    expect(SCORING_TIER_IDS.map((t) => counts[t])).toEqual([6, 2, 20, 30, 101, 1]);
  });

  it('reports a missing file and an unknown id', () => {
    const r = checkPromptFile('no-such-prompt');
    expect(hasErrors(r.issues)).toBe(true);
    expect(r.issues[0]!.message).toContain('not a planned prompt id');
  });
});

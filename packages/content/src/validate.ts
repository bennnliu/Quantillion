import {
  buildIndex,
  isCountryKey,
  isGenericWord,
  isKnownWord,
  isPlaceWord,
  normalize,
  PLACEHOLDERS,
} from '@quantillion/engine';
import {
  type AnswerData,
  CONTENT_AS_OF,
  JACKPOT_TIER,
  MAX_AMBIGUOUS_OPTIONS,
  MAX_ANSWER_CHARS,
  type PromptData,
  PromptFileSchema,
  SCORING_TIER_IDS,
  type ScoringTierId,
} from '@quantillion/shared';
import { expandPrompt } from './expand';
import { COUNTRY_NAME_PROMPTS, PEOPLE_PROMPTS, plannedPrompt } from './plan';
import { COMMON_SURNAMES } from './surnames';

/** error: the check fails. warn: look at it. note: harmless, for information. */
export type IssueLevel = 'error' | 'warn' | 'note';

export interface ContentIssue {
  level: IssueLevel;
  code: string;
  message: string;
}

export type TierCounts = Record<ScoringTierId, number>;

export interface PromptReport {
  id: string;
  issues: ContentIssue[];
  /** null when the file does not match the schema. */
  prompt: PromptData | null;
  counts: TierCounts;
}

export interface ValidateOptions {
  /** Test fixtures are small and are not in the plan: size, target, date and plan rules are skipped. */
  fixture?: boolean;
}

export const MIN_ANSWERS = 40;
const MAX_DISPLAY_CHARS = 80;
/** Longer lines are cut off on a phone with the keyboard open. */
export const MAX_SCOPE_CHARS = 95;
const MAX_ALIASES = 30;
const MAX_JACKPOT_WORDS = 3;
/** From this many answers on, up to 8 may be Crowded Trade. */
const LONG_LIST = 200;

export function countTiers(answers: readonly AnswerData[]): TierCounts {
  const counts = Object.fromEntries(SCORING_TIER_IDS.map((t) => [t, 0])) as TierCounts;
  for (const a of answers) counts[a.tier]++;
  return counts;
}

export function hasErrors(issues: readonly ContentIssue[]): boolean {
  return issues.some((i) => i.level === 'error');
}

const q = (s: string) => JSON.stringify(s);
const pct = (n: number, total: number) => `${Math.round((n / total) * 100)}%`;

/** `id` is the file name without ".json". `raw` is the parsed JSON. */
export function validatePrompt(id: string, raw: unknown, options: ValidateOptions = {}): PromptReport {
  const issues: ContentIssue[] = [];
  const add = (level: IssueLevel, code: string, message: string) => issues.push({ level, code, message });

  const parsed = PromptFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      add('error', 'SCHEMA', `${describePath(raw, issue.path)}: ${issue.message}`);
    }
    return { id, issues, prompt: null, counts: countTiers([]) };
  }
  const file = parsed.data;
  const prompt = expandPrompt(file);
  const counts = countTiers(prompt.answers);
  const total = prompt.answers.length;

  if (file.id !== id) add('error', 'ID_MISMATCH', `"id" is ${q(file.id)} but the file is ${id}.json.`);

  if (file.scope.length > MAX_SCOPE_CHARS) {
    add(
      'error',
      'SCOPE_TOO_LONG',
      `"scope" has ${file.scope.length} characters; the limit is ${MAX_SCOPE_CHARS}, or a phone cuts it off.`,
    );
  }

  if (!options.fixture) {
    const plan = plannedPrompt(file.id);
    if (!plan) {
      add('error', 'NOT_IN_PLAN', `${q(file.id)} is not one of the planned prompt ids.`);
    } else {
      if (file.slot !== plan.slot) add('error', 'SLOT_MISMATCH', `"slot" is ${file.slot}; the plan says ${plan.slot}.`);
      if (file.text !== plan.text)
        add('warn', 'TEXT_DIFFERS', `"text" is ${q(file.text)}; the plan says ${q(plan.text)}.`);
      if (file.target !== plan.target)
        add('warn', 'TARGET_DIFFERS', `"target" is ${file.target}; the plan says ${plan.target}.`);
      if (file.difficulty !== plan.difficulty) {
        add('warn', 'DIFFICULTY_DIFFERS', `"difficulty" is ${file.difficulty}; the plan says ${plan.difficulty}.`);
      }
    }
    if (file.asOf !== CONTENT_AS_OF) add('error', 'AS_OF', `"asOf" is ${file.asOf}; it must be ${CONTENT_AS_OF}.`);

    const target = plan?.target ?? file.target;
    if (total < MIN_ANSWERS) {
      add('error', 'TOO_FEW_ANSWERS', `${total} answers (answers + tail); the minimum is ${MIN_ANSWERS}.`);
    } else if (total < target * 0.8) {
      add(
        'warn',
        'BELOW_TARGET',
        `${total} answers is under 80% of the target of ${target} (add at least ${Math.ceil(target * 0.8) - total}).`,
      );
    }
    const factUrls = new Set((file.notes ?? '').match(/https?:\/\/[^\s"'<>),;]+/g) ?? []);
    if (factUrls.size < 2) {
      add(
        'warn',
        'FACT_SOURCES',
        `"notes" holds ${factUrls.size} URL(s); put the two independent sources for the Fat Tail fact there.`,
      );
    }
  }

  checkTiers(prompt, counts, total, add);
  checkSurfaces(prompt, add);
  checkBareWords(prompt, add);
  checkAmbiguous(prompt, add);
  for (const kind of ['prefix', 'suffix'] as const) {
    for (const s of prompt.strip[kind]) {
      if (!/[\p{L}\p{N}]/u.test(s))
        add('error', 'EMPTY_STRIP', `strip.${kind} has an entry with no letters or digits: ${q(s)}.`);
      if (/[{}]/.test(s) && !(s.trim() in PLACEHOLDERS))
        add(
          'error',
          'STRIP_PLACEHOLDER',
          `strip.${kind} has ${q(s)}; the placeholders are ${Object.keys(PLACEHOLDERS).map(q).join(' and ')}.`,
        );
    }
  }
  checkIndex(prompt, add);
  return { id, issues, prompt, counts };
}

type Add = (level: IssueLevel, code: string, message: string) => void;

function checkTiers(prompt: PromptData, counts: TierCounts, total: number, add: Add): void {
  const jackpots = prompt.answers.filter((a) => a.tier === JACKPOT_TIER);
  if (jackpots.length !== 1) {
    const found = jackpots.length
      ? `found ${jackpots.length}: ${jackpots.map((a) => q(a.display)).join(', ')}`
      : 'found none';
    add('error', 'JACKPOT_COUNT', `Exactly one answer must have tier "fattail"; ${found}.`);
  }
  for (const a of prompt.answers) {
    if (a.tier === JACKPOT_TIER && !a.fact)
      add('error', 'JACKPOT_FACT', `${q(a.display)} is the Fat Tail and needs a "fact".`);
    if (a.tier !== JACKPOT_TIER && a.fact) {
      add(
        'error',
        'FACT_NOT_ALLOWED',
        `${q(a.display)} has a "fact" but tier "${a.tier}"; only the Fat Tail may have one.`,
      );
    }
  }
  for (const a of jackpots) {
    const words = Math.min(...[a.display, ...a.aliases].map((s) => s.split(/\s+/).length));
    if (words > MAX_JACKPOT_WORDS) {
      add(
        'warn',
        'JACKPOT_LENGTH',
        `The Fat Tail ${q(a.display)} has no form of ${MAX_JACKPOT_WORDS} words or fewer; add a short alias.`,
      );
    }
  }

  if (counts.consensus < 3) {
    add(
      'error',
      'CONSENSUS_COUNT',
      `${counts.consensus} answer(s) have tier "consensus"; at least 3 are needed (aim for 4 to 10).`,
    );
  } else if (counts.consensus < 4 || counts.consensus > 10) {
    add('warn', 'CONSENSUS_BAND', `${counts.consensus} answers have tier "consensus"; the usual band is 4 to 10.`);
  }
  const crowded = total >= LONG_LIST ? 8 : 4;
  if (counts.crowded > crowded)
    add('warn', 'CROWDED_BAND', `${counts.crowded} answers have tier "crowded"; the usual band is 0 to ${crowded}.`);
  if (counts.darkpool < total * 0.25) {
    add(
      'error',
      'DARKPOOL_SHARE',
      `${counts.darkpool} of ${total} answers (${pct(counts.darkpool, total)}) are Dark Pool; at least 25% are needed. Add tail answers or drop "tier" from some.`,
    );
  }
  const band = (tier: 'offindex' | 'edge', low: number, high: number) => {
    const n = counts[tier];
    if (n < total * low || n > total * high) {
      add(
        'warn',
        `${tier.toUpperCase()}_BAND`,
        `${n} of ${total} answers (${pct(n, total)}) have tier "${tier}"; the usual band is ${low * 100}% to ${high * 100}% (${Math.ceil(total * low)} to ${Math.floor(total * high)}).`,
      );
    }
  };
  band('offindex', 0.08, 0.25);
  band('edge', 0.1, 0.35);
}

function checkSurfaces(prompt: PromptData, add: Add): void {
  const seen = new Map<string, AnswerData>();
  for (const a of prompt.answers) {
    const name = q(a.display);
    if (!a.display)
      add('error', 'EMPTY_DISPLAY', 'A tail entry starts with "|" or is blank: the display name is missing.');
    if (a.display.length > MAX_DISPLAY_CHARS) {
      add(
        'error',
        'DISPLAY_TOO_LONG',
        `${name} has ${a.display.length} characters; the limit is ${MAX_DISPLAY_CHARS}.`,
      );
    }
    if (a.aliases.length > MAX_ALIASES) {
      add('error', 'TOO_MANY_ALIASES', `${name} has ${a.aliases.length} aliases; the limit is ${MAX_ALIASES}.`);
    }
    if (a.aliases.some((s) => s === ''))
      add('error', 'EMPTY_ALIAS', `${name} has a blank alias (look for "||" or a trailing "|").`);
    for (const s of a.aliases) {
      if (s.length > MAX_ANSWER_CHARS) {
        add(
          'error',
          'ALIAS_TOO_LONG',
          `Alias ${q(s)} of ${name} has ${s.length} characters; players can type ${MAX_ANSWER_CHARS}.`,
        );
      }
    }
    if (a.display.length > MAX_ANSWER_CHARS && !a.aliases.some((s) => s && s.length <= MAX_ANSWER_CHARS)) {
      add(
        'error',
        'UNTYPEABLE',
        `${name} is longer than the ${MAX_ANSWER_CHARS} characters a player can type; add a shorter alias.`,
      );
    }
    if (!a.id) {
      if (a.display) add('error', 'EMPTY_ID', `${name} gives an empty id; move it to "answers" and set "id".`);
      continue;
    }
    const other = seen.get(a.id);
    if (other) {
      add(
        'error',
        'DUPLICATE_ID',
        `${q(other.display)} and ${name} both have id "${a.id}". Merge them if they are the same thing; otherwise set a different "id" on one (in "answers").`,
      );
    } else {
      seen.set(a.id, a);
    }
  }
}

/** The tiers of names that everybody knows. Their holders may keep a common surname or an everyday word. */
const FAMOUS: readonly ScoringTierId[] = ['consensus', 'crowded', 'offindex'];

/**
 * An alias always counts as it stands, so in a rare tier it may not be a bare country, a word like "market" or a surname that
 * half a million people share. The engine already keeps such words from slipping in as short forms.
 */
function checkBareWords(prompt: PromptData, add: Add): void {
  const people = PEOPLE_PROMPTS.has(prompt.id);
  const companies = prompt.strip.suffix.some((s) => s.trim() === '{legal}');
  const countries =
    COUNTRY_NAME_PROMPTS.has(prompt.id) ||
    2 * prompt.answers.filter((a) => isCountryKey(normalize(a.display))).length > prompt.answers.length;
  for (const a of prompt.answers) {
    const display = normalize(a.display);
    for (const alias of a.aliases) {
      const key = normalize(alias);
      const name = `Alias ${q(alias)} of ${q(a.display)}`;
      if (people) {
        if (COMMON_SURNAMES.has(key) && !FAMOUS.includes(a.tier))
          add(
            'error',
            'COMMON_SURNAME',
            `${name} is a very common surname. Leave it out: the game then asks for a first name.`,
          );
      } else if (!countries && isCountryKey(key) && !isCountryKey(display)) {
        add('error', 'BARE_COUNTRY', `${name} is only a country. Write the whole name ("${alias} stock exchange").`);
      } else if (isGenericWord(key) && a.tier !== 'consensus' && !display.startsWith(key)) {
        add('error', 'GENERIC_ALIAS', `${name} is a common word that names nothing by itself. Write the whole name.`);
      }
      if (
        (people || companies) &&
        isKnownWord(key) &&
        !isPlaceWord(key) &&
        !FAMOUS.includes(a.tier) &&
        !display.startsWith(key)
      )
        add(
          'error',
          'EVERYDAY_WORD',
          `${name} is an everyday word and would pay a rare tier for it. Write the whole name.`,
        );
    }
  }
}

function checkAmbiguous(prompt: PromptData, add: Add): void {
  const texts = new Set<string>();
  for (const e of prompt.ambiguous) {
    const key = e.text.trim().toLowerCase();
    if (texts.has(key)) add('error', 'AMBIGUOUS_DUPLICATE', `"ambiguous" lists ${q(e.text)} twice; use one entry.`);
    texts.add(key);
    if (new Set(e.answers).size !== e.answers.length) {
      add('error', 'AMBIGUOUS_REPEATS_ID', `Ambiguous ${q(e.text)} names the same answer id twice.`);
    }
    const jackpot = prompt.answers.find((a) => a.tier === JACKPOT_TIER && e.answers.includes(a.id));
    if (jackpot) {
      add(
        'error',
        'AMBIGUOUS_JACKPOT',
        `Ambiguous ${q(e.text)} lists the Fat Tail ${q(jackpot.display)}, which would name it. Remove it from the entry.`,
      );
    }
    if (e.answers.length > MAX_AMBIGUOUS_OPTIONS) {
      add(
        'warn',
        'AMBIGUOUS_OPTIONS',
        `Ambiguous ${q(e.text)} has ${e.answers.length} answers; players see at most ${MAX_AMBIGUOUS_OPTIONS}.`,
      );
    }
  }
}

function checkIndex(prompt: PromptData, add: Add): void {
  const found = buildIndex(prompt).issues;
  const byId = new Map(prompt.answers.map((a) => [a.id, a]));
  /** `"Euro" (alias "eur")`: the answer, and the authored string that produces the key. */
  const holder = (answerId: string, key: string) => {
    const a = byId.get(answerId);
    if (!a) return `"${answerId}"`;
    if (normalize(a.display) === key) return `${q(a.display)} (its display name)`;
    const alias = a.aliases.find((s) => normalize(s) === key);
    return alias === undefined ? q(a.display) : `${q(a.display)} (alias ${q(alias)})`;
  };
  const repeats = new Set<string>();
  for (const a of prompt.answers) {
    const keys = new Set([normalize(a.display)]);
    const extra = a.aliases.filter((s) => {
      const key = normalize(s);
      const repeat = key !== '' && keys.has(key);
      keys.add(key);
      return repeat;
    });
    if (extra.length) repeats.add(`${q(a.display)}: ${extra.map(q).join(', ')}`);
  }
  if (repeats.size) {
    add(
      'note',
      'REDUNDANT_ALIASES',
      `Aliases that repeat another form of the same answer (harmless, may be removed): ${[...repeats].slice(0, 10).join('; ')}${repeats.size > 10 ? `; and ${repeats.size - 10} more answers` : ''}.`,
    );
  }

  for (const i of found) {
    switch (i.code) {
      case 'ALIAS_COLLISION':
        add(
          i.level,
          i.code,
          `"${i.key}" belongs to ${i.answers.map((id) => holder(id, i.key)).join(' and ')}. Remove it from the less obvious answer, merge the answers, or remove it from all and add an "ambiguous" entry.`,
        );
        break;
      case 'EMPTY_KEY':
        add(i.level, i.code, `${holder(i.answer, '\0')}: ${q(i.alias)} has no letters or digits a player could type.`);
        break;
      case 'AMBIGUOUS_UNKNOWN_ANSWER':
        add(
          i.level,
          i.code,
          `Ambiguous ${q(i.text)} names the answer id "${i.answer}", which does not exist${closestId(i.answer, byId)}.`,
        );
        break;
      case 'AMBIGUOUS_SHADOWS_EXACT': {
        const owners = prompt.answers.filter((a) => [a.display, ...a.aliases].some((s) => normalize(s) === i.key));
        add(
          i.level,
          i.code,
          `Ambiguous "${i.key}" is also a name of ${owners.map((a) => holder(a.id, i.key)).join(' and ')}. Remove the alias or the "ambiguous" entry.`,
        );
        break;
      }
      case 'NEAR_NEIGHBOURS': {
        const jackpot = [i.a, i.b].some((id) => byId.get(id)?.tier === JACKPOT_TIER);
        add(
          i.level,
          jackpot ? 'JACKPOT_NEAR_NEIGHBOUR' : i.code,
          `"${i.keyA}" ${holder(i.a, i.keyA)} and "${i.keyB}" ${holder(i.b, i.keyB)} are a typo apart${jackpot ? '; pick another Fat Tail if the other answer is common' : ''}.`,
        );
        break;
      }
      case 'DERIVED_KEY_DROPPED':
        add(
          i.level,
          i.code,
          `"${i.key}" (after removing optional words or a plural) could mean ${i.answers.map((id) => q(byId.get(id)?.display ?? id)).join(' or ')}, so it matches neither. Give it as an alias to the best-known one, or add an "ambiguous" entry.`,
        );
        break;
    }
  }
}

function closestId(id: string, byId: ReadonlyMap<string, AnswerData>): string {
  const near = [...byId.keys()].filter((k) => k.includes(id) || (k !== '' && id.includes(k))).slice(0, 3);
  return near.length ? ` (similar ids: ${near.join(', ')})` : '';
}

/** `answers[3] ("Euro").tier`, `tail[7] ("Vanuatu vatu|vatu")`. */
function describePath(raw: unknown, path: readonly PropertyKey[]): string {
  if (path.length === 0) return 'file';
  let at: unknown = raw;
  let out = '';
  for (const key of path) {
    at = at !== null && typeof at === 'object' ? (at as Record<PropertyKey, unknown>)[key] : undefined;
    if (typeof key === 'number') {
      out += `[${key}]`;
      const name = at !== null && typeof at === 'object' ? (at as { display?: unknown }).display : at;
      if (typeof name === 'string') out += ` (${q(name.length > 50 ? `${name.slice(0, 50)}…` : name)})`;
    } else {
      out += `${out ? '.' : ''}${String(key)}`;
    }
  }
  return out;
}

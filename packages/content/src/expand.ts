import { type AnswerData, DEFAULT_TIER, type PromptData, type PromptFile, slugify } from '@quantillion/shared';
import { PEOPLE_PROMPTS } from './plan';
import { openSurnames } from './surnames';

/** "Display|alias|alias" -> an answer at the default tier. */
export function expandTailEntry(entry: string): AnswerData {
  const [display = '', ...aliases] = entry.split('|').map((part) => part.trim());
  return { id: slugify(display), display, aliases, tier: DEFAULT_TIER };
}

/** Authored prompt file -> the form the engine uses. Authoring-only fields (target, sources, notes) are dropped. */
export function expandPrompt(file: PromptFile): PromptData {
  const head = file.answers.map((a): AnswerData => {
    const display = a.display.trim();
    return {
      id: a.id ?? slugify(display),
      display,
      aliases: a.aliases.map((alias) => alias.trim()),
      tier: a.tier ?? DEFAULT_TIER,
      ...(a.fact !== undefined && { fact: a.fact }),
      ...(a.noFuzzy && { noFuzzy: true }),
    };
  });
  const people = PEOPLE_PROMPTS.has(file.id);
  const answers = [...head, ...file.tail.map(expandTailEntry)];
  const ambiguous = file.ambiguous.map((e) => ({ text: e.text, answers: [...e.answers] }));
  return {
    id: file.id,
    slot: file.slot as PromptData['slot'],
    text: file.text,
    label: file.label,
    category: file.category,
    scope: file.scope,
    asOf: file.asOf,
    difficulty: file.difficulty,
    strip: { prefix: [...file.strip.prefix, ...(people ? ['{title}'] : [])], suffix: [...file.strip.suffix] },
    answers,
    ambiguous: people ? [...ambiguous, ...openSurnames(answers, ambiguous)] : ambiguous,
  };
}

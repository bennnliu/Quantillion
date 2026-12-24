/** Proves that a reply carries nothing about unresolved prompts beyond what the contract allows. */
import type { PromptData, PromptPublic, RunSnapshot } from '@quantillion/shared';
import { expect } from 'vitest';
import type { Reply, World } from './harness';

const PUBLIC_KEYS = ['asOf', 'category', 'difficulty', 'id', 'label', 'scope', 'text'];

/** Fixed vocabulary and generated ids. Any other string in a reply is compared with the answers. */
const KNOWN: Record<string, RegExp> = {
  runId: /^(d-\d{4}-\d\d-\d\d|p-[\w-]{22})$/,
  id: /^[\w-]{22}$/,
  dayId: /^\d{4}-\d\d-\d\d$/,
  mode: /^(daily|practice)$/,
  phase: /^(idle|countdown|answering|finished)$/,
  status: /^(pending|open|done|unknown|close|suggest|ambiguous|locked)$/,
  version: /^test$/,
  code: /^[A-Z_]+$/,
  message:
    /^(Round \d (is not open|cannot be started now|has not been started)|Finish the sheet to see every answer|Practice opens when today's sheet is finished|Invalid request.*)\.$/,
};

export function expectNoLeak(world: World, reply: Reply, open: PromptData, allowed: string[]): void {
  const copy = structuredClone(reply.body) as Record<string, unknown>;
  for (const holder of [copy, copy.run, copy.daily, copy.practice]) {
    const rounds = (holder as RunSnapshot | null | undefined)?.rounds;
    if (!Array.isArray(rounds)) continue;
    for (const round of rounds) {
      if (round.status === 'pending')
        expect(round).toEqual({ index: round.index, status: 'pending', prompt: null, result: null });
      if (round.status === 'open') expect(round.result).toBeNull();
      if (round.prompt) expectPublic(world, round.prompt);
      round.prompt = null;
      // Resolved rounds may show their own answer.
      round.result = null;
    }
  }

  const words = (text: string) =>
    ` ${text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
      .trim()} `;
  const secrets = open.answers.flatMap((a) => [a.display, ...a.aliases, ...(a.fact ? [a.fact] : [])]).map(words);
  walk(copy, (key, value) => {
    expect(['aliases', 'answers', 'answerId', 'promptId', 'guestId', 'tally', 'fact']).not.toContain(key);
    if (typeof value !== 'string' || allowed.includes(value)) return;
    const known = KNOWN[key];
    if (known) expect(value).toMatch(known);
    else for (const secret of secrets) expect(words(value), `${key}: ${value}`).not.toContain(secret);
  });
}

function expectPublic(world: World, prompt: PromptPublic): void {
  const source = world.content.prompt(prompt.id)!;
  expect(Object.keys(prompt).sort()).toEqual(PUBLIC_KEYS);
  for (const key of PUBLIC_KEYS as (keyof PromptPublic)[]) expect(prompt[key]).toEqual(source[key]);
}

function walk(value: unknown, visit: (key: string, value: unknown) => void, key = ''): void {
  if (Array.isArray(value)) for (const item of value) walk(item, visit, key);
  else if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      visit(k, v);
      walk(v, visit, k);
    }
  } else visit(key, value);
}

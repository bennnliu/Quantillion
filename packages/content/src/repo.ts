import { buildIndex, type PromptIndex } from '@quantillion/engine';
import type { ContentBundle } from '@quantillion/shared';
import { pickPractice } from './practice';
import type { ContentRepo } from './types';

export function createContentRepo(bundle: ContentBundle): ContentRepo {
  const prompts = new Map(bundle.prompts.map((p) => [p.id, p]));
  const indexes = new Map<string, PromptIndex>();
  const slots = [1, 2, 3, 4, 5, 6, 7].map((slot) => bundle.prompts.filter((p) => p.slot === slot).map((p) => p.id));
  const empty = slots.findIndex((ids) => ids.length === 0);
  if (empty !== -1) throw new Error(`Content bundle has no prompt for slot ${empty + 1}.`);
  if (bundle.schedule.length === 0) throw new Error('Content bundle has an empty schedule.');
  const missing = bundle.schedule.flat().find((id) => !prompts.has(id));
  if (missing !== undefined) throw new Error(`Content bundle schedules "${missing}", which it does not contain.`);

  return {
    version: bundle.version,
    prompt: (id) => prompts.get(id),
    index(id) {
      let index = indexes.get(id);
      const prompt = prompts.get(id);
      if (!index && prompt) {
        index = buildIndex(prompt, { neighbours: false }).index;
        indexes.set(id, index);
      }
      return index;
    },
    dailyPromptIds(sheetNo) {
      if (!Number.isInteger(sheetNo) || sheetNo < 1) throw new RangeError(`Invalid sheet number ${sheetNo}.`);
      return [...bundle.schedule[(sheetNo - 1) % bundle.schedule.length]!];
    },
    practicePromptIds: (avoid, random) => pickPractice(slots, bundle.conflicts, avoid, random),
    all: () => [...bundle.prompts],
  };
}

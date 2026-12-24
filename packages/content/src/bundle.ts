import { type ContentBundle, hash8, type PromptData } from '@quantillion/shared';

export function makeBundle(prompts: PromptData[], schedule: string[][], conflicts: [string, string][]): ContentBundle {
  const body = { prompts, schedule, conflicts };
  return { version: hash8(JSON.stringify(body)), ...body };
}

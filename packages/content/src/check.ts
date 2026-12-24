// Node only: validation of files on disk, shared by the CLIs and the tests.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { contentRoot, isFixtureId, listIds, promptPath, readJson } from './load';
import { PROMPT_PLAN, plannedPrompt } from './plan';
import { countTiers, type ContentIssue, type PromptReport, validatePrompt } from './validate';
import { validateConflicts, validateSchedule } from './schedule';

export function checkPromptFile(id: string, root = contentRoot()): PromptReport {
  const path = promptPath(id, root);
  const fail = (code: string, message: string): PromptReport => ({
    id,
    prompt: null,
    counts: countTiers([]),
    issues: [{ level: 'error', code, message }],
  });
  if (!existsSync(path)) {
    const known = isFixtureId(id) || plannedPrompt(id);
    return fail(
      'NO_FILE',
      known
        ? `${path} does not exist.`
        : `"${id}" is not a planned prompt id. Ids: ${PROMPT_PLAN.map((p) => p.id).join(', ')}.`,
    );
  }
  let raw: unknown;
  try {
    raw = readJson(path);
  } catch (e) {
    return fail('JSON', `${path} is not valid JSON: ${(e as Error).message}`);
  }
  return validatePrompt(id, raw, { fixture: isFixtureId(id) });
}

export interface SheetFiles {
  schedule: string[][];
  conflicts: [string, string][];
  issues: ContentIssue[];
}

/** conflicts.json and schedule.json, checked against the planned prompts. */
export function checkSheetFiles(root = contentRoot()): SheetFiles {
  const issues: ContentIssue[] = [];
  const read = (name: string): unknown => {
    try {
      return readJson(join(root, name));
    } catch (e) {
      issues.push({ level: 'error', code: 'JSON', message: `${name}: ${(e as Error).message}` });
      return [];
    }
  };
  const conflicts = validateConflicts(read('conflicts.json'));
  const schedule = validateSchedule(read('schedule.json'), conflicts.conflicts);
  issues.push(...conflicts.issues, ...schedule.issues);
  return { schedule: schedule.schedule, conflicts: conflicts.conflicts, issues };
}

/** Every planned prompt, plus any file that is not in the plan (reported as an error). */
export function allPromptIds(root = contentRoot()): string[] {
  return [...new Set([...PROMPT_PLAN.map((p) => p.id), ...listIds('prompts', root)])];
}

// Placeholder owned by task E1: replace with the implementation, keeping these signatures.
import type { PromptData } from '@quantillion/shared';
import type { IndexIssue, MatchOutcome, PromptIndex } from './types';

export * from './types';

export function tokenize(text: string): string[] {
  throw new Error('tokenize: not implemented (task E1)');
}

export function normalize(text: string): string {
  throw new Error('normalize: not implemented (task E1)');
}

export function candidateKeys(text: string, strip: PromptIndex['strip']): string[] {
  throw new Error('candidateKeys: not implemented (task E1)');
}

export function editDistance(a: string, b: string, max: number): number {
  throw new Error('editDistance: not implemented (task E1)');
}

export function buildIndex(prompt: PromptData): { index: PromptIndex; issues: IndexIssue[] } {
  throw new Error('buildIndex: not implemented (task E1)');
}

export function matchAnswer(index: PromptIndex, text: string, opts: { allowFuzzy: boolean }): MatchOutcome {
  throw new Error('matchAnswer: not implemented (task E1)');
}

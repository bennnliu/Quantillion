import type { PromptData } from '@quantillion/shared';
import type { PromptIndex } from '@quantillion/engine';

export interface ContentRepo {
  version: string;
  prompt(id: string): PromptData | undefined;
  index(id: string): PromptIndex | undefined;
  /** The 7 prompt ids (slot order) of a sheet number. */
  dailyPromptIds(sheetNo: number): string[];
  /** 7 prompt ids, one per slot, no conflicts, avoiding `avoid` where a slot still has a choice. */
  practicePromptIds(avoid: ReadonlySet<string>, random: () => number): string[];
  all(): PromptData[];
}

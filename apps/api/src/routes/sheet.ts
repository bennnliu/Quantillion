import {
  type PromptData,
  type PromptTallies,
  type RunRecord,
  type ScoringTierId,
  type SheetAnswer,
  type SheetResponse,
  TIERS,
} from '@quantillion/shared';

/** Every answer of a prompt. Only for a finished run. Aliases stay on the server. */
export function buildSheet(
  run: RunRecord,
  index: number,
  prompt: PromptData,
  tallies: PromptTallies | null,
  now: number,
): SheetResponse {
  const round = run.rounds[index]!;
  const yours = round.result?.answerId ?? null;
  // The cached figures may not include this player's own daily answer yet.
  const own = run.mode === 'daily' ? yours : null;
  const countOf = (id: string): number => {
    const count = tallies && Object.hasOwn(tallies.counts, id) ? tallies.counts[id]! : 0;
    return id === own ? Math.max(count, 1) : count;
  };
  const tierCounts: Record<ScoringTierId, number> = {
    consensus: 0,
    crowded: 0,
    offindex: 0,
    edge: 0,
    darkpool: 0,
    fattail: 0,
  };
  const collator = new Intl.Collator('en');
  const answers = [...prompt.answers]
    .sort((a, b) => TIERS[b.tier].order - TIERS[a.tier].order || collator.compare(a.display, b.display))
    .map((a): SheetAnswer => {
      tierCounts[a.tier] += 1;
      return {
        display: a.display,
        tier: a.tier,
        profit: TIERS[a.tier].profit,
        ...(a.tier === 'fattail' && a.fact !== undefined && { fact: a.fact }),
        ...(tallies && { count: countOf(a.id) }),
        ...(a.id === yours && { yours: true }),
      };
    });
  return {
    index,
    // The text the player saw. A finished run has started every round.
    prompt: round.prompt!,
    answers,
    tierCounts,
    total: tallies && (own === null ? tallies.total : Math.max(tallies.total, countOf(own))),
    serverNow: now,
  };
}

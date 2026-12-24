import { formatMoney, rankFor, type RunSnapshot, TIERS } from '@quantillion/shared';

/** The text COPY RESULT puts on the clipboard. It names no answers. Pass origin null in the standalone build. */
export function shareText(run: RunSnapshot, origin: string | null): string {
  const title = run.mode === 'daily' ? `QUANTILLION No. ${run.sheetNo ?? 1}` : 'QUANTILLION practice sheet';
  const glyphs = run.rounds.map((r) => TIERS[r.result?.tier ?? 'none'].glyph).join('');
  const lines = [title, `${formatMoney(run.total)} profit · ${rankFor(run.total).name}`, glyphs];
  if (origin) lines.push(origin);
  return lines.join('\n');
}

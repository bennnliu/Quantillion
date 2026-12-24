import { TIERS, type TierId } from '@quantillion/shared';
import { TierGlyph } from '../../art';

/** Glyph and name together: colour is never the only cue. */
export function TierName({ tier, size = 24 }: { tier: TierId; size?: number }) {
  return (
    <span className="results-tier" style={{ color: TIERS[tier].ink }}>
      <TierGlyph tier={tier} size={size} />
      <span>{TIERS[tier].name}</span>
    </span>
  );
}

import { formatMoney, SCORING_TIER_IDS, TIERS } from '@quantillion/shared';
import { TierGlyph } from '../../art';
import './legend.css';

/** The six scoring tiers, cheapest first: silhouette, name and score together, so colour is never the only cue. */
export function TierLegend() {
  return (
    <ul className="q-legend" aria-label="Tiers, from most common answer to rarest">
      {SCORING_TIER_IDS.map((id) => (
        <li key={id} className="q-legend__item">
          <TierGlyph tier={id} size={32} />
          <span className="q-legend__name" style={{ color: TIERS[id].ink }}>
            {TIERS[id].name}
          </span>
          <span className="q-legend__profit">{formatMoney(TIERS[id].profit)}</span>
        </li>
      ))}
    </ul>
  );
}

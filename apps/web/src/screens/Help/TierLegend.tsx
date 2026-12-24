import { formatMoney, SCORING_TIER_IDS, TIERS } from '@quantillion/shared';
import { TierGlyph } from '../../art';
import './legend.css';

/** The names are market slang: these two words at the ends say which way the row runs. */
const ENDS: Partial<Record<string, string>> = { consensus: 'common', fattail: 'rare' };

/**
 * The six scoring tiers, cheapest first: silhouette, name and profit together, so colour is never the only cue.
 * `lines` lists them one below the other with what each says about an answer.
 */
export function TierLegend({ lines = false }: { lines?: boolean }) {
  return (
    <ul
      className={lines ? 'q-legend q-legend--lines' : 'q-legend'}
      aria-label="Tiers, from most common answer to rarest"
    >
      {SCORING_TIER_IDS.map((id) => (
        <li key={id} className="q-legend__item">
          <TierGlyph tier={id} size={32} />
          <span className="q-legend__name" style={{ color: TIERS[id].ink }}>
            {TIERS[id].name}
          </span>
          <span className="q-legend__profit">
            {formatMoney(TIERS[id].profit)}
            {ENDS[id] ? <b className="q-legend__end"> {ENDS[id]}</b> : null}
          </span>
          {lines ? <span className="q-legend__line">{TIERS[id].line}</span> : null}
        </li>
      ))}
    </ul>
  );
}

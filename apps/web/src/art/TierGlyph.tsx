import type { TierId } from '@quantillion/shared';
import type { TierGlyphProps } from './types';
import { INK, PIGMENT } from './tokens';

/** Silhouettes on a 32 x 32 grid, ground at y = 29. Heights follow the tiers but are not to scale. */
const BODY: Record<TierId, string> = {
  none: '',
  consensus: 'M4 22H26L29 20V27L26 29H4Z',
  crowded: 'M8 20H22L25 18V27L22 29H8Z',
  offindex: 'M8 14H22L25 12V27L22 29H8Z',
  edge: 'M11 9H19L21.5 7.4V13H23L24.5 12V23H26V28L24.5 29H6V24H9V14H11Z',
  darkpool: 'M12 5H19L21.5 3.4V11H23V23H26V28L24.5 29H6V24H9V12H12Z',
  fattail: 'M14 7H18V11H20V15H22V24H25V29H7V24H10V15H12V11H14Z',
};
const LINES: Record<TierId, string> = {
  none: 'M4.5 28.6H21.5L28 22.6H11Z',
  consensus: 'M2.5 20.5H27L30 18.5M2.5 22.4H27M9.5 22.5V29M15 22.5V29M20.5 22.5V29M26 22V29',
  crowded: 'M8 24.5H22M12.7 20V29M17.3 20V29M22 20V29',
  offindex: 'M8 18H22M8 21.6H22M8 25.2H22M12.7 14V29M17.3 14V29M22 14V29',
  edge: 'M9 17.5H20M9 21H20M6 26.4H22M11 11.6H19M15 9V24M20 14V24M19 9V14',
  darkpool: 'M9 15H20M9 18H20M9 21H20M12 8H19M6 26.4H22M14.5 5V24M20 12V24M19 5V11',
  fattail: 'M10 18H22M10 21H22M12 13H20M7 26.4H25M16 7V24',
};

export function TierGlyph({ tier, size, title }: TierGlyphProps) {
  const thin = Math.max(0.7, 32 / size) * 0.8;
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: labelled by aria-label, or hidden.
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
    >
      {BODY[tier] && (
        <path
          d={BODY[tier]}
          fill={PIGMENT[tier][1]}
          transform="translate(-.7 .5)"
          opacity={tier === 'consensus' || tier === 'crowded' ? 1 : 0.88}
        />
      )}
      {tier === 'fattail' && <path d="M12.6 15.6h2.6v2h-2.6zM16.8 11.6h2.2v2h-2.2zM17 18.6h3v2h-3z" fill="#FFC857" />}
      {BODY[tier] && <path d={BODY[tier]} stroke={INK} strokeWidth={thin * 1.4} />}
      <path
        d={LINES[tier]}
        stroke={INK}
        strokeWidth={thin * (tier === 'none' ? 1.1 : 0.8)}
        opacity={tier === 'none' ? 0.95 : 0.75}
      />
      {/* A struck-out plot. */}
      {tier === 'none' && <path d="M12 28L20.5 23.2M12.5 23.2L20 28" stroke={INK} strokeWidth={thin * 1.1} />}
      {tier === 'crowded' && (
        <path
          d="M8 20V6M15 20V6M22 20V6M6 8.5H24M6 14H24M8 20L15 14L22 20M8 14L15 8.5L22 14"
          stroke="#3F6E9E"
          strokeWidth={thin * 0.9}
        />
      )}
      {tier === 'darkpool' && (
        <path d="M10 20.6L19.6 13M10 23.6L19.6 16M12.6 10.6L18.6 6" stroke={INK} strokeWidth={thin * 0.7} />
      )}
      {tier === 'fattail' && <path d="M16 7V.8M14.6 5h2.8" stroke={INK} strokeWidth={thin * 1.3} />}
      <path d="M1.5 29.2H30.5" stroke={INK} strokeWidth={thin * 1.3} />
    </svg>
  );
}

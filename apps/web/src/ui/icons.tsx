/** Drawn glyphs: Plex Mono has no return arrow, and system fallbacks look different on every machine. */
const line = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'square',
  strokeLinejoin: 'miter',
} as const;

export function EnterIcon({ size = 14 }: { size?: number }) {
  return (
    <svg className="q-icon" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path {...line} d="M13.5 3v6.500H3M6.2 6 2.7 9.500l3.5 3.5" />
    </svg>
  );
}

export function NextIcon({ size = 16 }: { size?: number }) {
  return (
    <svg className="q-icon" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path {...line} d="M5.5 2.5 11 8l-5.5 5.500" />
    </svg>
  );
}

export function CheckIcon({ size = 14 }: { size?: number }) {
  return (
    <svg className="q-icon" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path {...line} d="m3 8.5 3.3 3.300L13 4.7" />
    </svg>
  );
}

export function SearchIcon({ size = 16 }: { size?: number }) {
  return (
    <svg className="q-icon" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle {...line} cx="7" cy="7" r="4.3" />
      <path {...line} d="m10.5 10.5 3.2 3.2" />
    </svg>
  );
}

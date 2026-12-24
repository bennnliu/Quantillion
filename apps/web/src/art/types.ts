import type { TierId } from '@quantillion/shared';

export type TowerState = 'empty' | 'active' | 'built';
export interface SkylineTower {
  /** 0..6 */
  index: number;
  state: TowerState;
  /** Set when built (includes 'none' for a vacant lot). */
  tier?: TierId;
  seed?: string;
  /** Canonical answer for the plot caption and alt text. */
  caption?: string;
}
export interface SkylineProps {
  towers: SkylineTower[];
  /** full: desktop and tablet. compact: phone. mini: phone with the keyboard open (48-64 px tall). */
  size: 'full' | 'compact' | 'mini';
  /** Index of the tower to build with the reveal animation, or null. */
  revealIndex: number | null;
  /** Changing this number finishes any running animation at once. */
  skipToken: number;
  onRevealDone?: (index: number) => void;
  /** Mean profit of resolved rounds: draws the dashed level line and its axis tag. null hides it. */
  average: number | null;
  /** Landing only: draws the specimen skyline with its stamp. */
  specimen?: { dayId: string } | null;
  /** Results: when this turns true the average line is drawn across the sheet once, left to right. */
  drawAverage?: boolean;
  /** Seed of the pencil plans on the open plots. Without one the open plots stay empty. */
  plans?: string | null;
  reducedMotion: boolean;
}
/** One tower at full detail (16 px per storey). Phone reveal and art lab. */
export interface TowerHeroProps {
  tier: TierId;
  seed: string;
  /** true: play the build animation once on mount. */
  animate: boolean;
  skipToken: number;
  onDone?: () => void;
  reducedMotion: boolean;
  /** The $1,000 datum is drawn at this height above the ground line. */
  heightPx: number;
}
/** Small tower icon (16-32 px) for legends, table rows and chips. Pure SVG, no canvas. */
export interface TierGlyphProps {
  tier: TierId;
  size: number;
  title?: string;
}
// export function Skyline(p: SkylineProps): JSX.Element
// export function TowerHero(p: TowerHeroProps): JSX.Element
// export function TierGlyph(p: TierGlyphProps): JSX.Element
// export function PaperSheet(p: { children: React.ReactNode }): JSX.Element   // paper colour, grid, grain, frame

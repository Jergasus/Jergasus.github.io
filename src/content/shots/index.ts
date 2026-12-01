import leTigreCakes from './le-tigre-cakes.json';
import los3Toboganes from './los-3-toboganes.json';

/*
 * The film shots of the featured cases (scripts/capture-shots.ts writes these
 * files): per size, the first screen's image and the rectangles of the pieces
 * the build flies in, as a share of the shot ([x0, y0, x1, y1], y down).
 */

import type { ShotPiece, ShotRect, ShotSize } from './pieces';

export { SHOT_PIECES, type ShotPiece, type ShotRect, type ShotSize } from './pieces';

export interface ShotData {
  width: number;
  height: number;
  image: string;
  slices: Record<ShotPiece, ShotRect>;
}

export const SHOTS = {
  'le-tigre-cakes': leTigreCakes as Record<ShotSize, ShotData>,
  'los-3-toboganes': los3Toboganes as Record<ShotSize, ShotData>,
} as const;

export type ShotSlug = keyof typeof SHOTS;

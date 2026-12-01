/*
 * The pieces of a featured site the film's build slices from its shots
 * (scripts/capture-shots.ts). No JSON here: the pure timeline imports it, and
 * so do the e2e specs.
 */

/** The pieces of a site the build slices, in their flying order. */
export const SHOT_PIECES = ['header', 'hero', 'text', 'btn1', 'btn2'] as const;
export type ShotPiece = (typeof SHOT_PIECES)[number];
/** A rectangle as a share of the shot: [x0, y0, x1, y1], y down. */
export type ShotRect = [number, number, number, number];
export type ShotSize = '390' | '1440';

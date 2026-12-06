export type Tier = 'full' | 'lite' | 'static';
/** A tier that runs the film's 3D scene. */
export type LiveTier = Exclude<Tier, 'static'>;

/** Picks the render tier. Never reads core count; only reduced motion, WebGL and memory. */
export function pickTier(env: { reducedMotion: boolean; webgl: boolean; deviceMemory: number | undefined }): Tier {
  if (env.reducedMotion || !env.webgl) return 'static';
  if (env.deviceMemory !== undefined && env.deviceMemory < 4) return 'lite';
  return 'full';
}

/**
 * Full: DPR up to 1.5 and antialiasing. Lite (`deviceMemory < 4`, or the runtime monitor's downgrade,
 * perfMonitor.ts): DPR 1, no antialiasing, and the ink world's lighter effects (FilmScene.tsx `filmState.lite`).
 */
export const TIER_SETTINGS: Record<LiveTier, { dpr: [number, number]; antialias: boolean }> = {
  full: { dpr: [1, 1.5], antialias: true },
  lite: { dpr: [1, 1], antialias: false },
};

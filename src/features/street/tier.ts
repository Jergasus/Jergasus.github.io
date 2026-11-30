export type Tier = 'full' | 'lite' | 'static';
/** A tier that runs the 3D street. */
export type LiveTier = Exclude<Tier, 'static'>;

/** Picks the render tier. Never reads core count; only reduced motion, WebGL and memory. */
export function pickTier(env: { reducedMotion: boolean; webgl: boolean; deviceMemory: number | undefined }): Tier {
  if (env.reducedMotion || !env.webgl) return 'static';
  if (env.deviceMemory !== undefined && env.deviceMemory < 4) return 'lite';
  return 'full';
}

export const TIER_SETTINGS: Record<
  LiveTier,
  { dpr: [number, number]; backgroundStalls: number; glowSprites: 'all' | 'near'; screens: 'video' | 'poster'; outline: boolean }
> = {
  full: { dpr: [1, 1.5], backgroundStalls: 10, glowSprites: 'all', screens: 'video', outline: true },
  lite: { dpr: [1, 1], backgroundStalls: 4, glowSprites: 'near', screens: 'poster', outline: true },
};

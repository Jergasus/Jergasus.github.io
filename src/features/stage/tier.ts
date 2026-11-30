export type Tier = 'full' | 'lite' | 'static';
/** A tier that runs the 3D stage. */
export type LiveTier = Exclude<Tier, 'static'>;

/** Picks the render tier. Never reads core count; only reduced motion, WebGL and memory. */
export function pickTier(env: { reducedMotion: boolean; webgl: boolean; deviceMemory: number | undefined }): Tier {
  if (env.reducedMotion || !env.webgl) return 'static';
  if (env.deviceMemory !== undefined && env.deviceMemory < 4) return 'lite';
  return 'full';
}

export const TIER_SETTINGS: Record<
  LiveTier,
  {
    dpr: [number, number];
    screens: 'video' | 'poster';
  }
> = {
  full: { dpr: [1, 1.5], screens: 'video' },
  lite: { dpr: [1, 1], screens: 'poster' },
};

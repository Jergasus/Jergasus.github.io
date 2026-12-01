export type Tier = 'full' | 'lite' | 'static';
/** A tier that runs the 3D stage. */
export type LiveTier = Exclude<Tier, 'static'>;

/** Picks the render tier. Never reads core count; only reduced motion, WebGL and memory. */
export function pickTier(env: { reducedMotion: boolean; webgl: boolean; deviceMemory: number | undefined }): Tier {
  if (env.reducedMotion || !env.webgl) return 'static';
  if (env.deviceMemory !== undefined && env.deviceMemory < 4) return 'lite';
  return 'full';
}

/**
 * Full: DPR up to 1.5, antialiasing, clips in the window and a fake bloom
 * (soft extra glow sprites, desktop pointers only; never post-processing).
 * Lite (`deviceMemory < 4`): the same baked scene at DPR 1 with the simpler glow.
 */
export const TIER_SETTINGS: Record<
  LiveTier,
  {
    dpr: [number, number];
    antialias: boolean;
    bloom: boolean;
    screens: 'video' | 'poster';
  }
> = {
  full: { dpr: [1, 1.5], antialias: true, bloom: true, screens: 'video' },
  lite: { dpr: [1, 1], antialias: false, bloom: false, screens: 'poster' },
};

import { pickTier, type Tier } from './tier';

/** WebGL probe on a throwaway canvas; its context is released straight away. */
export function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

/** Never reads hardwareConcurrency (iOS always reports 2): reduced motion, WebGL and memory only. */
export function detectTier(): Tier {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return pickTier({ reducedMotion, webgl: reducedMotion ? false : hasWebGL(), deviceMemory });
}

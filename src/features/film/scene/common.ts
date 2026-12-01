import { Color } from 'three';

/** Ends a hand-written fragment shader: linear → the output colour space. */
export const COLORSPACE = '#include <colorspace_fragment>';

/**
 * The window's warm light, linear: the dive's flash and the glass turning
 * into light share it, so the flash reads as light from the window, never as a
 * blank white frame (spec §8).
 */
export const WARM_LINEAR = new Color(1.0, 0.62, 0.32);

/** Everything a scene part created and must dispose. */
export type Owned = { dispose: () => void }[];

export function own<T extends { dispose: () => void }>(list: Owned, item: T): T {
  list.push(item);
  return item;
}

/** A small seeded generator (mulberry32): the dust lands in the same places on every visit. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

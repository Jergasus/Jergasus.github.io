/**
 * mulberry32: a small seeded PRNG returning floats in [0, 1). The street uses
 * it wherever it scatters things (stars, fireflies, the crowd), so every load
 * looks the same and nothing calls Math.random in render.
 */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

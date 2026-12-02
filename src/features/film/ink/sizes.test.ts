import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { INK_FILES, INK_SIZES, loadShare } from './sizes';

// The scroll unrolls with the ink world's BYTES (review 4d, M5): world.pk.glb is most of them, so counting
// files would hold the scroll near a quarter and then jump.
describe('the ink world\'s load share', () => {
  it('knows each file\'s size as shipped (scripts/ink-assets.mjs writes them)', () => {
    for (const f of INK_FILES) expect(INK_SIZES[f], f).toBe(statSync(resolve(process.cwd(), 'public/film/ink', f)).size);
  });

  it('is the share of the bytes in, by size: the world\'s half is far more than a quarter', () => {
    expect(loadShare({})).toBe(0);
    expect(loadShare({ 'data.json': INK_SIZES['data.json'] })).toBeLessThan(0.15);
    expect(loadShare({ 'world.pk.glb': INK_SIZES['world.pk.glb'] / 2 })).toBeGreaterThan(0.35);
    expect(loadShare(Object.fromEntries(INK_FILES.map((f) => [f, INK_SIZES[f]])))).toBe(1);
  });

  it('never counts more than a file (a gzipped length, a late progress event) and stays within 0..1', () => {
    const all = Object.fromEntries(INK_FILES.map((f) => [f, INK_SIZES[f] * 3]));
    expect(loadShare(all)).toBe(1);
    expect(loadShare({ 'world.pk.glb': -5 })).toBe(0);
  });
});

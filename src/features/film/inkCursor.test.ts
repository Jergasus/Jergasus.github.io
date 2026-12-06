import { describe, expect, it } from 'vitest';
import { DRY, wetDabs, wetness } from './inkCursor';

describe('the ink trail dries', () => {
  it('wet when laid, less and less, dry after DRY seconds', () => {
    expect(wetness(0)).toBe(1);
    expect(wetness(DRY / 2)).toBeGreaterThan(wetness(DRY * 0.8));
    expect(wetness(DRY)).toBe(0);
    expect(DRY).toBeCloseTo(1.4, 5); // Task 5f: the brush's ink dries in ~1.4 s (inkStroke.ts)
  });
  it('keeps only the dabs still wet', () => {
    const dabs = [0, 0.5, 1, 1.5].map((t) => ({ x: 0, y: 0, t, r: 4 }));
    expect(wetDabs(dabs, 2).map((d) => d.t)).toEqual([1, 1.5]);
    expect(wetDabs(dabs, 3)).toEqual([]);
  });
});

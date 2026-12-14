import { describe, expect, it } from 'vitest';
import { insidePolygon } from './pond';

describe('insidePolygon', () => {
  const square = [0, 0, 10, 0, 10, 10, 0, 10];
  // a "C": the notch (4..10 x, 4..6 y) is outside
  const c = [0, 0, 10, 0, 10, 4, 4, 4, 4, 6, 10, 6, 10, 10, 0, 10];
  it('a convex outline: inside and outside', () => {
    expect(insidePolygon(5, 5, square)).toBe(true);
    expect(insidePolygon(11, 5, square)).toBe(false);
    expect(insidePolygon(-0.1, 5, square)).toBe(false);
  });
  it('a concave outline: its notch is outside', () => {
    expect(insidePolygon(2, 5, c)).toBe(true);
    expect(insidePolygon(7, 5, c)).toBe(false);
    expect(insidePolygon(7, 8, c)).toBe(true);
  });
  it('degenerate and edge cases: too few points is nothing; a point on a vertex row is counted once', () => {
    expect(insidePolygon(1, 1, [0, 0, 5, 5])).toBe(false);
    expect(insidePolygon(5, 0.0001, square)).toBe(true);
    expect(insidePolygon(5, 10.0001, square)).toBe(false);
  });
});

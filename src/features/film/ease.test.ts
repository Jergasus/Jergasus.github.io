import { describe, expect, it } from 'vitest';
import { cubicBezier } from './ease';

describe('cubicBezier: CSS easing curves as functions', () => {
  it('matches CSS: linear, ease and the ends', () => {
    const linear = cubicBezier(0, 0, 1, 1);
    for (const x of [0, 0.1, 0.5, 0.9, 1]) expect(linear(x)).toBeCloseTo(x, 6);
    const ease = cubicBezier(0.25, 0.1, 0.25, 1);
    expect(ease(0.5)).toBeCloseTo(0.8024, 3);
    expect(ease(-1)).toBe(0);
    expect(ease(2)).toBe(1);
  });
  it('stays monotone on a curve with a flat start (bisection where Newton stalls)', () => {
    const f = cubicBezier(0.55, 0, 0.75, 0.2);
    let prev = 0;
    for (let x = 0; x <= 1; x += 0.01) {
      const y = f(x);
      expect(y).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = y;
    }
  });
});

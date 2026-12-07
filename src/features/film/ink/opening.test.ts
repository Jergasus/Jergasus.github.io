import { describe, expect, it } from 'vitest';
import { INK_IN_S, pushEase, unrollStep } from './opening';

/*
 * The opening is the loader (spec §8i): the hanging scroll unrolls only as the world loads, never ahead of
 * it; once the world is in it finishes at once (no artificial minimum); under reduced motion it starts open.
 */
const run = (frames: number, state: { load: number; painted: boolean; reduced: boolean }, open = 0) => {
  for (let i = 0; i < frames; i++) open = unrollStep(open, { ...state, dt: 1 / 60 });
  return open;
};

describe('the opening unrolls with the load', () => {
  it('never runs ahead of the load: with nothing in it shows only its top, and stops short until the painting is in', () => {
    expect(run(600, { load: 0, painted: false, reduced: false })).toBeLessThanOrEqual(0.1 + 1e-9);
    expect(run(600, { load: 0.5, painted: false, reduced: false })).toBeLessThanOrEqual(0.1 + 0.82 * 0.5 + 1e-9);
    expect(run(600, { load: 1, painted: false, reduced: false })).toBeLessThanOrEqual(0.92);
  });

  it('opens fully within a second of the world being in, whatever it had reached', () => {
    for (const from of [0, 0.4, 0.92]) expect(run(60, { load: 1, painted: true, reduced: false }, from), `from ${from}`).toBe(1);
    expect(INK_IN_S).toBeLessThanOrEqual(1);
  });

  it('starts already open under reduced motion', () => {
    expect(unrollStep(0, { load: 0, painted: false, reduced: true, dt: 0 })).toBe(1);
  });
});

// Task 6c, motion audit 6: the push into the painting ended at rest (a smoothstep): it now ends still growing, at the
// rate the climb starts with, so the hand-over keeps moving.
describe('the push into the painting', () => {
  it('starts at rest, ends with the slope asked for, and only ever goes on', () => {
    for (const end of [0, 0.39, 0.97, 2]) {
      const h = 1e-4;
      expect(pushEase(0, end)).toBe(0);
      expect(pushEase(1, end)).toBeCloseTo(1, 9);
      expect((pushEase(h, end) - pushEase(0, end)) / h).toBeLessThan(0.01);
      expect((pushEase(1, end) - pushEase(1 - h, end)) / h).toBeCloseTo(end, 2);
      for (let p = 0.01; p <= 1; p += 0.01) expect(pushEase(p, end)).toBeGreaterThanOrEqual(pushEase(p - 0.01, end));
    }
    // a smoothstep with no slope asked for (and nonsense is no slope)
    expect(pushEase(0.3, 0)).toBeCloseTo(0.3 * 0.3 * (3 - 0.6), 9);
    expect(pushEase(0.3, NaN)).toBe(pushEase(0.3, 0));
  });
});

import { describe, expect, it } from 'vitest';
import { INK_IN_S, unrollStep } from './opening';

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

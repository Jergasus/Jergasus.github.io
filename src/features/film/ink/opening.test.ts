import { describe, expect, it } from 'vitest';
import { INK_IN_S, pushEase, unrollStep } from './opening';

/*
 * The opening is the loader (spec §8i): the hanging scroll unrolls only as the world loads, never ahead of
 * it; once the world is in it finishes at once (no artificial minimum); under reduced motion it starts open.
 */
const run = (frames: number, state: { load: number; painted: boolean; reduced: boolean }, open = 0) => {
  const s = { x: open, v: 0 };
  for (let i = 0; i < frames; i++) unrollStep(s, { ...state, dt: 1 / 60 });
  return s.x;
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
    expect(unrollStep({ x: 0, v: 0 }, { load: 0, painted: false, reduced: true, dt: 0 })).toBe(1);
  });

  // Task 6c, motion audit 15: each file loaded was a step in the goal, and the first-order lag jumped to full speed
  // there: the scroll unrolled in surges. On a spring its speed builds up and never steps.
  it('unrolls without surges as files come in: its speed never steps', () => {
    const s = { x: 0.1, v: 0 };
    let prev = 0;
    let worst = 0;
    for (let i = 1; i <= 240; i++) {
      const load = Math.min(1, Math.floor(i / 20) / 10); // a file every 20 frames
      const x0 = s.x;
      unrollStep(s, { load, painted: false, reduced: false, dt: 1 / 60 });
      const v = (s.x - x0) * 60;
      worst = Math.max(worst, Math.abs(v - prev));
      prev = v;
    }
    // per frame, the speed changes by under a tenth of a unit per second (the lag's step was ~0.25)
    expect(worst).toBeLessThan(0.1);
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

// Task 6d, item 16 (final review): a throw while painting the scroll must not leave the renderer drawing into the
// painting's target, or the world's shared uniforms changed.
describe('painting the scroll', () => {
  it('restores the render target and the shared uniforms when a draw throws', async () => {
    const { Opening } = await import('./opening');
    const { shared } = await import('./materials');
    const { PerspectiveCamera, Scene } = await import('three');
    const targets: unknown[] = [];
    const gl = { FRAMEBUFFER: 1, FRAMEBUFFER_COMPLETE: 2, NO_ERROR: 0, checkFramebufferStatus: () => 2, getError: () => 0 };
    const renderer = {
      setRenderTarget: (t: unknown) => targets.push(t),
      render: () => {
        throw new Error('a lost context mid-draw');
      },
      getContext: () => gl,
      getPixelRatio: () => 1,
    };
    const opening = new Opening(renderer as never, { width: 4, height: 4 } as never, { reduced: false, view: () => ({ width: 390, height: 844 }) as never });
    const before = { res: shared.uRes.value.clone(), pp: shared.uPaperPx.value, rr: shared.uRevealR.value };
    await expect(opening.paint(new Scene(), new PerspectiveCamera(), 0.5)).rejects.toThrow('a lost context mid-draw');
    expect(targets.at(-1)).toBeNull();
    expect(shared.uRes.value.equals(before.res)).toBe(true);
    expect(shared.uPaperPx.value).toBe(before.pp);
    expect(shared.uRevealR.value).toBe(before.rr);
  });
});

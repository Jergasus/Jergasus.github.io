import { describe, expect, it } from 'vitest';
import { damp, dampSpring, filmProgress, scrollForProgress } from './progress';

describe('filmProgress', () => {
  const vh = 800;
  const height = 14 * vh;

  it('is 0 with the film top at the top of the view and 1 at its end', () => {
    expect(filmProgress({ top: 0, height }, vh)).toBe(0);
    expect(filmProgress({ top: -(height - vh), height }, vh)).toBe(1);
    expect(filmProgress({ top: -(height - vh) / 2, height }, vh)).toBeCloseTo(0.5, 12);
  });

  it('clamps before and after the film', () => {
    expect(filmProgress({ top: 300, height }, vh)).toBe(0);
    expect(filmProgress({ top: -height * 2, height }, vh)).toBe(1);
  });

  it('is 0 for a film no taller than the view', () => {
    expect(filmProgress({ top: -10, height: vh }, vh)).toBe(0);
  });

  it('inverts to the scroll position of a progress', () => {
    const top = 120;
    for (const p of [0, 0.25, 0.5, 1]) {
      const y = scrollForProgress(p, top, height, vh);
      expect(filmProgress({ top: top - y, height }, vh)).toBeCloseTo(p, 12);
    }
  });
});

describe('damp', () => {
  it('moves toward the target, frame-rate independent', () => {
    const one = damp(0, 1, 4, 1 / 30);
    const two = damp(damp(0, 1, 4, 1 / 60), 1, 4, 1 / 60);
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThan(1);
    expect(two).toBeCloseTo(one, 12);
  });

  it('stays put with no time and lands exactly once it is close', () => {
    expect(damp(0.3, 1, 4, 0)).toBe(0.3);
    expect(damp(0.999999, 1, 4, 1 / 60)).toBe(1);
    let p = 1;
    for (let i = 0; i < 600; i++) p = damp(p, 0, 4.2, 1 / 60);
    expect(p).toBe(0);
  });
});

// Task 6c, motion audit 2: the film's p (and a story's q) follow the scroll with a critically damped spring, not a
// first-order lag: a notched wheel no longer surges per notch, a jump no longer starts at full speed.
describe('dampSpring', () => {
  const OMEGA = 8.4;
  /** Follows a target over time at a frame rate; returns the value at each frame. */
  const follow = (target: (t: number) => number, hz: number, seconds: number) => {
    const s = { x: target(0), v: 0 };
    const out: number[] = [];
    for (let i = 1; i <= hz * seconds; i++) out.push(dampSpring(s, target(i / hz), OMEGA, 1 / hz));
    return out;
  };

  it('is frame-rate independent: the same place at 30, 60 and 120 Hz', () => {
    const jump = (t: number) => (t > 0 ? 900 : 0);
    const at = (hz: number) => follow(jump, hz, 0.4)[hz * 0.4 - 1];
    expect(at(30)).toBeCloseTo(at(120), 6);
    expect(at(60)).toBeCloseTo(at(120), 6);
  });

  it('starts a jump gently (no full-speed first frame) and reaches 95% sooner than the old lag', () => {
    const steps = follow((t) => (t > 0 ? 900 : 0), 60, 1.2);
    const first = steps[0];
    expect(first).toBeLessThan(15); // the lag's first frame moved 61 px
    expect(steps[1] - steps[0]).toBeGreaterThan(first);
    const t95 = (steps.findIndex((x) => x >= 0.95 * 900) + 1) / 60;
    expect(t95).toBeLessThan(0.6); // 717 ms with the lag
    // never past the target
    expect(Math.max(...steps)).toBeLessThanOrEqual(900);
  });

  it('smooths a notched wheel: the speed ripples under 10% (33% with the lag)', () => {
    // 100 px every 100 ms
    const steps = follow((t) => 100 * Math.floor(t * 10 + 1e-9), 60, 3);
    const v = steps.slice(1).map((x, i) => (x - steps[i]) * 60).slice(120);
    const ripple = (Math.max(...v) - Math.min(...v)) / ((Math.max(...v) + Math.min(...v)) / 2);
    expect(ripple).toBeLessThan(0.1);
  });

  it('keeps the same steady lag as the old follower (~238 ms) on a steady scroll', () => {
    const steps = follow((t) => 1000 * t, 120, 3);
    const lag = (3 * 1000 - steps[steps.length - 1]) / 1000;
    expect(lag).toBeCloseTo(2 / OMEGA, 2);
    expect(lag).toBeCloseTo(1 / 4.2, 1);
  });

  it('never goes past the furthest target it was given (a scroll that turns back)', () => {
    const there = (t: number) => (t < 0.3 ? 1000 * t : 300 - 1000 * (t - 0.3));
    expect(Math.max(...follow(there, 60, 1.5))).toBeLessThanOrEqual(300);
  });

  it('lands exactly on its target and stops', () => {
    const s = { x: 0, v: 0 };
    for (let i = 0; i < 600; i++) dampSpring(s, 1, OMEGA, 1 / 60);
    expect(s).toEqual({ x: 1, v: 0 });
  });
});

describe('the gap between two seen frames (Task 6d, item 18)', () => {
  it('is the scene clock\'s step, never more than the frame clamp, never negative; the first is the frame\'s', async () => {
    const { MAX_SEEN_DT, seenGap } = await import('./progress');
    expect(seenGap(1.016, 1, 1 / 60)).toBeCloseTo(0.016, 9);
    expect(seenGap(31, 1, 1 / 60)).toBe(MAX_SEEN_DT);
    expect(seenGap(1, 2, 1 / 60)).toBe(0);
    expect(seenGap(5, -1, 1 / 60)).toBe(1 / 60);
  });
});

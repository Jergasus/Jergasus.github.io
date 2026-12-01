import { describe, expect, it } from 'vitest';
import { damp, filmProgress, scrollForProgress } from './progress';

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

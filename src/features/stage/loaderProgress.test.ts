import { describe, expect, it } from 'vitest';
import { CREEP_MAX, creep, displayTarget, LETTER_STEPS, letterLevel, segmentProgress } from './loaderProgress';

describe('creep', () => {
  it('starts at 0 and never passes the ceiling', () => {
    expect(creep(0)).toBe(0);
    expect(creep(1)).toBeGreaterThan(0);
    expect(creep(1000)).toBeLessThanOrEqual(CREEP_MAX);
    expect(CREEP_MAX).toBeCloseTo(0.15, 6);
  });

  it('only ever grows', () => {
    expect(creep(2)).toBeGreaterThan(creep(1));
  });
});

describe('displayTarget', () => {
  it('shows the creep while nothing has loaded', () => {
    expect(displayTarget(0, 3)).toBe(creep(3));
  });

  it('follows the real progress once it passes the creep', () => {
    expect(displayTarget(0.6, 0.5)).toBe(0.6);
  });

  it('clamps to 0..1', () => {
    expect(displayTarget(2, 0)).toBe(1);
    expect(displayTarget(-1, 0)).toBe(0);
  });
});

describe('segmentProgress', () => {
  it('splits the path into equal consecutive segments', () => {
    expect(segmentProgress(0.5, 0, 4)).toBe(1);
    expect(segmentProgress(0.5, 2, 4)).toBe(0);
    expect(segmentProgress(0.125, 0, 4)).toBeCloseTo(0.5, 9);
    expect(segmentProgress(1, 3, 4)).toBe(1);
  });
});

describe('letterLevel', () => {
  it('keeps every letter dark at 0 and lit at 1', () => {
    for (let i = 0; i < 10; i++) {
      expect(letterLevel(0, i, 10)).toBe(0);
      expect(letterLevel(1, i, 10)).toBe(1);
    }
  });

  it('lights the letters in order, in proportion to the progress', () => {
    const lit = (p: number) => Array.from({ length: 10 }, (_, i) => letterLevel(p, i, 10)).filter((l) => l === 1).length;
    expect(lit(0.3)).toBe(3);
    expect(lit(0.65)).toBe(6);
    expect(letterLevel(0.5, 2, 10)).toBe(1);
    expect(letterLevel(0.5, 8, 10)).toBe(0);
  });

  it('warms a letter up in steps, never a smooth fade', () => {
    const seen = new Set<number>();
    for (let k = 0; k <= 100; k++) seen.add(letterLevel(0.3 + k * 0.001, 3, 10));
    expect([...seen].sort()).toEqual([...LETTER_STEPS].sort());
    expect(LETTER_STEPS.length).toBeGreaterThanOrEqual(3);
    expect(LETTER_STEPS[0]).toBe(0);
    expect(LETTER_STEPS[LETTER_STEPS.length - 1]).toBe(1);
  });
});

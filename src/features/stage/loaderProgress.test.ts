import { describe, expect, it } from 'vitest';
import { CREEP_MAX, creep, displayTarget, segmentProgress } from './loaderProgress';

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

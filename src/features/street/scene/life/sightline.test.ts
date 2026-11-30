import { describe, expect, it } from 'vitest';
import { STOP_ORDER, stalls } from '@/content/stalls';
import { screenCenter } from '../../inspect';
import { CAMERA_STOPS, stallPlacement } from '../../layout';
import { FRONTAGE, STAND } from './crowd-paths';
import { SIGHT, segmentDistanceXZ, sightFade } from './sightline';

describe('segmentDistanceXZ', () => {
  it('measures to the nearest point inside the segment', () => {
    expect(segmentDistanceXZ(1, 2, 0, 0, 0, 4)).toBeCloseTo(1, 9);
    expect(segmentDistanceXZ(-3, 1, 0, 0, 4, 0)).toBeCloseTo(Math.hypot(3, 1), 9);
  });

  it('clamps to the ends', () => {
    expect(segmentDistanceXZ(0, 7, 0, 0, 0, 4)).toBeCloseTo(3, 9);
    expect(segmentDistanceXZ(0, -2, 0, 0, 0, 4)).toBeCloseTo(2, 9);
  });

  it('is zero on the line and handles a degenerate segment', () => {
    expect(segmentDistanceXZ(1, 1, 0, 0, 2, 2)).toBeCloseTo(0, 9);
    expect(segmentDistanceXZ(3, 4, 0, 0, 0, 0)).toBeCloseTo(5, 9);
  });
});

describe('sightFade', () => {
  it('is gone inside the corridor, whole outside, smooth between', () => {
    expect(sightFade(0)).toBe(0);
    expect(sightFade(SIGHT.clear)).toBe(0);
    expect(sightFade(SIGHT.whole)).toBe(1);
    expect(sightFade(5)).toBe(1);
    const mid = sightFade((SIGHT.clear + SIGHT.whole) / 2);
    expect(mid).toBeGreaterThan(0.4);
    expect(mid).toBeLessThan(0.6);
  });
});

describe('stand spots', () => {
  it('are in front of the counter and out of the sight line to the screen, so stoppers stay whole', () => {
    for (const stall of stalls) {
      const [sx, , sz] = stallPlacement(stall.id).position;
      const camera = CAMERA_STOPS[STOP_ORDER.indexOf(stall.id)].position;
      const screen = screenCenter(stall.id);
      for (const dz of STAND[stall.side].spots) {
        expect(Math.abs(dz)).toBeLessThanOrEqual(FRONTAGE);
        const x = Math.sign(sx) * 2.4;
        const d = segmentDistanceXZ(x, sz + dz, camera[0], camera[2], screen[0], screen[2]);
        expect(d, `${stall.id} spot ${dz}`).toBeGreaterThanOrEqual(SIGHT.whole);
      }
    }
  });
});

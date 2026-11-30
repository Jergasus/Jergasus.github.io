import { describe, expect, it } from 'vitest';
import { STOP_ORDER } from '@/content/stalls';
import { nearestStop, poseAt, railT } from './rail';
import type { CameraStop } from './layout';

const VH = 800;
const at = (scroll: number, heights = [1000, 1000, 1000]) => {
  let top = 0;
  return heights.map((height) => {
    const r = { top: top - scroll, height };
    top += height;
    return r;
  });
};

describe('railT', () => {
  it('dwells exactly on an anchor while its middle band crosses the centre', () => {
    for (const s of [850, 1000, 1350]) expect(railT(at(s), VH)).toBe(1);
  });
  it('is linear between dwells', () => {
    expect(railT(at(600), VH)).toBeCloseTo(0.5, 2);
  });
  it('clamps above the first and below the last', () => {
    expect(railT(at(-500), VH)).toBe(0);
    expect(railT(at(5000), VH)).toBe(2);
  });
  it('ignores zero-height anchors and keeps original indices', () => {
    expect(railT(at(1000, [1000, 1000, 1000]).map((r, i) => (i === 1 ? { ...r, height: 0 } : r)), VH)).toBeCloseTo(0.8667, 3); // 0 -> 2 across hidden anchor 1
    const a = [{ top: -5000, height: 1000 }, { top: 0, height: 0 }, { top: 100, height: 1000 }];
    expect(railT(a, VH)).toBe(2); // centre 400 is inside anchor 2's band [350, 850]
    expect(railT([{ top: 0, height: 0 }, { top: 0, height: 1000 }], VH)).toBe(1);
  });
  it('returns 0 for no anchors', () => {
    expect(railT([], VH)).toBe(0);
  });
});

describe('poseAt', () => {
  const stops: CameraStop[] = [
    { id: 'entrance', position: [0, 0, 0], target: [0, 0, -10] },
    { id: 'le-tigre-cakes', position: [0, 2, -4], target: [-3, 2, -8] },
    { id: 'shrine', position: [0, 4, -8], target: [0, 4, -20] },
  ];
  it('equals the stop at integers', () => {
    expect(poseAt(1, stops)).toEqual({ position: stops[1].position, target: stops[1].target });
  });
  it('is the midpoint at 0.5', () => {
    expect(poseAt(0.5, stops).position).toEqual([0, 1, -2]);
  });
  it('clamps out-of-range t', () => {
    expect(poseAt(-1, stops).position).toEqual(stops[0].position);
    expect(poseAt(9, stops).position).toEqual(stops[2].position);
  });
});

describe('nearestStop', () => {
  it('rounds and clamps', () => {
    expect(nearestStop(1.4)).toBe(1);
    expect(nearestStop(1.6)).toBe(2);
    expect(nearestStop(-3)).toBe(0);
    expect(nearestStop(99)).toBe(STOP_ORDER.length - 1);
  });
});

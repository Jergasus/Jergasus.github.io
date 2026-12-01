import { describe, expect, it } from 'vitest';
import { SECTION_ORDER } from '@/content/showcase';
import { nearestStop, poseAt, writePose, type CameraStop } from './rail';


describe('poseAt', () => {
  const stops: CameraStop[] = [
    { id: 'hero', position: [0, 0, 0], target: [0, 0, -10] },
    { id: 'le-tigre-cakes', position: [0, 2, -4], target: [-3, 2, -8] },
    { id: 'contact', position: [0, 4, -8], target: [0, 4, -20] },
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
    expect(nearestStop(99)).toBe(SECTION_ORDER.length - 1);
  });
});

describe('writePose', () => {
  const stops: CameraStop[] = [
    { id: 'hero', position: [0, 0, 0], target: [0, 0, -10] },
    { id: 'le-tigre-cakes', position: [0, 2, -4], target: [-3, 2, -8] },
    { id: 'contact', position: [0, 4, -8], target: [0, 4, -20] },
  ];
  it('writes the same pose as poseAt into the object it is given (no allocation per frame)', () => {
    const out = { position: [0, 0, 0] as [number, number, number], target: [0, 0, 0] as [number, number, number] };
    const { position, target } = out;
    for (const t of [-1, 0, 0.3, 1, 1.75, 2, 9]) {
      expect(writePose(t, stops, out)).toBe(out);
      expect(out.position).toBe(position);
      expect(out.target).toBe(target);
      const expected = poseAt(t, stops);
      out.position.forEach((v, i) => expect(v).toBeCloseTo(expected.position[i], 10));
      out.target.forEach((v, i) => expect(v).toBeCloseTo(expected.target[i], 10));
    }
  });
});

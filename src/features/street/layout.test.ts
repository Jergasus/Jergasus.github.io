import { describe, expect, it } from 'vitest';
import { stalls } from '@/content/stalls';
import { CAMERA_STOPS, STREET, stallPlacement } from './layout';

const angleDeg = (from: number[], to: number[]) =>
  (Math.atan2(to[0] - from[0], -(to[2] - from[2])) * 180) / Math.PI; // + = toward +x

describe('stallPlacement', () => {
  it('puts stalls at x = ±halfWidth by side', () => {
    for (const s of stalls) {
      const x = stallPlacement(s.id).position[0];
      expect(x).toBe(s.side === 'left' ? -STREET.halfWidth : STREET.halfWidth);
    }
  });
  it('runs down -z in stall order', () => {
    const zs = stalls.map((s) => stallPlacement(s.id).position[2]);
    for (let i = 1; i < zs.length; i++) expect(zs[i]).toBeLessThan(zs[i - 1]);
  });
  it('faces the street centreline', () => {
    for (const s of stalls) {
      const r = stallPlacement(s.id).rotationY;
      // kit faces +X; rotating about Y by r maps +X to (cos r, -sin r) in (x, z)
      expect(Math.cos(r)).toBeCloseTo(s.side === 'left' ? 1 : -1, 5);
    }
  });
});

describe('CAMERA_STOPS', () => {
  it('has the same order as STOP_ORDER', () => {
    expect(CAMERA_STOPS.map((c) => c.id)).toEqual(['entrance', ...stalls.map((s) => s.id), 'shrine']);
  });
  it('sits on the centreline at eye height', () => {
    for (const c of CAMERA_STOPS) {
      expect(Math.abs(c.position[0])).toBeLessThanOrEqual(0.8);
      expect(c.position[1]).toBe(STREET.eyeHeight);
    }
  });
  it('angles 30° ± 5° toward the stall side', () => {
    for (const s of stalls) {
      const c = CAMERA_STOPS.find((x) => x.id === s.id)!;
      const a = angleDeg(c.position, c.target);
      expect(Math.abs(a)).toBeCloseTo(30, 1);
      expect(Math.abs(a)).toBeGreaterThan(25);
      expect(Math.abs(a)).toBeLessThan(35);
      expect(Math.sign(a)).toBe(s.side === 'left' ? -1 : 1);
    }
  });
  it('looks straight down the street at the entrance', () => {
    const c = CAMERA_STOPS[0];
    expect(Math.abs(angleDeg(c.position, c.target))).toBeLessThan(2);
  });
  it('puts the shrine past the last stall', () => {
    const last = stallPlacement(stalls[stalls.length - 1].id).position[2];
    const shrine = CAMERA_STOPS[CAMERA_STOPS.length - 1];
    expect(shrine.position[2]).toBeLessThan(last);
    expect(Math.abs(angleDeg(shrine.position, shrine.target))).toBeLessThan(2);
  });
});

import { describe, expect, it } from 'vitest';
import { koiAim } from './koi';

const pond = { cx: 0, cz: -3, ra: 4.5, rb: 3.5 };
const inside = (a: { x: number; z: number }) => (a.x / pond.ra) ** 2 + (a.z / pond.rb) ** 2 <= 0.56 ** 2;

describe('where the koi gather', () => {
  it('on the side of the lit stall, inside the pond, fully', () => {
    const a = koiAim(pond, { x: -10, z: -3 }, null);
    expect(a.w).toBe(1);
    expect(a.x).toBeLessThan(-1);
    expect(Math.abs(a.z)).toBeLessThan(0.1);
    expect(inside(a)).toBe(true);
  });
  it('the lit stall comes before the pointer', () => {
    expect(koiAim(pond, { x: 10, z: -3 }, { x: -2, z: -3 }).x).toBeGreaterThan(0);
  });
  it('under the cursor or finger over the pond, kept well inside its edge', () => {
    const a = koiAim(pond, null, { x: 1, z: -2.5 });
    expect(a.w).toBe(1);
    expect(a.x).toBeCloseTo(1, 5);
    expect(a.z).toBeCloseTo(0.5, 5);
    const edge = koiAim(pond, null, { x: 4.4, z: -3 });
    expect(inside(edge)).toBe(true);
    expect(edge.x).toBeGreaterThan(2);
  });
  it('not at all for a pointer far from the pond, or none', () => {
    expect(koiAim(pond, null, { x: 12, z: 9 }).w).toBe(0);
    expect(koiAim(pond, null, null).w).toBe(0);
  });
});

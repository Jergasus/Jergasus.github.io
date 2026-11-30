import { describe, expect, it } from 'vitest';
import { LOOK, lookGoal, rotateLook } from './lookAround';
import type { Vec3 } from './layout';

const deg = (rad: number) => (rad * 180) / Math.PI;

describe('lookGoal', () => {
  it('is zero when the pointer is centred', () => {
    expect(lookGoal({ x: 0, y: 0 })).toEqual({ yaw: 0, pitch: 0 });
  });

  it('reaches +-4 degrees of yaw and +-2.5 of pitch at the edges', () => {
    const right = lookGoal({ x: 1, y: 0 });
    expect(deg(right.yaw)).toBeCloseTo(4, 6);
    const bottom = lookGoal({ x: 0, y: 1 });
    // Pointer low on the screen looks down.
    expect(deg(bottom.pitch)).toBeCloseTo(-2.5, 6);
    expect(deg(lookGoal({ x: -1, y: -1 }).pitch)).toBeCloseTo(2.5, 6);
  });

  it('clamps a pointer outside the window', () => {
    expect(lookGoal({ x: 5, y: -5 })).toEqual(lookGoal({ x: 1, y: -1 }));
  });

  it('uses the spec values', () => {
    expect(LOOK.lambda).toBe(3.5);
  });
});

describe('rotateLook', () => {
  const from: Vec3 = [0, 1.6, 0];
  const to: Vec3 = [-3, 1.2, -10];

  it('leaves the target exactly where it was with no offset', () => {
    const out = rotateLook([0, 0, 0], from, to, 0, 0);
    out.forEach((v, i) => expect(v).toBeCloseTo(to[i], 9));
  });

  it('turns right (towards +x) for a positive yaw, keeping the distance', () => {
    const out = rotateLook([0, 0, 0], from, to, 0.07, 0);
    expect(out[0]).toBeGreaterThan(to[0]);
    const dist = (a: Vec3) => Math.hypot(a[0] - from[0], a[1] - from[1], a[2] - from[2]);
    expect(dist(out)).toBeCloseTo(dist(to), 9);
    expect(out[1]).toBeCloseTo(to[1], 9);
  });

  it('looks up for a positive pitch', () => {
    expect(rotateLook([0, 0, 0], from, to, 0, 0.04)[1]).toBeGreaterThan(to[1]);
  });
});

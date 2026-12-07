import { describe, expect, it } from 'vitest';
import { FLY_CARRY_MAX, FLY_S, carried, flyAt, flyEase } from './fly';

const v = (x: number, y: number, z: number) => ({ x, y, z });
const at = (t: number, from: ReturnType<typeof v>, v0: ReturnType<typeof v>, to: ReturnType<typeof v>) => flyAt(t, flyEase(t), from, v0, to, v(0, 0, 0));

describe('the camera\'s fly (Task 6c: interruptible, it carries its velocity on)', () => {
  it('leaves at the velocity it had and lands at rest where it goes', () => {
    const from = v(0, 3, 10), to = v(6, 2, -4), v0 = v(-2, 0.5, 3);
    const h = 1e-5;
    const start = at(h, from, v0, to);
    expect((start.x - from.x) / (h * FLY_S)).toBeCloseTo(v0.x, 3);
    expect((start.z - from.z) / (h * FLY_S)).toBeCloseTo(v0.z, 3);
    expect(at(1, from, v0, to)).toEqual(to);
    const end = at(1 - h, from, v0, to);
    expect(Math.hypot(end.x - to.x, end.y - to.y, end.z - to.z) / (h * FLY_S)).toBeLessThan(1e-3);
  });

  it('turned round mid-way, it goes on from where it was at the speed it had: no jump, no step', () => {
    const A = v(0, 2, 0), B = v(10, 2, -10);
    const dt = 1 / 60;
    // out from A to B, Esc at 0.4 of the way: back to A
    const t0 = 0.4;
    const p = at(t0, A, v(0, 0, 0), B), q = at(t0 - dt / FLY_S, A, v(0, 0, 0), B);
    const vel = carried(p, q, dt, v(0, 0, 0));
    const back = (t: number) => at(t, p, vel, A);
    const first = back(dt / FLY_S);
    const after = v((first.x - p.x) / dt, (first.y - p.y) / dt, (first.z - p.z) / dt);
    expect(Math.hypot(after.x - vel.x, after.y - vel.y, after.z - vel.z) / Math.hypot(vel.x, vel.y, vel.z)).toBeLessThan(0.08);
    expect(back(0)).toEqual(p);
    expect(back(1)).toEqual(A);
  });

  // Fix round 1, I2: at the speeds flies reach (a 30 m fly peaks at ~86 m/s), turned round at its peak, the frame
  // after goes on at the velocity it had: under 5 % change (with a 30 m/s cap it was 66 %).
  it.each([[17, 0.45], [17, 0.5], [30, 0.45], [30, 0.5]])('a %i m fly turned round at t %f: under 5 %% change in a frame', (dist, t0) => {
    const A = v(0, 2, 0), B = v(dist, 2, 0);
    for (const hz of [30, 60, 120]) {
      const dt = 1 / hz;
      const p = at(t0, A, v(0, 0, 0), B), q = at(t0 - dt / FLY_S, A, v(0, 0, 0), B);
      const vel = carried(p, q, dt, v(0, 0, 0));
      const first = at(dt / FLY_S, p, vel, A);
      const after = v((first.x - p.x) / dt, (first.y - p.y) / dt, (first.z - p.z) / dt);
      const change = Math.hypot(after.x - vel.x, after.y - vel.y, after.z - vel.z) / Math.hypot(vel.x, vel.y, vel.z);
      expect(change, `${hz} Hz`).toBeLessThan(0.05);
    }
  });

  it('caps a glitchy velocity and carries nothing over no time', () => {
    const c = carried(v(100, 0, 0), v(0, 0, 0), 1 / 120, v(0, 0, 0));
    expect(Math.hypot(c.x, c.y, c.z)).toBeCloseTo(FLY_CARRY_MAX, 6);
    expect(carried(v(1, 1, 1), v(0, 0, 0), 0, v(9, 9, 9))).toEqual({ x: 0, y: 0, z: 0 });
  });
});

import { describe, expect, it } from 'vitest';
import { LENS, lensGoal, lensRadius, stepLens, trailStrength } from './lens';

const goalOf = (input: Parameters<typeof lensGoal>[0], now: number) => lensGoal(input, now, { x: 9, y: 9, rate: 0 });

/** Steps the lens toward a fixed goal at 60 fps for `seconds`. */
function run(lens: { x: number; y: number }, goal: { x: number; y: number; rate: number }, seconds: number) {
  for (let t = 0; t < seconds; t += 1 / 60) stepLens(lens, goal, 1 / 60);
  return lens;
}

describe('the blueprint lens (beat 1): where its focus goes', () => {
  it('rests in the centre before any pointer', () => {
    expect(goalOf(null, 1000)).toMatchObject({ x: 0, y: 0 });
  });

  it('follows a mouse closely, wherever it rests', () => {
    const mouse = { x: 0.4, y: -0.3, kind: 'mouse' as const, at: 0 };
    const goal = goalOf(mouse, 10_000);
    expect(goal).toMatchObject({ x: 0.4, y: -0.3 });
    const lens = run({ x: 0, y: 0 }, goal, 0.25);
    expect(lens.x).toBeCloseTo(0.4, 2);
    expect(lens.y).toBeCloseTo(-0.3, 2);
  });

  it('drifts toward the last touch (it never jumps), then settles there', () => {
    const touch = { x: 0.5, y: 0.5, kind: 'touch' as const, at: 1000 };
    const goal = goalOf(touch, 1016);
    expect(goal).toMatchObject({ x: 0.5, y: 0.5 });
    const lens = stepLens({ x: 0, y: 0 }, goal, 1 / 60);
    expect(lens.x).toBeGreaterThan(0);
    expect(lens.x).toBeLessThan(0.5 * 0.15);
    run(lens, goal, 1.2);
    expect(lens.x).toBeGreaterThan(0.45);
  });

  it('returns to the centre once the finger has been idle', () => {
    const touch = { x: 0.5, y: 0.5, kind: 'touch' as const, at: 1000 };
    expect(goalOf(touch, 1000 + LENS.idleMs - 1)).toMatchObject({ x: 0.5, y: 0.5 });
    const home = goalOf(touch, 1000 + LENS.idleMs + 1);
    expect(home).toMatchObject({ x: 0, y: 0 });
    expect(home.rate).toBeLessThan(LENS.touchRate);
    const lens = run({ x: 0.5, y: 0.5 }, home, 4);
    expect(Math.hypot(lens.x, lens.y)).toBeLessThan(0.02);
  });

  it('the finger trail lasts about 300 ms', () => {
    expect(trailStrength(0)).toBe(1);
    expect(trailStrength(LENS.trailMs / 2)).toBeCloseTo(0.5, 6);
    expect(trailStrength(LENS.trailMs)).toBe(0);
    expect(trailStrength(5000)).toBe(0);
    expect(trailStrength(-10)).toBe(1);
  });

  it('is a soft circle sized to the view: wider share on a phone', () => {
    const phone = lensRadius({ width: 390, height: 844 });
    const desk = lensRadius({ width: 1440, height: 900 });
    expect(phone / 390).toBeGreaterThan(desk / 900);
    expect(phone).toBeGreaterThan(80);
    expect(desk).toBeGreaterThan(120);
    expect(desk).toBeLessThan(260);
  });
});

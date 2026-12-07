import { describe, expect, it } from 'vitest';
import { FEED_R, KOI_POND, MAX_V, PERSONAL, TURN, TURN_ACC, createSchool, scatter, stepSchool, type School } from './school';

/*
 * Owner (Task 5f): "mejorar el movimiento de los peces porque ahora al poner el cursor se mueven como todos a la
 * vez". Fish with their own minds: each its own lazy wander, a turn limit, a personal space; the cursor is food:
 * two or three come, each after its own delay, and circle it; a swipe startles; they lose interest one by one.
 */
const DT = 1 / 60;
const run = (s: School, secs: number, food: (t: number) => { x: number; z: number } | null, reduced = false) => {
  const out: { t: number; s: School }[] = [];
  for (let t = 0; t < secs; t += DT) {
    stepSchool(s, DT, food(s.t), reduced);
    out.push({ t: s.t, s });
  }
  return out;
};
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const inPond = (f: { x: number; z: number }) => (f.x / KOI_POND.ra) ** 2 + (f.z / KOI_POND.rb) ** 2 <= 0.9 ** 2 + 1e-9;
const FOOD = { x: -1.4, z: -0.6 };

describe('the koi', () => {
  it('keep their personal space and stay in the pond, with or without food', () => {
    const s = createSchool(7);
    for (const food of [() => null, () => FOOD]) {
      for (let t = 0; t < 12; t += DT) {
        stepSchool(s, DT, food(), false);
        for (const f of s.fish) expect(inPond(f), `t ${t.toFixed(2)}`).toBe(true);
        for (let i = 0; i < s.fish.length; i++)
          for (let j = i + 1; j < s.fish.length; j++) expect(dist(s.fish[i], s.fish[j]), `t ${t.toFixed(2)} ${i}-${j}`).toBeGreaterThanOrEqual(PERSONAL - 1e-6);
      }
    }
  });

  it('keep off the stepping stones', () => {
    const s = createSchool(3);
    for (let t = 0; t < 20; t += DT) {
      stepSchool(s, DT, null, false);
      for (const f of s.fish) for (const [x, z, r] of KOI_POND.stones) expect(Math.hypot(f.x - x, f.z - z)).toBeGreaterThanOrEqual(r - 1e-6);
    }
  });

  it('never turn faster than the turn limit', () => {
    const s = createSchool(11);
    for (let t = 0; t < 10; t += DT) {
      const before = s.fish.map((f) => f.h);
      stepSchool(s, DT, t > 3 ? { x: Math.sin(t * 3) * 2, z: 0 } : null, false);
      s.fish.forEach((f, i) => {
        let d = f.h - before[i];
        d = Math.atan2(Math.sin(d), Math.cos(d));
        expect(Math.abs(d)).toBeLessThanOrEqual(TURN.startle * DT + 1e-9);
        if (f.mood !== 'startle') expect(Math.abs(d)).toBeLessThanOrEqual(TURN.calm * DT + 1e-9);
      });
    }
  });

  // Task 6c, motion audit 21: a turn eases in and out (the turn rate never jumps from 0 to the cap)
  it('ease into their turns: the turn rate changes gradually', () => {
    const s = createSchool(11);
    for (let t = 0; t < 10; t += DT) {
      const before = s.fish.map((f) => ({ w: f.w, mood: f.mood }));
      stepSchool(s, DT, t > 3 ? { x: Math.sin(t * 3) * 2, z: 0 } : null, false);
      s.fish.forEach((f, i) => {
        // (a mood calming down caps the rate at once: the only drop allowed)
        if (f.mood === before[i].mood) expect(Math.abs(f.w - before[i].w)).toBeLessThanOrEqual(TURN_ACC * TURN.startle * DT + 1e-9);
      });
    }
  });

  it('treat the cursor as food: two or three come, never all; at most three within the feeding radius', () => {
    const s = createSchool(5);
    run(s, 4, () => null);
    let most = 0;
    for (let t = 0; t < 8; t += DT) {
      stepSchool(s, DT, FOOD, false);
      // (the uninvited ones that were there when it landed veer off it by steering, never pushed: given a moment)
      if (t > 1.5) most = Math.max(most, s.fish.filter((f) => dist(f, FOOD) < FEED_R).length);
    }
    const feeders = s.fish.filter((f) => f.mood === 'feed');
    expect(feeders.length).toBeGreaterThanOrEqual(2);
    expect(feeders.length).toBeLessThanOrEqual(3);
    expect(most).toBeLessThanOrEqual(3);
    // they arrive and circle at their own offsets: near, slow, not on one point
    for (const f of feeders) {
      expect(dist(f, FOOD)).toBeLessThan(FEED_R);
      expect(dist(f, FOOD)).toBeGreaterThan(0.3);
      expect(f.v).toBeLessThan(0.35);
    }
  });

  // review 5f, I1: the food was a hard disc that snapped fish to its rim (1.25 m in one frame) and shoved them
  // sideways at the cursor's speed. Nothing moves a fish further in a step than the fastest koi swims.
  const steps = (s: School, secs: number, food: (t: number) => { x: number; z: number } | null) => {
    let worst = 0;
    for (let t = 0; t < secs; t += DT) {
      const before = s.fish.map((f) => [f.x, f.z]);
      stepSchool(s, DT, food(t), false);
      s.fish.forEach((f, i) => (worst = Math.max(worst, Math.hypot(f.x - before[i][0], f.z - before[i][1]))));
    }
    return worst;
  };

  it('never jump: the cursor dropped right onto a fish moves no fish further than a koi swims in a step', () => {
    for (const seed of [1, 2, 3, 5, 8, 13, 21, 34, 55, 89]) {
      const s = createSchool(seed);
      run(s, 3, () => null);
      for (const target of s.fish.slice(0, 3)) {
        const at = { x: target.x, z: target.z };
        const worst = steps(s, 2.5, () => at);
        expect(worst, `seed ${seed}`).toBeLessThanOrEqual(MAX_V * DT + 1e-9);
        // and the uninvited ones have veered off it by then
        expect(s.fish.filter((f) => dist(f, at) < FEED_R).length, `seed ${seed}`).toBeLessThanOrEqual(3);
        run(s, 2, () => null);
      }
    }
  });

  // Task 6d, item 20 (final review): the tests above pass on the steering alone (the per-step cap never engages).
  // Here a correction asks for far more than a step: two fish on one spot (the personal space pushes them 0.3 m
  // apart) and one put on a stepping stone. The cap must hold each to a koi's step, and it does engage.
  it('the per-step cap holds when a correction asks for more than a step', () => {
    const s = createSchool(7);
    run(s, 1, () => null);
    const [a, b, c] = s.fish;
    b.x = a.x;
    b.z = a.z + 0.01;
    const [sx, sz] = KOI_POND.stones[0];
    c.x = sx;
    c.z = sz;
    const before = s.fish.map((f) => [f.x, f.z]);
    stepSchool(s, DT, null, false);
    const moved = s.fish.map((f, i) => Math.hypot(f.x - before[i][0], f.z - before[i][1]));
    for (const m of moved) expect(m).toBeLessThanOrEqual(MAX_V * DT + 1e-9);
    // engaged: the pushed fish went the whole step (steering alone moves a koi a fraction of it)
    expect(Math.max(moved[0], moved[1])).toBeGreaterThan(0.99 * MAX_V * DT);
    expect(moved[2]).toBeGreaterThan(0.99 * MAX_V * DT);
  });

  it('are never shoved: a cursor dragged slowly through the school moves no fish faster than a koi swims', () => {
    for (const seed of [4, 7, 11, 19]) {
      const s = createSchool(seed);
      run(s, 3, () => null);
      // 1 m/s, under the swipe's pace: straight across the pond and back
      const worst = steps(s, 8, (t) => ({ x: -3.6 + (t < 4 ? 1 : -1) * ((t % 4) * 1.8) + (t < 4 ? 0 : 7.2), z: 0.2 }));
      expect(worst, `seed ${seed}`).toBeLessThanOrEqual(MAX_V * DT + 1e-9);
    }
  });

  it('do not fail when every fish is startled as the food appears (none comes yet, then some do)', () => {
    const s = createSchool(6);
    run(s, 2, () => null);
    for (const f of s.fish) {
      f.mood = 'startle';
      f.timer = 0.3;
    }
    expect(() => run(s, 3, () => FOOD)).not.toThrow();
    expect(s.fish.filter((f) => f.mood === 'feed' || f.mood === 'wait').length).toBeGreaterThanOrEqual(2);
  });

  it('come each after its own delay (0.2-1.2 s), not all at once', () => {
    const s = createSchool(9);
    run(s, 3, () => null);
    const started: number[] = [];
    const t0 = s.t;
    for (let t = 0; t < 3; t += DT) {
      stepSchool(s, DT, FOOD, false);
      for (const f of s.fish)
        if (f.mood === 'feed' && !started.includes(f.id)) {
          started.push(f.id);
          f.came = s.t - t0;
        }
    }
    const delays = s.fish.filter((f) => started.includes(f.id)).map((f) => f.came!);
    expect(delays.length).toBeGreaterThanOrEqual(2);
    for (const d of delays) {
      expect(d).toBeGreaterThanOrEqual(0.2 - DT);
      expect(d).toBeLessThanOrEqual(1.2 + DT);
    }
    expect(new Set(delays.map((d) => d.toFixed(2))).size).toBe(delays.length);
  });

  it('dart away from a fast swipe across them, then calm within ~1.5 s', () => {
    const s = createSchool(13);
    run(s, 3, () => null);
    // a swipe straight through the school's middle, 8 m/s
    const mid = s.fish.reduce((a, f) => ({ x: a.x + f.x / s.fish.length, z: a.z + f.z / s.fish.length }), { x: 0, z: 0 });
    for (let t = 0; t < 0.4; t += DT) stepSchool(s, DT, { x: mid.x - 1.6 + 8 * t, z: mid.z }, false);
    expect(s.fish.some((f) => f.mood === 'startle')).toBe(true);
    run(s, 1.8, () => null);
    expect(s.fish.every((f) => f.mood !== 'startle')).toBe(true);
    expect(Math.max(...s.fish.map((f) => f.v))).toBeLessThan(0.6);
  });

  it('lose interest one by one when the food goes', () => {
    const s = createSchool(5);
    run(s, 6, () => FOOD);
    const gone: number[] = [];
    for (let t = 0; t < 3; t += DT) {
      stepSchool(s, DT, null, false);
      const n = s.fish.filter((f) => f.mood === 'feed' || f.mood === 'lose').length;
      if (!gone.length || gone.at(-1) !== n) gone.push(n);
    }
    // e.g. 3 → 2 → 1 → 0: stepwise, not all at once
    expect(gone[0]).toBeGreaterThanOrEqual(2);
    expect(gone.at(-1)).toBe(0);
    expect(gone.length).toBeGreaterThanOrEqual(3);
  });

  it('undulate faster the faster they swim', () => {
    const s = createSchool(21);
    run(s, 2, () => null);
    const f = s.fish[0];
    const slow = f.beat(0.1);
    const fast = f.beat(1.2);
    expect(fast).toBeGreaterThan(slow * 2);
  });

  it('under reduced motion only wander slowly: no darts', () => {
    const s = createSchool(13);
    run(s, 2, () => null, true);
    const mid = s.fish.reduce((a, f) => ({ x: a.x + f.x / s.fish.length, z: a.z + f.z / s.fish.length }), { x: 0, z: 0 });
    for (let t = 0; t < 0.4; t += DT) stepSchool(s, DT, { x: mid.x - 1.6 + 8 * t, z: mid.z }, true);
    expect(s.fish.every((f) => f.mood !== 'startle' && f.v < 0.35)).toBe(true);
  });

  it('scatter from where the water is struck (the dive), the near ones only', () => {
    const s = createSchool(17);
    run(s, 3, () => null);
    const at = { x: s.fish[0].x, z: s.fish[0].z };
    const before = s.fish.map((f) => Math.hypot(f.x - at.x, f.z - at.z));
    scatter(s, at, false);
    expect(s.fish[0].mood).toBe('startle');
    s.fish.forEach((f, i) => before[i] > 2.2 && expect(f.mood).not.toBe('startle'));
    run(s, 0.6, () => null);
    expect(Math.hypot(s.fish[0].x - at.x, s.fish[0].z - at.z)).toBeGreaterThan(0.4);
  });

  it('is deterministic for a seed', () => {
    const a = createSchool(4);
    const b = createSchool(4);
    run(a, 5, (t) => (t > 2 ? FOOD : null));
    run(b, 5, (t) => (t > 2 ? FOOD : null));
    expect(a.fish.map((f) => [f.x, f.z, f.h])).toEqual(b.fish.map((f) => [f.x, f.z, f.h]));
  });
});

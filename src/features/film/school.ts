import { POND } from './plaza';

/*
 * The koi as a school of their own minds (Task 5f, owner: "ahora al poner el cursor se mueven como todos a la
 * vez"). Each fish wanders its own lazy figure-eight at its own pace, turns no faster than a fish turns, keeps its
 * personal space and slides round the others, the stepping stones and the pond's edge. The cursor is food, not a
 * magnet: the two or three nearest and most curious come, each after its own delay, slow down as they arrive and
 * circle it at their own offsets; the rest keep wandering, drifting a little closer. A fast swipe across them
 * startles the near ones into a short dart, calm again within ~1.5 s. When the food goes they lose interest one by
 * one. Under reduced motion: a slow wander only, no darts. Pure and deterministic (a seeded random); positions are
 * the pond's own (x, z from its centre, metres). The scene steps it every frame and hands the fish to the GPU.
 */

/** The pond as the koi know it: its half-axes, and the stepping stones (x, z, radius) they slide round. */
export const KOI_POND = {
  ra: POND.ra,
  rb: POND.rb,
  stones: [
    [0.2, 2.2, 0.55],
    [-0.25, 1.25, 0.5],
  ] as const,
};
/** How far (of the half-axes) a fish's centre may go toward the edge. */
const EDGE = 0.9;
/** The clear space between two fish (m, centre to centre). */
export const PERSONAL = 0.6;
/** Within this of the food (m) only the fish feeding there. */
export const FEED_R = 1.2;
/** Turn limits (rad/s): a koi at ease, and darting. */
export const TURN = { calm: 2.4, startle: 6.5 } as const;
/** How fast a fish's turn rate changes: up to this many times its limit per second (it eases into a turn). */
export const TURN_ACC = 6;
/**
 * The fastest a koi ever moves (m/s, a dart): nothing (the others, the stones, the edge) moves one further in a step.
 * Review 5f, I1: the food was a hard disc that snapped fish to its rim, a 1.25 m jump in one frame.
 */
export const MAX_V = 1.6;
/** A cursor faster than this across the water (m/s) startles the fish near it. */
const SWIPE = 4;

export type Mood = 'wander' | 'wait' | 'feed' | 'lose' | 'startle' | 'calm';

export interface Fish {
  id: number;
  x: number;
  z: number;
  /** Heading (rad, 0 along +x), its turn rate (rad/s), speed (m/s), the swim's phase (rad, the body's undulation). */
  h: number;
  w: number;
  v: number;
  phase: number;
  mood: Mood;
  /** Seconds left in the mood (wait, lose, startle, calm). */
  timer: number;
  /** Its own figure-eight: centre, half-widths, angular speed, phase. */
  loop: { cx: number; cz: number; ax: number; az: number; w: number; ph: number };
  /** Its cruising speed (m/s), how curious it is (0..1), how long it waits before coming to food (s). */
  cruise: number;
  curiosity: number;
  delay: number;
  /** Where it circles the food: angle and radius. */
  around: { a: number; r: number };
  /** For tests: when it came to the food (s after the food appeared). */
  came?: number;
  /** Its body's undulation (rad/s) at a speed: faster the faster it swims. */
  beat: (v: number) => number;
  /** Variety for the shader: 0 kohaku, 1 sanke, 2 ogon; its length (m). */
  kind: number;
  len: number;
}

export interface School {
  fish: Fish[];
  t: number;
  /** The food as last seen, and when it was seen (s): its speed tells a swipe. */
  food: { x: number; z: number; t: number } | null;
  /** The food the feeders still circle while they lose interest. */
  lastFood: { x: number; z: number } | null;
  fed: boolean;
}

const KINDS = [0, 1, 2, 0, 1, 0, 2, 0, 1];
const beat = (v: number) => 2.2 + v * 11;

export function createSchool(seed = 13, n = KINDS.length): School {
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // the delays spread over 0.2..1.2 s, one each, shuffled
  const delays = Array.from({ length: n }, (_, i) => 0.2 + (i / Math.max(1, n - 1)) * 0.98 + rnd() * 0.01);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [delays[i], delays[j]] = [delays[j], delays[i]];
  }
  const fish: Fish[] = [];
  for (let i = 0; i < n; i++) {
    // spread on a ring of places, each clear of the others and the stones
    const a = (i / n) * Math.PI * 2 + rnd() * 0.3;
    const e = 0.35 + 0.35 * ((i % 3) / 2);
    fish.push({
      id: i,
      x: Math.cos(a) * KOI_POND.ra * e,
      z: Math.sin(a) * KOI_POND.rb * e,
      h: a + Math.PI / 2,
      w: 0,
      v: 0.2,
      phase: rnd() * 6.283,
      mood: 'wander',
      timer: 0,
      loop: {
        // each its own part of the pond: loops spread over it, not all round its middle
        cx: Math.cos((i / n) * 6.283 + 0.7) * KOI_POND.ra * 0.32 + (rnd() - 0.5) * 0.6,
        cz: Math.sin((i / n) * 6.283 + 0.7) * KOI_POND.rb * 0.32 + (rnd() - 0.5) * 0.6,
        ax: KOI_POND.ra * (0.2 + rnd() * 0.22),
        az: KOI_POND.rb * (0.16 + rnd() * 0.2),
        w: (Math.PI * 2) / (14 + rnd() * 12),
        ph: rnd() * 6.283,
      },
      cruise: 0.2 + rnd() * 0.18,
      curiosity: rnd(),
      delay: delays[i],
      around: { a: rnd() * 6.283, r: 0.6 + rnd() * 0.3 },
      beat,
      kind: KINDS[i % KINDS.length],
      len: 0.8 + 0.25 * rnd(),
    });
  }
  const school: School = { fish, t: 0, food: null, lastFood: null, fed: false };
  constrain(school);
  return school;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Asked to the food: waiting its turn, feeding, or losing interest. The others keep off it (by steering). */
const invited = (f: Fish) => f.mood === 'wait' || f.mood === 'feed' || f.mood === 'lose';

/** Keeps every fish in the pond, off the stones and clear of the others. (The food is kept by steering only.) */
function constrain(s: School) {
  for (let round = 0; round < 16; round++) {
    const F = s.fish;
    for (let i = 0; i < F.length; i++)
      for (let j = i + 1; j < F.length; j++) {
        const [a, b] = [F[i], F[j]];
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz) || 1e-6;
        if (d >= PERSONAL) continue;
        const push = (PERSONAL - d) / 2 + 1e-4;
        const [ux, uz] = d > 1e-5 ? [dx / d, dz / d] : [Math.cos(i + j), Math.sin(i + j)];
        a.x -= ux * push;
        a.z -= uz * push;
        b.x += ux * push;
        b.z += uz * push;
      }
    for (const f of F) {
      for (const [sx, sz, r] of KOI_POND.stones) {
        const d = Math.hypot(f.x - sx, f.z - sz) || 1e-6;
        if (d < r) {
          f.x = sx + ((f.x - sx) / d) * r;
          f.z = sz + ((f.z - sz) / d) * r;
        }
      }
      const e = Math.hypot(f.x / KOI_POND.ra, f.z / KOI_POND.rb);
      if (e > EDGE) {
        f.x *= EDGE / e;
        f.z *= EDGE / e;
      }
    }
  }
}

/** One step of the school (dt s); `food` the cursor's point on the water (pond-relative), null when none. */
export function stepSchool(s: School, dt: number, food: { x: number; z: number } | null, reduced: boolean): School {
  const n = Math.max(1, Math.ceil(dt / (1 / 60) - 1e-9));
  for (let k = 0; k < n; k++) step(s, dt / n, food, reduced);
  return s;
}

function step(s: School, dt: number, food: { x: number; z: number } | null, reduced: boolean) {
  s.t += dt;
  const F = s.fish;
  // a swipe: the food moving fast across the water startles the fish near it
  const speed = food && s.food ? Math.hypot(food.x - s.food.x, food.z - s.food.z) / Math.max(1e-3, s.t - s.food.t) : 0;
  if (!reduced && food && speed > SWIPE)
    for (const f of F) {
      if (f.mood === 'startle' || Math.hypot(f.x - food.x, f.z - food.z) > 1.6) continue;
      f.mood = 'startle';
      f.timer = 0.45;
    }
  // food: the nearest and most curious two or three come, each after its own delay
  if (food && !s.fed) {
    s.fed = true;
    const ranked = F.filter((f) => f.mood !== 'startle' && f.mood !== 'calm')
      .map((f) => ({ f, score: Math.hypot(f.x - food.x, f.z - food.z) * (1.25 - 0.5 * f.curiosity) }))
      .sort((a, b) => a.score - b.score);
    // (every fish startled or calming: none comes yet, asked again next step; review 5f, m1)
    if (!ranked.length) s.fed = false;
    const k = Math.min(ranked.length, ranked.length > 2 && ranked[2].score < ranked[0].score * 1.8 ? 3 : 2);
    // spaced round the food, each at its own distance, circling it the same way (they never cross)
    const base = ranked.length ? Math.atan2(ranked[0].f.z - food.z, ranked[0].f.x - food.x) : 0;
    ranked.slice(0, k).forEach(({ f }, i) => {
      f.mood = 'wait';
      f.timer = f.delay;
      f.around.a = base + (i * Math.PI * 2) / k;
    });
  }
  if (!food && s.fed) {
    s.fed = false;
    // they lose interest one by one
    F.filter((f) => f.mood === 'wait' || f.mood === 'feed')
      .sort((a, b) => a.delay - b.delay)
      .forEach((f, i) => {
        if (f.mood === 'wait') f.mood = 'wander';
        else {
          f.mood = 'lose';
          f.timer = 0.25 + i * 0.45;
        }
      });
  }
  if (food) s.lastFood = { x: food.x, z: food.z };
  s.food = food ? { x: food.x, z: food.z, t: s.t } : null;
  const at = food ?? s.lastFood;

  const was = F.map((f) => [f.x, f.z]);
  for (const f of F) {
    // the mood's clock
    if (f.timer > 0) {
      f.timer -= dt;
      if (f.timer <= 0) {
        f.timer = 0;
        if (f.mood === 'wait') f.mood = 'feed';
        else if (f.mood === 'lose') f.mood = 'wander';
        else if (f.mood === 'startle') {
          f.mood = 'calm';
          f.timer = 1.1;
        } else if (f.mood === 'calm') f.mood = 'wander';
      }
    }
    // where it wants to go, and how fast
    let tx: number, tz: number, want: number;
    if ((f.mood === 'feed' || f.mood === 'lose') && at) {
      const a = f.around.a + s.t * 0.35;
      tx = at.x + Math.cos(a) * f.around.r;
      tz = at.z + Math.sin(a) * f.around.r;
      const d = Math.hypot(tx - f.x, tz - f.z);
      want = Math.min(f.cruise * 1.4, Math.max(0.08, d * 0.55)); // they arrive: slower as they come near
    } else if (f.mood === 'startle' && at) {
      tx = f.x + (f.x - at.x) * 4;
      tz = f.z + (f.z - at.z) * 4;
      want = 1.5;
    } else {
      const L = f.loop;
      tx = L.cx + L.ax * Math.cos(L.w * s.t + L.ph);
      tz = L.cz + L.az * Math.sin(2 * L.w * s.t + L.ph);
      // the food is the feeders': a wander that would pass through it goes round it instead (no pile at its edge)
      if (food) {
        const dx = tx - food.x, dz = tz - food.z;
        const d = Math.hypot(dx, dz) || 1e-6;
        const keep = FEED_R + 1.1;
        if (d < keep) {
          tx = food.x + (dx / d) * keep;
          tz = food.z + (dz / d) * keep;
        }
      }
      want = f.mood === 'calm' ? f.cruise * 0.8 : f.cruise;
    }
    let vx = tx - f.x, vz = tz - f.z;
    const vl = Math.hypot(vx, vz) || 1;
    vx /= vl;
    vz /= vl;
    // personal space: slide round the others
    for (const o of F) {
      if (o === f) continue;
      const dx = f.x - o.x, dz = f.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d < PERSONAL * 2 && d > 1e-5) {
        vx += (dx / d) * (PERSONAL * 2 - d) * 1.2;
        vz += (dz / d) * (PERSONAL * 2 - d) * 1.2;
      }
    }
    // the food is the invited ones': the others veer off it, within their turn and a brisk pace (never pushed)
    if (food && !invited(f) && f.mood !== 'startle') {
      const dx = f.x - food.x, dz = f.z - food.z;
      const d = Math.hypot(dx, dz);
      if (d < FEED_R + 0.8) {
        const [ux, uz] = d > 1e-5 ? [dx / d, dz / d] : [Math.cos(f.h), Math.sin(f.h)];
        vx += ux * (FEED_R + 0.8 - d) * 3;
        vz += uz * (FEED_R + 0.8 - d) * 3;
        if (d < FEED_R + 0.3) want = Math.max(want, f.cruise * 1.8);
      }
    }
    if (reduced) want = Math.min(want, f.cruise * 0.6);
    // the stones and the edge: steered round, well before they are touched
    for (const [sx, sz, r] of KOI_POND.stones) {
      const dx = f.x - sx, dz = f.z - sz;
      const d = Math.hypot(dx, dz);
      if (d < r + 0.7 && d > 1e-5) {
        vx += (dx / d) * (r + 0.7 - d) * 2.5;
        vz += (dz / d) * (r + 0.7 - d) * 2.5;
      }
    }
    const e = Math.hypot(f.x / KOI_POND.ra, f.z / KOI_POND.rb);
    if (e > 0.68) {
      const gx = -f.x / KOI_POND.ra ** 2, gz = -f.z / KOI_POND.rb ** 2;
      const gl = Math.hypot(gx, gz) || 1;
      vx += (gx / gl) * (e - 0.68) * 9;
      vz += (gz / gl) * (e - 0.68) * 9;
    }
    // a fish turns only so fast, and eases into and out of a turn (Task 6c, motion audit 21: its turn rate went from 0
    // to the cap at once, bang-bang): its turn rate moves toward what the heading asks at most TURN_ACC turns a second
    // per second, and gathers or sheds speed gently
    const turn = f.mood === 'startle' ? TURN.startle : TURN.calm;
    const d = wrap(Math.atan2(vz, vx) - f.h);
    const wantW = Math.max(-turn, Math.min(turn, d * 4));
    const dw = TURN_ACC * turn * dt;
    f.w = Math.max(-turn, Math.min(turn, f.w + Math.max(-dw, Math.min(dw, wantW - f.w))));
    f.h = wrap(f.h + f.w * dt);
    // it slows to turn hard (and never swims at full pace sideways to where it wants)
    want *= f.mood === 'startle' ? 1 : 0.55 + 0.45 * Math.max(0, Math.cos(d));
    const acc = f.mood === 'startle' ? 5 : 1.1;
    f.v += Math.max(-acc * dt, Math.min(acc * dt, want - f.v));
    f.x += Math.cos(f.h) * f.v * dt;
    f.z += Math.sin(f.h) * f.v * dt;
    f.phase += dt * f.beat(f.v);
  }
  constrain(s);
  // no fish ever moves further in a step than the fastest koi swims (the corrections included)
  F.forEach((f, i) => {
    const dx = f.x - was[i][0], dz = f.z - was[i][1];
    const d = Math.hypot(dx, dz);
    if (d > MAX_V * dt) {
      f.x = was[i][0] + (dx / d) * MAX_V * dt;
      f.z = was[i][1] + (dz / d) * MAX_V * dt;
    }
  });
  for (const f of F) if (f.mood === 'feed' && f.came === undefined) f.came = s.t;
}

/** The dive's first beat (Task 5f): the fish near where the water was struck dart away from it. */
export function scatter(s: School, at: { x: number; z: number }, reduced: boolean): void {
  if (reduced) return;
  for (const f of s.fish) {
    if (Math.hypot(f.x - at.x, f.z - at.z) > 2.2) continue;
    f.mood = 'startle';
    f.timer = 0.6;
  }
  s.lastFood = { x: at.x, z: at.z };
}

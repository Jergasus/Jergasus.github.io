import { stalls, type StallId } from '@/content/stalls';
import { TORII_Z } from '../../dressing';
import { stallPlacement, type Vec3 } from '../../layout';
import { random } from '../random';

/*
 * Where the festival-goers walk (spec §8.4). Pure and seeded: the same seed
 * gives the same crowd on every load, and a pose is a function of time only,
 * so a frozen clock (`?still=`) freezes the street too.
 *
 * Each walker strolls down its side of the street from behind the entrance
 * camera to just short of the torii, U-turns, and strolls back up, forever.
 * Two sub-lanes half a metre apart keep bodies from passing through each
 * other: back up the street at |x| = 1.4, down it at 1.9. Every k-th walker
 * on a side stops at a stall (each of its side's stalls in turn): it
 * sidesteps to the counter (|x| = 2.4) in its last metre, pauses ~4 s turned
 * to the counter, at a spot in front of the counter that never hides the
 * stall's screen or prop from the camera stop, and sidesteps back out.
 *
 * Every walker on a side shares one cycle length (the difference waits out
 * behind the entrance camera, where nobody sees it), so the crowd repeats
 * exactly and `makeCrowd` can place each walker's start, once, where it never
 * meets anyone already placed.
 */

/** |x| of every walker: the lanes never reach the camera's centreline (|x| < 1.0) nor the counters (|x| ≈ 2.9). */
export const LANES = { inner: 1.4, outer: 2.4 } as const;
const SUBLANE = { up: 1.4, down: 1.9, stop: 2.4 } as const;
/** Metres over which a stopper sidesteps between the down lane and the counter. */
const SIDESTEP = 1;
/**
 * Strolling speed (m/s) per side and sub-lane. Everyone in a sub-lane walks at
 * its pace, so nobody walks through the person ahead; the sub-lanes differ,
 * so the street does not move like one conveyor.
 */
export const PACE = {
  left: { up: 0.86, down: 0.98 },
  right: { up: 0.93, down: 1.05 },
} as const;
/** The production seed (Crowd.tsx). */
export const SEED = 20261130;
/** Every STOP_EVERY-th walker on a side stops at a stall. */
const STOP_EVERY = 3;
/** The ends of the walk: behind the entrance camera (z = 0), and short of the torii. */
export const PATH = { near: 3, far: TORII_Z + 2.5 } as const;
export const STOP_SECONDS = 4;
/** Standing U-turn at either end, seconds. */
const TURN_SECONDS = 1.4;
/** Speeding up from and slowing down to a stand, seconds. */
const EASE_SECONDS = 0.6;
/** Turning to face the counter (and back) inside the stop, seconds. */
const FACE_SECONDS = 0.8;
/** Two walkers never come closer than this (m): bodies are about 0.5 m across the sleeves, the sub-lanes 0.5 m apart. */
export const CLEARANCE = 0.48;
/** Behind the entrance camera (z = 0, looking down -z): offstage, where walkers wait and may bunch up. */
export const OFFSTAGE_Z = 0;

/** A stall's counter frontage: stand spots are within ±FRONTAGE of its centre (z). */
export const FRONTAGE = 1.6;

/**
 * The two places a stopper can stand at a stall (z from the stall centre, at
 * the counter), and how far it turns from square-on toward the stall's
 * middle. Left stalls show their prop on the near side (+z) and the screen
 * further on; right stalls the other way round. Seen from the camera stop,
 * both spots stand clear of the screen and the prop, and outside the sight
 * line to the screen (sightline.ts).
 */
export const STAND = {
  left: { spots: [-0.5, -1.15], lookIn: 0.3 },
  right: { spots: [-1.0, -1.5], lookIn: 0.45 },
} as const;

export interface Walker {
  lane: 'left' | 'right';
  /** Strolling speed down the street, m/s (back up it, the side's `up` pace). */
  speed: number;
  variant: 0 | 1 | 2 | 3;
  stopAt: StallId | null;
  /** Which of two places at the counter a stopper takes (so two stoppers stand side by side). */
  spot: 0 | 1;
  /** Seconds into its cycle at time 0. */
  offset: number;
  /** Seconds per round trip, shared by everyone on the side (the pose repeats with it). */
  cycle: number;
  /** z of the far U-turn. */
  far: number;
  /** Index into the yukata palette. */
  tint: number;
}

export interface WalkerPose {
  position: Vec3;
  /** Turn about +y; the kit faces +X, so π/2 faces -z (down the street). */
  yaw: number;
  /** 0 standing .. 1 at full stroll. */
  walking: number;
  /** Metres walked on the current leg, for the step bob. */
  stride: number;
}

/** Number of yukata tints the crowd picks from (Crowd.tsx owns the colours). */
export const TINTS = 5;

type Segment =
  | {
      kind: 'walk';
      from: number;
      to: number;
      x: number;
      /** Sidestep from this x over the first SIDESTEP metres. */
      startX?: number;
      /** Sidestep to this x over the last SIDESTEP metres. */
      endX?: number;
      speed: number;
      duration: number;
    }
  | { kind: 'stand'; z: number; x: number; duration: number; heading: number; facing: number }
  | { kind: 'turn'; z: number; fromX: number; toX: number; duration: number; fromYaw: number; toYaw: number };

interface Plan {
  segments: Segment[];
  starts: number[];
  cycle: number;
}

const DOWN = Math.PI / 2;
const UP = -Math.PI / 2;
const walkSeconds = (distance: number, speed: number) => distance / speed + EASE_SECONDS;

/** The walker's segments, without the wait that pads its cycle to the side's length. */
function segmentsOf(w: Pick<Walker, 'lane' | 'speed' | 'stopAt' | 'spot' | 'far'>): Segment[] {
  const side = w.lane === 'left' ? -1 : 1;
  const downX = side * SUBLANE.down;
  const upX = side * SUBLANE.up;
  const walk = (from: number, to: number, x: number, speed = w.speed, ends: { startX?: number; endX?: number } = {}): Segment => ({
    kind: 'walk',
    from,
    to,
    x,
    ...ends,
    speed,
    duration: walkSeconds(Math.abs(to - from), speed),
  });
  const out: Segment[] = [];
  if (w.stopAt) {
    const stand = STAND[w.lane];
    const z = stallPlacement(w.stopAt).position[2] + stand.spots[w.spot];
    const counterX = side * SUBLANE.stop;
    // Square-on is π (left, facing -X) or 0 (right, facing +X); then a little toward the stall's middle (+z).
    const facing = side < 0 ? Math.PI + stand.lookIn : -stand.lookIn;
    out.push(walk(PATH.near, z, downX, w.speed, { endX: counterX }));
    out.push({ kind: 'stand', z, x: counterX, duration: STOP_SECONDS, heading: DOWN, facing });
    out.push(walk(z, w.far, downX, w.speed, { startX: counterX }));
  } else {
    out.push(walk(PATH.near, w.far, downX));
  }
  // U-turns swing out toward the stalls, never across the centreline.
  out.push({ kind: 'turn', z: w.far, fromX: downX, toX: upX, duration: TURN_SECONDS, fromYaw: DOWN, toYaw: side < 0 ? Math.PI * 1.5 : UP });
  out.push(walk(w.far, PATH.near, upX, PACE[w.lane].up));
  out.push({ kind: 'turn', z: PATH.near, fromX: upX, toX: downX, duration: TURN_SECONDS, fromYaw: UP, toYaw: side < 0 ? -Math.PI * 1.5 : DOWN });
  return out;
}

const busy = (segments: Segment[]) => segments.reduce((sum, s) => sum + s.duration, 0);

function planFor(w: Pick<Walker, 'lane' | 'speed' | 'stopAt' | 'spot' | 'far'>, cycle: number): Plan {
  const segments = segmentsOf(w);
  const wait = cycle - busy(segments);
  // The padding: a wait behind the entrance camera before setting off again.
  const last = segments[segments.length - 1];
  if (last.kind === 'turn' && wait > 0) {
    segments.push({ kind: 'stand', z: PATH.near, x: last.toX, duration: wait, heading: DOWN, facing: DOWN });
  }
  const starts: number[] = [];
  let t = 0;
  for (const s of segments) {
    starts.push(t);
    t += s.duration;
  }
  return { segments, starts, cycle: t };
}

const smooth = (k: number) => {
  const t = Math.min(Math.max(k, 0), 1);
  return t * t * (3 - 2 * t);
};

/** Distance and speed share `u` seconds into a walk of `d` metres at `v` m/s that starts and ends standing. */
function trapezoid(u: number, d: number, v: number, out: { s: number; k: number }) {
  const a = EASE_SECONDS;
  const total = d / v + a;
  if (u < a) {
    out.s = (v * u * u) / (2 * a);
    out.k = u / a;
  } else if (u < total - a) {
    out.s = (v * a) / 2 + v * (u - a);
    out.k = 1;
  } else {
    const r = Math.max(total - u, 0);
    out.s = d - (v * r * r) / (2 * a);
    out.k = r / a;
  }
}

const scratch = { s: 0, k: 0 };

function poseIn(plan: Plan, cycleTime: number, pose: WalkerPose): WalkerPose {
  let t = cycleTime % plan.cycle;
  if (t < 0) t += plan.cycle;
  let i = plan.segments.length - 1;
  while (i > 0 && plan.starts[i] > t) i--;
  const seg = plan.segments[i];
  const u = t - plan.starts[i];
  const p = pose.position;
  p[1] = 0;
  if (seg.kind === 'walk') {
    const d = Math.abs(seg.to - seg.from);
    trapezoid(u, d, seg.speed, scratch);
    p[0] = seg.x;
    if (seg.startX !== undefined) p[0] += (seg.startX - seg.x) * smooth(1 - scratch.s / SIDESTEP);
    if (seg.endX !== undefined) p[0] += (seg.endX - seg.x) * smooth(1 - (d - scratch.s) / SIDESTEP);
    p[2] = seg.from + Math.sign(seg.to - seg.from) * scratch.s;
    pose.yaw = seg.to < seg.from ? DOWN : UP;
    pose.walking = scratch.k;
    pose.stride = scratch.s;
  } else if (seg.kind === 'stand') {
    p[0] = seg.x;
    p[2] = seg.z;
    const k = Math.min(smooth(u / FACE_SECONDS), smooth((seg.duration - u) / FACE_SECONDS));
    const delta = Math.atan2(Math.sin(seg.facing - seg.heading), Math.cos(seg.facing - seg.heading));
    pose.yaw = seg.heading + delta * k;
    pose.walking = 0;
    pose.stride = 0;
  } else {
    const k = smooth(u / seg.duration);
    p[0] = seg.fromX + (seg.toX - seg.fromX) * k;
    p[2] = seg.z;
    pose.yaw = seg.fromYaw + (seg.toYaw - seg.fromYaw) * k;
    pose.walking = 0;
    pose.stride = 0;
  }
  return pose;
}

/** Each side's cycle: long enough for its slowest walker's round trip, plus a breath. */
const SIDE_CYCLE_SPARE = 2;
/** Sampling step (s) for the clearance check; nobody moves more than ~0.45 m in it. Cycles are whole steps. */
const CHECK_STEP = 0.4;

/**
 * `count` seeded walkers, alternating sides. On each side, every
 * STOP_EVERY-th walker stops at the side's stalls in turn (the j-th stopper
 * at stall j, alternating the two spots), so every stall gets people. Each
 * one starts at the first point of its cycle (from a seeded
 * guess, in CHECK_STEP steps) where, over a whole cycle, it never comes within
 * CLEARANCE of a walker already placed on its side, or failing that the
 * roomiest start. Offstage (behind the entrance camera) does not count.
 */
export function makeCrowd(count: number, seed: number): Walker[] {
  const next = random(seed * 7919 + 17);
  const drafts = Array.from({ length: count }, (_, i) => {
    const lane: Walker['lane'] = i % 2 === 0 ? 'left' : 'right';
    const mine = stalls.filter((s) => s.side === lane);
    const onSide = Math.floor(i / 2);
    const j = onSide / STOP_EVERY;
    const stops = onSide % STOP_EVERY === 0;
    return {
      lane,
      speed: PACE[lane].down,
      variant: (i % 4) as Walker['variant'],
      stopAt: stops ? mine[j % mine.length].id : null,
      spot: (stops ? j % 2 : 0) as Walker['spot'],
      far: PATH.far,
      tint: Math.floor(next() * TINTS),
      start: next(),
    };
  });
  const longest = { left: 0, right: 0 };
  for (const d of drafts) longest[d.lane] = Math.max(longest[d.lane], busy(segmentsOf(d)) + SIDE_CYCLE_SPARE);
  const steps = { left: Math.ceil(longest.left / CHECK_STEP), right: Math.ceil(longest.right / CHECK_STEP) };

  const placed: Record<Walker['lane'], { track: Float32Array; shift: number }[]> = { left: [], right: [] };
  const pose: WalkerPose = { position: [0, 0, 0], yaw: 0, walking: 0, stride: 0 };
  const walkers: Walker[] = [];
  for (const d of drafts) {
    const n = steps[d.lane];
    const cycle = n * CHECK_STEP;
    const plan = planFor(d, cycle);
    // One sampled cycle from offset 0: a start `j` steps in is the same track shifted by j.
    const track = new Float32Array(n * 2);
    for (let k = 0; k < n; k++) {
      poseIn(plan, k * CHECK_STEP, pose);
      track[k * 2] = pose.position[0];
      track[k * 2 + 1] = pose.position[2];
    }
    const first = Math.floor(d.start * n);
    const others = placed[d.lane];
    /** The closest this walker comes to anyone placed, starting `j` steps in; stops early below `floor`. */
    const gapAt = (j: number, floor: number) => {
      let gap = Infinity;
      for (const other of others) {
        for (let k = 0; k < n && gap >= floor; k++) {
          const a = ((k + j) % n) * 2;
          const b = ((k + other.shift) % n) * 2;
          if (track[a + 1] > OFFSTAGE_Z && other.track[b + 1] > OFFSTAGE_Z) continue;
          gap = Math.min(gap, Math.hypot(track[a] - other.track[b], track[a + 1] - other.track[b + 1]));
        }
        if (gap < floor) break;
      }
      return gap;
    };
    let best = { shift: first, gap: -1 };
    for (let m = 0; m < n; m++) {
      const j = (first + m) % n;
      if (gapAt(j, CLEARANCE) >= CLEARANCE) {
        best = { shift: j, gap: CLEARANCE };
        break;
      }
    }
    if (best.gap < 0) {
      for (let j = 0; j < n; j++) {
        const gap = gapAt(j, best.gap);
        if (gap > best.gap) best = { shift: j, gap };
      }
    }
    placed[d.lane].push({ track, shift: best.shift });
    const walker: Walker = {
      lane: d.lane,
      speed: d.speed,
      variant: d.variant,
      stopAt: d.stopAt,
      spot: d.spot,
      offset: best.shift * CHECK_STEP,
      cycle,
      far: d.far,
      tint: d.tint,
    };
    plans.set(walker, plan);
    walkers.push(walker);
  }
  return walkers;
}

/** A cache only: the plan is a pure function of the walker's fields, so a copy gets the same one. */
const plans = new WeakMap<Walker, Plan>();

function planOf(w: Walker): Plan {
  let plan = plans.get(w);
  if (!plan) {
    plan = planFor(w, w.cycle);
    plans.set(w, plan);
  }
  return plan;
}

/** Seconds for one full round trip (the pose repeats with this period). */
export function cycleSeconds(w: Walker): number {
  return w.cycle;
}

/**
 * The walker's pose at `time` seconds, written into `out` when given (no
 * allocation, for the frame loop).
 */
export function walkerPose(w: Walker, time: number, out?: WalkerPose): WalkerPose {
  const pose = out ?? { position: [0, 0, 0], yaw: 0, walking: 0, stride: 0 };
  return poseIn(planOf(w), time + w.offset, pose);
}

/** Where the walker stands at `time` (feet on the ground). */
export function walkerPosition(w: Walker, time: number): Vec3 {
  return [...walkerPose(w, time).position] as Vec3;
}

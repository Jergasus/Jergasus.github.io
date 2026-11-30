import { describe, expect, it } from 'vitest';
import { stalls, type StallId } from '@/content/stalls';
import { stallPlacement } from '../../layout';
import {
  CLEARANCE,
  FRONTAGE,
  LANES,
  OFFSTAGE_Z,
  SEED,
  STOP_SECONDS,
  cycleSeconds,
  makeCrowd,
  walkerPose,
  walkerPosition,
  type Walker,
} from './crowd-paths';

const crowd = makeCrowd(24, SEED);
const lite = makeCrowd(10, SEED);
const crowds: [string, Walker[]][] = [
  ['24 (full)', crowd],
  ['10 (lite)', lite],
];

const stoppedAt = (walkers: Walker[]) => new Set(walkers.flatMap((w) => (w.stopAt ? [w.stopAt] : [])));

/** The longest run (s) a walker stands still within its stall's frontage, and when it ends. */
function longestStop(w: Walker) {
  const stallZ = stallPlacement(w.stopAt!).position[2];
  const dt = 0.05;
  let run = 0;
  let best = { seconds: 0, end: 0 };
  // Two cycles, so a stop that straddles the cycle boundary is seen whole.
  for (let t = 0; t < 2 * cycleSeconds(w); t += dt) {
    const a = walkerPosition(w, t);
    const b = walkerPosition(w, t + dt);
    const still = Math.hypot(a[0] - b[0], a[2] - b[2]) < 0.01 * dt && Math.abs(a[2] - stallZ) <= FRONTAGE;
    run = still ? run + dt : 0;
    if (run > best.seconds) best = { seconds: run, end: t };
  }
  return best;
}

describe('makeCrowd', () => {
  it('is deterministic: the same seed gives the same crowd', () => {
    expect(makeCrowd(24, SEED)).toEqual(crowd);
    expect(makeCrowd(24, SEED + 1)).not.toEqual(crowd);
  });

  it('makes as many walkers as asked, of every variant', () => {
    expect(crowd).toHaveLength(24);
    expect(lite).toHaveLength(10);
    expect(new Set(crowd.map((w) => w.variant))).toEqual(new Set([0, 1, 2, 3]));
  });

  it('strolls: 0.8 to 1.1 m/s', () => {
    for (const w of crowd) {
      expect(w.speed).toBeGreaterThanOrEqual(0.8);
      expect(w.speed).toBeLessThanOrEqual(1.1);
    }
  });

  it('only stops at stalls on its own side of the street', () => {
    for (const w of crowd.filter((x) => x.stopAt)) expect(stalls.find((s) => s.id === w.stopAt)!.side).toBe(w.lane);
  });

  it('puts people at every stall on the full tier', () => {
    expect(stoppedAt(crowd)).toEqual(new Set(stalls.map((s) => s.id)));
  });

  it('puts people at the first three stalls on the lite tier', () => {
    const at = stoppedAt(lite);
    for (const id of ['le-tigre-cakes', 'questday', 'sakurai'] as StallId[]) expect(at.has(id)).toBe(true);
  });
});

describe.each(crowds)('walkers, %s', (_, walkers) => {
  it('keep to their lane, never near the centreline (|x| in [1.4, 2.4])', () => {
    expect(LANES).toEqual({ inner: 1.4, outer: 2.4 });
    for (const w of walkers) {
      for (let k = 0; k < 200; k++) {
        const [x, y] = walkerPosition(w, k * 1.37);
        expect(Math.abs(x)).toBeGreaterThanOrEqual(LANES.inner - 1e-9);
        expect(Math.abs(x)).toBeLessThanOrEqual(LANES.outer + 1e-9);
        expect(Math.sign(x)).toBe(w.lane === 'left' ? -1 : 1);
        expect(y).toBe(0);
      }
    }
  });

  it('loop: the street never empties', () => {
    for (const w of walkers) {
      for (const t of [0, 3.3, 17, 41.5]) {
        const a = walkerPosition(w, t);
        const b = walkerPosition(w, t + cycleSeconds(w));
        expect(Math.hypot(a[0] - b[0], a[2] - b[2])).toBeLessThan(1e-6);
      }
    }
  });

  it('never walk two people into each other on the street', () => {
    let closest = Infinity;
    for (let k = 0; k < 400; k++) {
      const at = walkers.map((w) => walkerPosition(w, k * 0.73));
      for (let i = 0; i < at.length; i++) {
        for (let j = i + 1; j < at.length; j++) {
          if (at[i][2] > OFFSTAGE_Z && at[j][2] > OFFSTAGE_Z) continue;
          closest = Math.min(closest, Math.hypot(at[i][0] - at[j][0], at[i][2] - at[j][2]));
        }
      }
    }
    // The placement samples every 0.4 s: allow the drift between samples.
    expect(closest).toBeGreaterThan(CLEARANCE - 0.1);
  });

  it('every stopper pauses about 4 s in front of its counter, facing it', () => {
    const stoppers = walkers.filter((w) => w.stopAt);
    expect(stoppers.length).toBeGreaterThan(0);
    for (const w of stoppers) {
      const stop = longestStop(w);
      expect(stop.seconds).toBeGreaterThan(STOP_SECONDS - 0.5);
      expect(stop.seconds).toBeLessThan(STOP_SECONDS + 0.5);
      // Mid-stop it faces its counter: the kit faces +X, and a turn by yaw maps +X to (cos, -sin) in (x, z).
      const pose = walkerPose(w, stop.end - STOP_SECONDS / 2);
      const toStall = Math.sign(stallPlacement(w.stopAt!).position[0]);
      expect(Math.cos(pose.yaw) * toStall).toBeGreaterThan(0.85);
      expect(pose.walking).toBe(0);
    }
  });

  it('turn smoothly: the heading never jumps between two frames', () => {
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    for (const w of walkers.slice(0, 6)) {
      let prev = walkerPose(w, 0).yaw;
      for (let t = 1 / 60; t < cycleSeconds(w); t += 1 / 60) {
        const yaw = walkerPose(w, t).yaw;
        expect(Math.abs(wrap(yaw - prev))).toBeLessThan(0.08);
        prev = yaw;
      }
    }
  });
});

describe('walkerPose', () => {
  it('needs no hidden state: a plain copy of a walker walks the same', () => {
    const w = crowd.find((x) => x.stopAt)!;
    const copy = JSON.parse(JSON.stringify(w)) as Walker;
    for (const t of [0, 12.3, 77, 140.2]) expect(walkerPosition(copy, t)).toEqual(walkerPosition(w, t));
  });
});

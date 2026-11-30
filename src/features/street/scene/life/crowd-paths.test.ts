import { describe, expect, it } from 'vitest';
import { stalls } from '@/content/stalls';
import { stallPlacement } from '../../layout';
import { CLEARANCE, LANES, OFFSTAGE_Z, STOP_SECONDS, cycleSeconds, makeCrowd, walkerPose, walkerPosition, type Walker } from './crowd-paths';

const crowd = makeCrowd(24, 1);

describe('makeCrowd', () => {
  it('is deterministic: the same seed gives the same crowd', () => {
    expect(makeCrowd(24, 1)).toEqual(crowd);
    expect(makeCrowd(24, 2)).not.toEqual(crowd);
  });

  it('makes as many walkers as asked, of every variant', () => {
    expect(crowd).toHaveLength(24);
    expect(new Set(crowd.map((w) => w.variant))).toEqual(new Set([0, 1, 2, 3]));
    expect(makeCrowd(10, 1)).toHaveLength(10);
  });

  it('strolls: 0.8 to 1.1 m/s', () => {
    for (const w of crowd) {
      expect(w.speed).toBeGreaterThanOrEqual(0.8);
      expect(w.speed).toBeLessThanOrEqual(1.1);
    }
  });

  it('only stops at stalls on its own side of the street', () => {
    const stoppers = crowd.filter((w) => w.stopAt);
    expect(stoppers.length).toBeGreaterThan(0);
    for (const w of stoppers) expect(stalls.find((s) => s.id === w.stopAt)!.side).toBe(w.lane);
  });
});

describe('walkerPosition', () => {
  it('keeps every walker in its lane, never near the centreline (|x| in [1.4, 2.4])', () => {
    expect(LANES).toEqual({ inner: 1.4, outer: 2.4 });
    for (const w of crowd) {
      for (let k = 0; k < 200; k++) {
        const t = k * 1.37;
        const [x, y] = walkerPosition(w, t);
        expect(Math.abs(x)).toBeGreaterThanOrEqual(LANES.inner - 1e-9);
        expect(Math.abs(x)).toBeLessThanOrEqual(LANES.outer + 1e-9);
        expect(Math.sign(x)).toBe(w.lane === 'left' ? -1 : 1);
        expect(y).toBe(0);
      }
    }
  });

  it('loops: the street never empties', () => {
    for (const w of crowd) {
      const c = cycleSeconds(w);
      for (const t of [0, 3.3, 17, 41.5]) {
        const a = walkerPosition(w, t);
        const b = walkerPosition(w, t + c);
        expect(Math.hypot(a[0] - b[0], a[2] - b[2])).toBeLessThan(1e-6);
      }
    }
  });

  it('pauses about 4 s at its stall, facing the counter', () => {
    const w = crowd.find((x) => x.stopAt)!;
    const stallZ = stallPlacement(w.stopAt!).position[2];
    const dt = 0.05;
    let run = 0;
    let best = 0;
    let at: number | null = null;
    for (let t = 0; t < cycleSeconds(w); t += dt) {
      const a = walkerPosition(w, t);
      const b = walkerPosition(w, t + dt);
      const still = Math.hypot(a[0] - b[0], a[2] - b[2]) < 0.01 * dt && Math.abs(a[2] - stallZ) < 2;
      run = still ? run + dt : 0;
      if (run > best) {
        best = run;
        at = t;
      }
    }
    expect(best).toBeGreaterThan(STOP_SECONDS - 0.5);
    expect(best).toBeLessThan(STOP_SECONDS + 0.5);
    // Mid-stop it faces its counter: the kit faces +X, and a turn by yaw maps +X to (cos, -sin) in (x, z).
    const pose = walkerPose(w, at! - STOP_SECONDS / 2);
    const toStall = Math.sign(stallPlacement(w.stopAt!).position[0]);
    expect(Math.cos(pose.yaw) * toStall).toBeGreaterThan(0.85);
    expect(pose.walking).toBe(0);
  });

  it('never walks two people into each other on the street', () => {
    let closest = Infinity;
    for (let k = 0; k < 400; k++) {
      const t = k * 0.73;
      const at = crowd.map((w) => walkerPosition(w, t));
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

  it('turns smoothly: the heading never jumps between two frames', () => {
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    for (const w of crowd.slice(0, 6) as Walker[]) {
      let prev = walkerPose(w, 0).yaw;
      for (let t = 1 / 60; t < cycleSeconds(w); t += 1 / 60) {
        const yaw = walkerPose(w, t).yaw;
        expect(Math.abs(wrap(yaw - prev))).toBeLessThan(0.08);
        prev = yaw;
      }
    }
  });
});

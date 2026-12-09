import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HANDOFF as PLAZA, POND } from './plaza';
import { KOI_POND } from './school';
import { DIVE, IMPACT_SPAN, RISE_S } from './diveTimeline';
import { NO_RETURN, RATES, createDiveDriver, type DiveMode } from './diveDriver';

/*
 * Task 9 fix round 1 ("interruptible at any moment"): the real per-frame driver the scene steps, driven with fixed
 * frame rates (30, 60, 120 Hz) and irregular frames, the pond closed (and opened again) at every moment in 20 ms
 * steps. Whatever the moment, the camera continues from its place, turn and speed: no frame moves, accelerates or
 * turns it more than the uninterrupted dive and swim up ever do; called off before the point of no return it never
 * goes under the water and nothing of the crossing shows; every value drawn eases, and the impact, once begun, runs
 * to its end.
 */
const cy = POND.centre[1];
const geometry = { centre: POND.centre, ra: POND.ra, rb: POND.rb, stones: KOI_POND.stones };
const fwd = (q: Quaternion) => new Vector3(0, 0, -1).applyQuaternion(q);
const right = (q: Quaternion) => new Vector3(1, 0, 0).applyQuaternion(q);
const deg = (a: Vector3, b: Vector3) => (Math.acos(Math.min(1, Math.max(-1, a.dot(b)))) * 180) / Math.PI;

function plaza(layout: 'desktop' | 'mobile') {
  const h = PLAZA[layout];
  const position = new Vector3(...h.position);
  const quaternion = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(position, new Vector3(...h.target), new Vector3(0, 1, 0)));
  return { position, quaternion };
}

/** A seeded run of frame lengths: fixed at a rate, or irregular (between 7 and 42 ms, a hitch now and then). */
function frames(kind: number | 'irregular', total: number): number[] {
  const out: number[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < total; ) {
    const dt = kind === 'irregular' ? (rnd() < 0.05 ? 0.06 + rnd() * 0.04 : 1 / 144 + rnd() * (1 / 24 - 1 / 144)) : 1 / kind;
    out.push(dt);
    t += dt;
  }
  return out;
}

interface Rec {
  t: number;
  dt: number;
  open: boolean;
  mode: DiveMode;
  p: Vector3;
  q: Quaternion;
  under: number;
  settled: number;
  burst: number;
  near: number;
  impactT: number;
  clock: number;
  content: boolean;
}

/** Drives the driver with any open/closed schedule (`isOpen(t)` at each frame's start). */
function driveBy(dts: number[], isOpen: (t: number) => boolean, layout: 'desktop' | 'mobile' = 'desktop', strike = { x: -1.6, z: -0.9 }) {
  const cam = plaza(layout);
  const d = createDiveDriver(geometry);
  const recs: Rec[] = [];
  let t = 0;
  for (const dt of dts) {
    const open = isOpen(t);
    t += dt;
    const o = d.step(dt, { open, camera: cam, strike });
    recs.push({ t, dt, open, mode: o.mode, p: o.active ? o.pos.clone() : cam.position.clone(), q: o.active ? o.quat.clone() : cam.quaternion.clone(), under: o.under, settled: o.settled, burst: o.burst, near: o.near, impactT: o.impactT, clock: o.clock, content: o.content });
  }
  return { recs, home: cam };
}

/** Drives the driver: open from t = 0, closed at `close`, opened again at `reopen` (s of wall clock). */
function drive(dts: number[], close: number | null, reopen: number | null = null, layout: 'desktop' | 'mobile' = 'desktop', strike = { x: -1.6, z: -0.9 }) {
  const cam = plaza(layout);
  const d = createDiveDriver(geometry);
  const recs: Rec[] = [];
  let t = 0;
  for (const dt of dts) {
    // (the input as it is at the frame's start: a close at a frame boundary takes effect there at any rate)
    const t0 = t;
    t += dt;
    const open = close === null || t0 < close - 1e-9 || (reopen !== null && t0 >= reopen - 1e-9);
    const o = d.step(dt, { open, camera: cam, strike });
    recs.push({ t, dt, open, mode: o.mode, p: o.active ? o.pos.clone() : cam.position.clone(), q: o.active ? o.quat.clone() : cam.quaternion.clone(), under: o.under, settled: o.settled, burst: o.burst, near: o.near, impactT: o.impactT, clock: o.clock, content: o.content });
  }
  return { recs, home: cam };
}

/** The worst per-frame change of a run: speed (m/s), acceleration (m/s²), turn (°/s), roll (°). */
function worst(recs: Rec[]) {
  let v = 0, a = 0, w = 0, roll = 0;
  let pv = new Vector3();
  for (let i = 1; i < recs.length; i++) {
    const r = recs[i], q = recs[i - 1];
    const vel = r.p.clone().sub(q.p).divideScalar(r.dt);
    v = Math.max(v, vel.length());
    if (i > 1) a = Math.max(a, vel.clone().sub(pv).length() / ((r.dt + q.dt) / 2));
    pv = vel;
    w = Math.max(w, deg(fwd(r.q), fwd(q.q)) / r.dt);
    roll = Math.max(roll, (Math.asin(Math.min(1, Math.abs(right(r.q).y))) * 180) / Math.PI);
  }
  return { v, a, w, roll };
}

// The designed moves, uninterrupted, finely sampled: the dive to its settled view, and the swim up from it.
const REF = (() => {
  const runs = (['desktop', 'mobile'] as const).map((layout) => drive(frames(480, 5), DIVE.end + 0.6, null, layout).recs);
  const w = runs.map(worst);
  return { v: Math.max(...w.map((x) => x.v)), a: Math.max(...w.map((x) => x.a)), w: Math.max(...w.map((x) => x.w)) };
})();
/** The bounds an interrupted run is held to: no harsher than the designed moves (a margin for coarse frames). */
const BOUND = { v: REF.v * 1.05, a: REF.a * 1.15, w: REF.w * 1.15 };
/**
 * Any sequence of opens and closes: a dive begun again from mid-air carries the camera's speed into its own swoop, so
 * speed may add up (up to ~1.6× the designed peak); what may never happen is a step. Speed, acceleration and turn are
 * held to fixed ceilings well under a step's (the N1 pop was 4-5 m in a frame: 250-320 m/s and ~8,000 m/s² at 60 Hz).
 */
const TOGGLE = { v: REF.v * 1.7, a: REF.a * 1.6, w: REF.w * 1.3 };

const RATES_LIST = [30, 60, 120, 'irregular'] as const;
const CLOSES = Array.from({ length: Math.round(DIVE.end / 0.02) + 1 }, (_, i) => +(i * 0.02).toFixed(2));

describe('the dive driver, interrupted at every moment', () => {
  it('the designed moves themselves: what the bounds are measured on', () => {
    // (the swoop is the fastest part: the plaza's camera is ~13 m up and ~23 m back)
    expect(REF.v).toBeGreaterThan(40);
    expect(REF.v).toBeLessThan(120);
    expect(REF.a).toBeLessThan(1200);
    expect(REF.w).toBeLessThan(400);
  });

  for (const rate of RATES_LIST) {
    it(`closed at any moment of the dive (every 20 ms) at ${rate} Hz: no step in place, speed or gaze, no roll`, () => {
      for (const close of CLOSES) {
        const { recs } = drive(frames(rate, close + 3.2), close);
        const w = worst(recs);
        const at = `closed at ${close} s`;
        expect(w.v, `${at}: speed`).toBeLessThanOrEqual(BOUND.v);
        expect(w.a, `${at}: acceleration`).toBeLessThanOrEqual(BOUND.a);
        expect(w.w, `${at}: turn`).toBeLessThanOrEqual(BOUND.w);
        expect(w.roll, `${at}: roll`).toBeLessThan(2);
        // and it gets home, at rest, as it looked
        const last = recs[recs.length - 1];
        expect(last.mode, at).toBe('idle');
      }
    }, 30_000);
  }

  /** Whether a run reached the point of no return while open (decided by its frames, at their ends). */
  const committed = (recs: Rec[]) => recs.some((r) => r.open && r.clock >= NO_RETURN);

  it.each(RATES_LIST)('called off before the point of no return, it never goes under and nothing of the crossing shows (%s Hz)', (rate) => {
    let n = 0;
    for (const close of CLOSES.filter((c) => c <= NO_RETURN + 0.04)) {
      const { recs } = drive(frames(rate, close + 3), close);
      if (committed(recs)) continue;
      n++;
      for (const r of recs) {
        expect(r.p.y, `closed at ${close} s, t ${r.t.toFixed(3)}`).toBeGreaterThan(cy + 0.3);
        expect(r.under).toBe(0);
        expect(r.burst).toBe(0);
        expect(r.impactT).toBeLessThan(IMPACT_SPAN[0]);
        expect(r.content).toBe(false);
      }
    }
    expect(n).toBeGreaterThan(50);
  }, 30_000);

  it.each(RATES_LIST)('closed after it, the entry completes (the impact runs its course) and turns into the swim up (%s Hz)', (rate) => {
    for (const close of CLOSES.filter((c) => c >= NO_RETURN - 0.04 && c <= DIVE.surface + 0.2)) {
      const { recs } = drive(frames(rate, close + 3), close);
      if (!committed(recs)) continue;
      // it went under, broke the surface again from below, and ended home
      expect(recs.some((r) => r.p.y < cy - 0.3), `closed at ${close}`).toBe(true);
      expect(recs.some((r) => r.mode === 'rise'), `closed at ${close}`).toBe(true);
      // every impact begun ran to its end, on its own clock (none vanished part way)
      let on = false, began = 0;
      for (const r of recs) {
        const now = r.impactT >= IMPACT_SPAN[0];
        if (now && !on) began = r.impactT;
        if (!now && on) expect(began).toBeLessThan(IMPACT_SPAN[0] + 0.05);
        if (on && !now) expect(recs[recs.indexOf(r) - 1].impactT, `closed at ${close}`).toBeGreaterThan(IMPACT_SPAN[1] - 0.05);
        on = now;
      }
    }
   }, 30_000);

  it.each(RATES_LIST)('every value drawn eases from where it is: none jumps in a frame (%s Hz)', (rate) => {
    for (const close of [...CLOSES, null]) {
      const { recs } = drive(frames(rate, (close ?? 2) + 3), close);
      for (let i = 1; i < recs.length; i++) {
        const r = recs[i], q = recs[i - 1], at = `closed at ${close}, t ${r.t.toFixed(3)}`;
        expect(Math.abs(r.under - q.under), at).toBeLessThanOrEqual(RATES.under * r.dt + 1e-9);
        expect(Math.abs(r.settled - q.settled), at).toBeLessThanOrEqual(RATES.settled * r.dt + 1e-9);
        expect(Math.abs(r.burst - q.burst), at).toBeLessThanOrEqual(RATES.burst * r.dt + 1e-9);
        expect(Math.abs(r.near - q.near), at).toBeLessThanOrEqual(RATES.near * r.dt + 1e-9);
      }
    }
   }, 30_000);

  it.each(RATES_LIST)('opened again on the way back at any moment (every 20 ms): it dives again from where it is, at once and smoothly (%s Hz)', (rate) => {
    const close = DIVE.end + 0.1;
    for (let k = 0; k * 0.02 < RISE_S; k++) {
      const reopen = close + 0.01 + k * 0.02;
      const { recs } = drive(frames(rate, reopen + 3), close, reopen);
      const w = worst(recs);
      const at = `opened again ${(reopen - close).toFixed(2)} s into the way back`;
      expect(w.v, at).toBeLessThanOrEqual(BOUND.v);
      expect(w.a, at).toBeLessThanOrEqual(BOUND.a);
      expect(w.w, at).toBeLessThanOrEqual(BOUND.w);
      // at once: never back on the plaza first; and it settles under the water again, the content shown
      // (from the first frame that is open again: the way back may have ended in the frame before it)
      const i = recs.findIndex((r, k) => k > 0 && r.open && !recs[k - 1].open);
      expect(recs.slice(i).some((r) => r.mode === 'idle'), at).toBe(false);
      expect(recs[recs.length - 1].content, at).toBe(true);
    }
   }, 30_000);

  it('called off and opened again: the dive turns back toward the water at once', () => {
    const { recs } = drive(frames(60, 4), 0.6, 0.75);
    const i = recs.findIndex((r, k) => k > 0 && r.open && !recs[k - 1].open);
    expect(recs.slice(i).some((r) => r.mode === 'idle')).toBe(false);
    expect(recs[recs.length - 1].content).toBe(true);
    expect(worst(recs).a).toBeLessThanOrEqual(BOUND.a);
  });

  it('the same moves at 30, 60, 120 Hz and with irregular frames: where the camera is at the same moments', () => {
    // closed at moments that are frame boundaries at every fixed rate (multiples of 1/30 s): called off mid-swoop,
    // committed just past the point, under the water, settled; and never closed
    for (const close of [0.5, 1.1, 1.4, 2.0, null]) {
      const at = (rate: (typeof RATES_LIST)[number]) => {
        const dts = frames(rate, 4.2);
        const { recs } = drive(dts, close);
        return { p: (t: number) => recs.reduce((best, r) => (Math.abs(r.t - t) < Math.abs(best.t - t) ? r : best)).p, maxDt: Math.max(...dts) };
      };
      const ref = at(120);
      for (const rate of [30, 60, 'irregular'] as const) {
        const run = at(rate);
        for (const t of [0.5, 1, 1.5, 2, 3, 4]) {
          // fixed rates: the same place to a centimetre; irregular frames: within what the camera moves in its longest
          // frame (its samples, and the frame that notices the close, fall at other moments)
          const tol = rate === 'irregular' ? BOUND.v * run.maxDt : 0.01;
          expect(run.p(t).distanceTo(ref.p(t)), `closed at ${close}, ${rate} Hz, t ${t}`).toBeLessThanOrEqual(tol);
        }
      }
    }
  });

  it('a speed step at the turn back is caught: the swim up carries the real speed (fix round 1, I2)', () => {
    // closed mid-swoop, the camera at full speed: the first frames of the way back move as fast as the last of the dive
    for (const close of [0.3, 0.4, 0.5, 0.6, 0.7]) {
      const { recs } = drive(frames(120, close + 3), close);
      const i = recs.findIndex((r) => !r.open);
      const v = (k: number) => recs[k].p.distanceTo(recs[k - 1].p) / recs[k].dt;
      expect(Math.abs(v(i + 1) - v(i - 1)), `closed at ${close}`).toBeLessThanOrEqual(BOUND.a * (2 / 120));
    }
  });

  // Fix round 2, N1: a dive opened again during the swim up and closed again soon after popped the camera 4-5 m in a
  // frame (its carried speed dropped). Swept over the whole way back and every second close after it.
  it.each([60, 120] as const)('closed, opened again on the way back and closed again at any moments: no step (%s Hz)', (rate) => {
    const close = DIVE.end + 0.1;
    for (let k = 0; k * 0.04 < RISE_S; k++) {
      const reopen = close + 0.01 + k * 0.04;
      for (const after of [0.02, 0.06, 0.1, 0.16, 0.22, 0.28, 0.4, 0.6, 0.9]) {
        const close2 = reopen + after;
        const { recs } = driveBy(frames(rate, close2 + 3.5), (t) => t < close - 1e-9 || (t >= reopen - 1e-9 && t < close2 - 1e-9));
        const w = worst(recs);
        const at = `opened again ${(reopen - close).toFixed(2)} s into the way back, closed ${after} s later`;
        expect(w.v, at).toBeLessThanOrEqual(TOGGLE.v);
        expect(w.a, at).toBeLessThanOrEqual(TOGGLE.a);
        expect(w.w, at).toBeLessThanOrEqual(TOGGLE.w);
        expect(recs[recs.length - 1].mode, at).toBe('idle');
      }
    }
  }, 60_000);

  // Toggling is what keeps finding seams: thousands of seeded open/close sequences at random moments, each held to
  // bounds on every frame's change of place, speed, gaze and every drawn value, and never idle while open.
  it.each([[60, 2000], [120, 1000]] as const)('any sequence of opens and closes (%s Hz, %s seeded runs): bounded on every frame', (rate, runs) => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let n = 0; n < runs; n++) {
      // toggles over 3 s at random gaps (20 ms to 1.2 s), then closed until it is home
      const toggles: number[] = [];
      for (let t = 0.02 + rnd() * 0.5; t < 3; t += 0.02 + rnd() * 1.18) toggles.push(t);
      const isOpen = (t: number) => (t >= 3 ? false : toggles.filter((x) => x <= t + 1e-9).length % 2 === 0);
      const { recs } = driveBy(frames(rate, 7), isOpen, n % 2 ? 'mobile' : 'desktop', { x: (rnd() - 0.5) * 6, z: (rnd() - 0.5) * 5 });
      const w = worst(recs);
      const at = `run ${n}: toggles ${toggles.map((x) => x.toFixed(2)).join(', ')}`;
      expect(w.v, at).toBeLessThanOrEqual(TOGGLE.v);
      expect(w.a, at).toBeLessThanOrEqual(TOGGLE.a);
      expect(w.w, at).toBeLessThanOrEqual(TOGGLE.w);
      expect(w.roll, at).toBeLessThan(2);
      for (let i = 1; i < recs.length; i++) {
        const r = recs[i], q = recs[i - 1];
        expect(Math.abs(r.under - q.under), at).toBeLessThanOrEqual(RATES.under * r.dt + 1e-9);
        expect(Math.abs(r.settled - q.settled), at).toBeLessThanOrEqual(RATES.settled * r.dt + 1e-9);
        expect(Math.abs(r.burst - q.burst), at).toBeLessThanOrEqual(RATES.burst * r.dt + 1e-9);
        // never an idle frame while the pond is open
        if (r.open && i > 1) expect(r.mode, `${at}, t ${r.t.toFixed(3)}`).not.toBe('idle');
      }
      expect(recs[recs.length - 1].mode, at).toBe('idle');
    }
  }, 120_000);
});

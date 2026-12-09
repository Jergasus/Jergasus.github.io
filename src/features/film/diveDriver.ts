import { Quaternion, Vector3 } from 'three';
import {
  DIVE, DIVE_LOOK, DIVE_SETTLED, IMPACT_SPAN, SPEED_GUARD, burstAt, createDivePath, createRise, divePose, entryPoint, prepareDive, prepareRise,
  risePose, rippleAt, riseAt,
} from './diveTimeline';

/*
 * The koi pond dive, frame by frame (Task 9 fix round 1: "interruptible at any moment"). One pure driver the scene
 * steps every frame with its dt and whether the pond is open; it returns the camera's pose and every value the
 * dive draws with. The scene holds no dive state of its own, so the tests drive this exact update loop.
 *
 * A close (Escape, the close, Back) at any moment continues from the camera's current place, orientation and speed:
 *  - before the point of no return (NO_RETURN, 120 ms before the surface, taken only while the pond is open) the dive
 *    is called off above the water: its own clock brakes (BRAKE) and runs back along the same path, so the camera
 *    pulls out of the fall and returns to the plaza along the way it came, never under the water; nothing of the
 *    crossing (the impact, the bubbles, the underwater shading) ever starts;
 *  - after it, the entry completes (the impact runs its course) and at HANDOFF, or at once if it is already past
 *    that, the swim up begins from the pose and the velocity the camera has (diveTimeline.ts prepareRise), one
 *    continuous arc under the water to the break of the surface and back to the plaza.
 * Re-opened on the way back: under the water, the camera glides back to its settled place; above it, a new dive
 * starts from where the camera is (to the point clicked), its speed carried over and blended out.
 * Every value drawn eases to its end from where it is (RATES), and the impact runs on its own clock to its end once
 * begun, so nothing pops on an interrupt.
 */

/** The point of no return (s on the dive's clock): from here, while open, the camera is committed to the water. */
export const NO_RETURN = DIVE.surface - 0.12;
/** A committed dive closed before this turns to the swim up here (the impact well under way, the camera under). */
export const HANDOFF = DIVE.surface + 0.15;
/** How hard a called-off dive brakes (m/s²), and how fast its clock then runs back (clock seconds per second). */
export const BRAKE = 250;
export const BACK_RATE = 1.15;
/** The slowest and quickest its clock's rate turns (per s). */
const TURN = [2, 12] as const;
/**
 * A carried-over speed is blended out as v t e^(-t/τ) (its effect never reverses, it only fades): τ at least
 * CARRY_TAU, longer for a high speed, so its braking (2v/τ at most) stays under CARRY_BRAKE m/s².
 */
export const CARRY_TAU = 0.08;
export const CARRY_BRAKE = 800;
/** The glide back to the settled place when re-opened under the water (s). */
export const RESETTLE_S = 0.55;
/** How fast each drawn value may change (per s): under water (hidden by the impact's skin), the settled fill, the bubbles, the water's liveliness. */
export const RATES = { under: 1 / 0.08, settled: 1 / 0.2, burst: 1 / 0.12, near: 1 / 0.25 } as const;

export type DiveMode = 'idle' | 'dive' | 'rise' | 'resettle';

export interface DiveOut {
  /** Whether the dive (or its way back) moves the camera this frame. */
  active: boolean;
  mode: DiveMode;
  pos: Vector3;
  quat: Quaternion;
  /** The dive's progress for the page (0 at the plaza .. DIVE.end settled; falling back to 0 on the way back). */
  clock: number;
  /** The panel's content shows (open and settled enough). */
  content: boolean;
  /** Under the water (0..1, eased), the settled fill, the bubbles, the water's liveliness. */
  under: number;
  settled: number;
  burst: number;
  burstT: number;
  near: number;
  /** The impact's own clock (s since the surface was broken; < IMPACT_SPAN[0] when none), and whether from below. */
  impactT: number;
  impactUp: boolean;
  /** The ring on the water, where it is (pond-relative), the drops thrown up and their clock. */
  ripple: number;
  ring: { x: number; z: number };
  drops: number;
  dropsT: number;
  /** This frame began a dive toward this entry (pond-relative): the scene scatters the koi from it. */
  started: { x: number; z: number } | null;
}

export interface DiveInput {
  /** The pond is open and the camera may dive (on the plaza, no story playing). */
  open: boolean;
  /** Where the camera is when it is not diving (the plaza's view): the dive starts there and returns there. */
  camera: { position: Vector3; quaternion: Quaternion };
  /** Where the water was struck (pond-relative), or null (its middle). */
  strike: { x: number; z: number } | null;
}

export interface PondGeometry {
  centre: readonly [number, number, number];
  ra: number;
  rb: number;
  stones: readonly (readonly [number, number, number])[];
}

const toward = (x: number, target: number, step: number) => (Math.abs(target - x) <= step ? target : x + Math.sign(target - x) * step);
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
function quintic(t: number, a: number, va: number, b: number, vb: number): number {
  const t2 = t * t, t3 = t2 * t, t4 = t3 * t, t5 = t4 * t;
  return (1 - 10 * t3 + 15 * t4 - 6 * t5) * a + (t - 6 * t3 + 8 * t4 - 3 * t5) * va + (-4 * t3 + 7 * t4 - 3 * t5) * vb + (10 * t3 - 15 * t4 + 6 * t5) * b;
}

export function createDiveDriver(pond: PondGeometry) {
  const [cx, cy, cz] = pond.centre;
  const centre = { x: cx, y: cy, z: cz };
  const settledPos = new Vector3(cx + DIVE_SETTLED[0], cy + DIVE_SETTLED[1], cz + DIVE_SETTLED[2]);
  const path = createDivePath();
  const rise = createRise();
  /** Where the dive returns to (the plaza's view when it began). */
  const home = { position: new Vector3(), quaternion: new Quaternion() };
  const entry = new Vector3();
  const look = new Vector3();
  const tmp = new Vector3();
  const tmp2 = new Vector3();
  const tq = new Quaternion();
  const breakAt = new Vector3();
  const prevPos = new Vector3();
  /** Whether this dive began at the plaza's view (else mid-way back: called off, it returns there straight). */
  let fromHome = true;
  let resettleFrom = 0;
  let mode: DiveMode = 'idle';
  let s = 0;
  let rate = 0;
  let turn: number = TURN[1];
  let committed = false;
  let riseR = 0;
  let riseFrom = 0;
  let strikeT = 0;
  let impactT = -Infinity;
  let impactUp = false;
  /** A carried-over velocity and how long it has been blending out. */
  const carry = { v: new Vector3(), t: Infinity, tau: CARRY_TAU };
  /** The glide back to the settled place. */
  const resettle = { t: 0, a: new Vector3(), va: new Vector3(), qa: new Quaternion() };
  const ch = { under: 0, settled: 0, burst: 0, near: 0 };
  const out: DiveOut = {
    active: false, mode: 'idle', pos: new Vector3(), quat: new Quaternion(), clock: 0, content: false, under: 0, settled: 0, burst: 0, burstT: 0, near: 0,
    impactT: -Infinity, impactUp: false, ripple: 0, ring: { x: 0, z: 0 }, drops: 0, dropsT: 0, started: null,
  };

  /** The dive's pose at clock c (no carry). */
  const diveAt = (c: number, p: Vector3, q: Quaternion) => divePose(Math.min(DIVE.end, Math.max(0, c)), path, p, q);
  /** The dive's path speed (m per second of its clock) at clock c. */
  const pathSpeed = (c: number) => {
    diveAt(c, tmp, tq);
    diveAt(c + 1e-3, tmp2, tq);
    return tmp2.distanceTo(tmp) / 1e-3;
  };

  /** The camera's pose and velocity this moment, as last drawn (the start of whatever comes next). */
  const velocity = new Vector3();

  function startDive(from: Vector3, fromQuat: Quaternion, strike: { x: number; z: number } | null, carried: Vector3 | null) {
    const e = entryPoint(strike ?? { x: 0, z: 0 }, pond.ra, pond.rb, pond.stones);
    entry.set(cx + e.x, cy, cz + e.z);
    look.set(0, 0, -1).applyQuaternion(fromQuat).multiplyScalar(4).add(from);
    prepareDive(path, from, look, entry, centre, fromQuat);
    mode = 'dive';
    s = 0;
    rate = 1;
    committed = false;
    strikeT = 0;
    if (carried && carried.lengthSq() > 1e-12) {
      carry.v.copy(carried);
      carry.t = 0;
      carry.tau = Math.max(CARRY_TAU, (2 * carried.length()) / CARRY_BRAKE);
    } else carry.t = Infinity;
    out.started = e;
  }

  function startRise() {
    // the swim up: from the pose and the velocity the camera has, breaking the surface a little toward the plaza
    tmp.set(home.position.x - out.pos.x, 0, home.position.z - out.pos.z);
    if (tmp.lengthSq() > 1e-9) tmp.normalize();
    let bx = out.pos.x - cx + tmp.x * 0.8, bz = out.pos.z - cz + tmp.z * 0.8;
    const be = Math.hypot(bx / pond.ra, bz / pond.rb);
    if (be > 0.75) {
      bx *= 0.75 / be;
      bz *= 0.75 / be;
    }
    breakAt.set(cx + bx, cy, cz + bz);
    prepareRise(rise, out.pos, velocity, out.quat, cy, breakAt, home.position, home.quaternion);
    riseFrom = mode === 'dive' ? s : riseFrom;
    riseR = 0;
    mode = 'rise';
  }

  /**
   * From the dive at clock c (its clock running at `r`) to the swim up, at the pose and velocity actually drawn there:
   * the path's, plus a carried-over speed still blending out (it is handed on, never dropped: fix round 2, N1). `dt`
   * is the frame's time up to that moment.
   */
  function handOver(c: number, r: number, dt: number) {
    s = c;
    diveAt(c, out.pos, out.quat);
    diveAt(c - 1e-3, tmp, tq);
    velocity.subVectors(out.pos, tmp).divideScalar(1e-3).multiplyScalar(r);
    if (Number.isFinite(carry.t)) {
      const t = carry.t + dt, k = Math.exp(-t / carry.tau);
      out.pos.addScaledVector(carry.v, t * k);
      velocity.addScaledVector(carry.v, k * (1 - t / carry.tau));
      carry.t = Infinity;
    }
    startRise();
  }

  function startResettle() {
    resettleFrom = out.clock;
    resettle.t = 0;
    resettle.a.copy(out.pos);
    resettle.va.copy(velocity);
    resettle.qa.copy(out.quat);
    mode = 'resettle';
  }

  return {
    get mode() {
      return mode;
    },
    step(dt: number, input: DiveInput): DiveOut {
      out.started = null;
      prevPos.copy(out.pos);
      const wasActive = mode !== 'idle';
      // ---- what to do
      if (mode === 'idle' && input.open) {
        home.position.copy(input.camera.position);
        home.quaternion.copy(input.camera.quaternion);
        out.pos.copy(home.position);
        out.quat.copy(home.quaternion);
        velocity.set(0, 0, 0);
        startDive(home.position, home.quaternion, input.strike, null);
        fromHome = true;
      } else if (mode === 'rise' && input.open) {
        if (out.pos.y < cy) startResettle();
        else {
          startDive(out.pos.clone(), out.quat.clone(), input.strike, velocity);
          fromHome = false;
        }
      }
      // ---- the clocks
      if (mode === 'dive') {
        const hand = Math.min(HANDOFF, DIVE.end);
        if (!input.open && committed && s >= hand) {
          // closed past the handoff (settled, or on the way there): the swim up starts here, now
          handOver(s, rate, 0);
          riseR = dt;
        } else {
          const want = input.open || committed ? 1 : -BACK_RATE;
          if (want < 0 && rate > 0 && turn === TURN[1]) turn = Math.min(TURN[1], Math.max(TURN[0], BRAKE / Math.max(1, pathSpeed(s))));
          if (want > 0) turn = TURN[1];
          // the rate turns linearly (integrated exactly), so the camera's speed along the path never steps
          const r0 = rate;
          const ramp = Math.min(dt, Math.abs(want - r0) / turn);
          const r1 = toward(r0, want, turn * dt);
          s += ((r0 + r1) / 2) * ramp + r1 * (dt - ramp);
          rate = r1;
          if (s >= DIVE.end) {
            s = DIVE.end;
            rate = Math.min(rate, 1);
          }
          // committed by a frame of the dive that reached the point while open (a dive called off as it brakes past
          // the point never goes in); decided at the frame's end, whatever its length
          if (input.open && s >= NO_RETURN) committed = true;
          if (!input.open && committed && s >= hand) {
            // the entry done: the swim up, from exactly the handoff, the rest of the frame spent in it
            const over = s - hand;
            handOver(hand, 1, dt - over);
            riseR = over;
          } else if (s <= 0 && rate <= 0) {
            s = 0;
            if (input.open) {
              // opened again as it got back: it stays a dive, its clock turning forward from here (never an idle frame
              // while the pond is open: fix round 2)
            } else if (fromHome) mode = 'idle';
            else {
              // a dive begun mid-way back, called off and back to where it began: straight on to the plaza, from the
              // pose and velocity drawn (its carried speed with it; fix round 2, N1)
              handOver(0, rate, dt);
              riseFrom = Math.max(riseFrom, 1e-3);
            }
          }
        }
      } else if (mode === 'rise') {
        riseR += dt;
        if (riseR >= rise.T) mode = 'idle';
      } else if (mode === 'resettle') {
        resettle.t += dt;
        if (resettle.t >= RESETTLE_S) {
          mode = 'dive';
          s = DIVE.end;
          rate = 1;
          committed = true;
        }
      }
      if (mode !== 'idle') strikeT += dt;
      // ---- the pose
      if (mode === 'dive') {
        diveAt(s, out.pos, out.quat);
        // (never cut off: it fades on its own, e^(-t/τ); a cut at 8τ was a 3 cm step for a fast carry)
        if (Number.isFinite(carry.t)) {
          // a carried-over speed, blended out: its offset v t e^(-t/τ) starts at the speed the camera had and fades
          carry.t += dt;
          out.pos.addScaledVector(carry.v, carry.t * Math.exp(-carry.t / carry.tau));
        }
      } else if (mode === 'rise') risePose(riseR, rise, out.pos, out.quat);
      else if (mode === 'resettle') {
        const u = Math.min(1, resettle.t / RESETTLE_S);
        const a = resettle.a, va = resettle.va;
        out.pos.set(
          quintic(u, a.x, va.x * RESETTLE_S, settledPos.x, 0),
          quintic(u, a.y, va.y * RESETTLE_S, settledPos.y, 0),
          quintic(u, a.z, va.z * RESETTLE_S, settledPos.z, 0),
        );
        out.quat.slerpQuaternions(resettle.qa, path.qLevel, smooth(0, 1, u));
      } else {
        out.pos.copy(wasActive ? home.position : input.camera.position);
        out.quat.copy(wasActive ? home.quaternion : input.camera.quaternion);
      }
      if (dt > 0 && (wasActive || mode !== 'idle')) velocity.subVectors(out.pos, prevPos).divideScalar(dt);
      if (velocity.length() > SPEED_GUARD) velocity.setLength(SPEED_GUARD);
      // ---- the crossing's impact, on its own clock once begun (it never stops part way)
      const broke = mode === 'rise' && rise.under;
      if (impactT >= IMPACT_SPAN[0] && impactT < IMPACT_SPAN[1]) impactT += dt;
      else {
        impactT = -Infinity;
        if (mode === 'dive' && committed && s - DIVE.surface >= IMPACT_SPAN[0] && s - DIVE.surface < IMPACT_SPAN[1]) {
          impactT = s - DIVE.surface;
          impactUp = false;
        } else if (broke && riseR - rise.T1 >= IMPACT_SPAN[0] && riseR - rise.T1 < IMPACT_SPAN[1]) {
          impactT = riseR - rise.T1;
          impactUp = true;
        }
      }
      const impactOn = impactT >= IMPACT_SPAN[0] && impactT < IMPACT_SPAN[1];
      // ---- the drawn values, each easing from where it is
      const below = impactOn ? (impactUp ? impactT < -0.04 : impactT >= -0.04) : mode !== 'idle' && out.pos.y < cy;
      ch.under = toward(ch.under, below ? 1 : 0, RATES.under * dt);
      const sinceBreak = broke ? riseR - rise.T1 : -1;
      const wantSettled = mode === 'dive' ? (committed ? smooth(DIVE.surface, DIVE.end, s) : 0) : mode === 'resettle' ? 1 : broke ? Math.max(0, 1 - riseR / rise.T1) : 0;
      ch.settled = toward(ch.settled, wantSettled, RATES.settled * dt);
      const wantBurst = impactOn && !impactUp ? burstAt(impactT) : mode === 'rise' && sinceBreak < 0 ? burstAt(riseR) : 0;
      ch.burst = toward(ch.burst, wantBurst, RATES.burst * dt);
      const wantNear = mode === 'dive' ? smooth(0.4, DIVE.surface, s) : mode === 'rise' ? Math.max(0, 1 - riseR / rise.T) : mode === 'resettle' ? 1 : 0;
      ch.near = toward(ch.near, wantNear, RATES.near * dt);
      // ---- the marks on the water
      const r = riseAt(sinceBreak);
      // (the strike's ring spreads on to its full reach and stays there while the dive runs: it never restarts)
      out.ripple = broke && sinceBreak >= 0 ? r.ripple : mode !== 'idle' ? rippleAt(strikeT) : 0;
      const ringAt = broke && sinceBreak >= 0 ? breakAt : entry;
      out.ring.x = ringAt.x - cx;
      out.ring.z = ringAt.z - cz;
      out.drops = broke ? r.drops : 0;
      out.dropsT = Math.max(0, sinceBreak);
      // ---- for the page
      out.mode = mode;
      out.active = mode !== 'idle';
      out.clock =
        mode === 'dive' ? s : mode === 'rise' ? riseFrom * Math.max(0, 1 - riseR / rise.T) : mode === 'resettle' ? resettleFrom + (DIVE.end - resettleFrom) * Math.min(1, resettle.t / RESETTLE_S) : 0;
      if (mode === 'idle') riseFrom = 0;
      out.content = mode === 'dive' && input.open && s >= DIVE.content;
      out.under = ch.under;
      out.settled = ch.settled;
      out.burst = ch.burst;
      out.burstT = impactOn && !impactUp ? impactT : riseR;
      out.near = ch.near;
      out.impactT = impactT;
      out.impactUp = impactUp;
      return out;
    },
  };
}

/** The settled underwater view's pitch (rad): where the water's gradient sits as designed. */
export const SETTLED_PITCH = Math.atan2(DIVE_LOOK[1] - DIVE_SETTLED[1], Math.hypot(DIVE_LOOK[0] - DIVE_SETTLED[0], DIVE_LOOK[2] - DIVE_SETTLED[2]));

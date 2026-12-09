import { Matrix4, Quaternion, Vector3 } from 'three';

/*
 * The dive into the koi pond (Task 9, owner: "más como tirarse de cabeza, y entrar perpendicularmente"), as a timeline
 * on its own clock (s since the water was struck). Pure: the scene reads it each frame (FilmScene.tsx).
 *   0 .. 0.18     the spring: the smallest rise and tip forward; the ripple ring starts where the water was struck and
 *                 the koi near it scatter
 *   0.1 .. 0.9    the swoop to straight over the struck point, the camera pitching over until it looks straight down
 *   0.9 .. 1.2    the drop along the surface's normal, accelerating, head first: through the surface at 1.2 seen
 *                 head-on (the impact quad, Impact.ts: the skin fills the view, a bright ring bursts out from the
 *                 centre, the bubbles stream out past the lens)
 *   1.2 .. 1.9    under the water: the drag slows it to a hair past its place (1.52) and it floats back; from 1.24 it
 *                 pitches back up from straight down to the level view the panel is laid over, a little past it and
 *                 back; the content arrives as the levelling settles (1.46)
 * The way back (prepareRise / risePose) is its own move, a swim up: from wherever the dive was (its place, its speed,
 * its heading) it tilts up, rises, breaks the surface from below and tips back to the plaza's view, in RISE_S.
 * Positions are world metres; orientations are quaternions (looking straight down never flips nor rolls).
 */

export const DIVE = {
  /** The spring (s): the rise and the tip forward peak here. */
  gather: 0.18,
  /** The move along the path starts here (s), from rest. */
  start: 0.1,
  /** Straight over the struck point, looking straight down (s). */
  top: 0.9,
  /** Through the surface (s). */
  surface: 1.2,
  /** The deepest, a hair past its place (s; a little later for a long way on under the water: DivePath.tDeep). */
  deepest: 1.52,
  /** Pitching back up to the level view (s). */
  level: [1.24, 1.86],
  /** The panel's content arrives (s). */
  content: 1.46,
  end: 1.9,
} as const;
/** The way back from the settled view (s): quicker than the dive. */
export const RISE_S = 1.1;
/** A dive closed before this (s on its clock) never went under: its way back breaks no surface. */
export const RISE_BREAK = DIVE.surface;

/** The spring: how high it rises (m) and how far it tips forward (rad) at DIVE.gather. */
export const GATHER_RISE = 0.25;
export const GATHER_TIP = (8 * Math.PI) / 180;
/** Its speed straight over the struck point (m/s), and the most it carries through the surface. */
export const TOP_SPEED = 8;
export const SURFACE_SPEED = { min: 9, max: 22 };
/** How far under the struck point the straight drop goes before it curves on to its place (m). */
export const DROP_UNDER = 0.8;
/** How far past its settled place it sinks before floating back (m, along the last heading: down). */
export const BUOY_M = 0.14;
/** How far it pitches past the level view before settling (a share of the turn). */
export const LEVEL_OVER = 0.05;

/** The settled place under the water, and where it looks from there (from the pond's centre at the water's height). */
export const DIVE_SETTLED = [0, -1.15, 1.9] as const;
export const DIVE_LOOK = [0, -0.15, -2.6] as const; // a little up: the surface and the koi against it

export interface V3 {
  x: number;
  y: number;
  z: number;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const UP = new Vector3(0, 1, 0);
const m4 = new Matrix4();
const ta = new Vector3();
const tb = new Vector3();
const tq = new Quaternion();

/** A camera's orientation looking from `from` toward `to`, its up toward `up` (no roll). */
function lookQuat(out: Quaternion, from: V3, to: V3, up: Vector3 = UP): Quaternion {
  ta.set(from.x, from.y, from.z);
  tb.set(to.x, to.y, to.z);
  return out.setFromRotationMatrix(m4.lookAt(ta, tb, up));
}

/** From a toward b by w (0..1, a little past 1 allowed: an overshoot along the same turn). */
function turn(out: Quaternion, a: Quaternion, b: Quaternion, w: number): Quaternion {
  if (w <= 0) return out.copy(a);
  if (w === 1) return out.copy(b);
  // the turn from a to b as an axis and angle, scaled
  tq.copy(a).invert().multiply(b);
  if (tq.w < 0) tq.set(-tq.x, -tq.y, -tq.z, -tq.w);
  const angle = 2 * Math.acos(Math.min(1, tq.w));
  const s = Math.sqrt(Math.max(0, 1 - tq.w * tq.w));
  if (s < 1e-9 || angle < 1e-9) return out.copy(a);
  const half = (angle * w) / 2;
  const k = Math.sin(half) / s;
  tq.set(tq.x * k, tq.y * k, tq.z * k, Math.cos(half));
  return out.copy(a).multiply(tq);
}

/** A cubic piece: its four points and its length tabled against its parameter. */
interface Piece {
  p: [Vector3, Vector3, Vector3, Vector3];
  arc: Float64Array;
  len: number;
}
const ARC_N = 256;
const piece = (): Piece => ({ p: [new Vector3(), new Vector3(), new Vector3(), new Vector3()], arc: new Float64Array(ARC_N + 1), len: 0 });
const bez = (u: number, a: number, b: number, c: number, d: number) => {
  const w = 1 - u;
  return w * w * w * a + 3 * w * w * u * b + 3 * w * u * u * c + u * u * u * d;
};
function tablePiece(pc: Piece) {
  const [a, b, c, d] = pc.p;
  pc.arc[0] = 0;
  let px = a.x, py = a.y, pz = a.z;
  for (let i = 1; i <= ARC_N; i++) {
    const u = i / ARC_N;
    const x = bez(u, a.x, b.x, c.x, d.x), y = bez(u, a.y, b.y, c.y, d.y), z = bez(u, a.z, b.z, c.z, d.z);
    pc.arc[i] = pc.arc[i - 1] + Math.hypot(x - px, y - py, z - pz);
    px = x; py = y; pz = z;
  }
  pc.len = pc.arc[ARC_N];
}
function pointOn(pc: Piece, d: number, out: V3) {
  const { arc } = pc;
  let lo = 0, hi = ARC_N;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (arc[m] <= d) lo = m;
    else hi = m;
  }
  const seg = arc[hi] - arc[lo];
  const u = Math.min(1, Math.max(0, (lo + (seg > 0 ? (d - arc[lo]) / seg : 0)) / ARC_N));
  const [a, b, c, e] = pc.p;
  out.x = bez(u, a.x, b.x, c.x, e.x);
  out.y = bez(u, a.y, b.y, c.y, e.y);
  out.z = bez(u, a.z, b.z, c.z, e.z);
}

/** One dive: its path (the swoop, the straight drop, the curve on to its place), its timing and its orientations. */
export interface DivePath {
  swoop: Piece;
  drop: Piece;
  under: Piece;
  /** Where the path is at its turns (m along it), and its speeds there (m/s). */
  dTop: number;
  dSurface: number;
  dEnd: number;
  /** Its speed straight over the struck point (TOP_SPEED, less after a short swoop) and through the surface (m/s). */
  vTop: number;
  vSurface: number;
  /** When it is deepest (s): DIVE.deepest, later for a long way on under the water (so it never brakes harder). */
  tDeep: number;
  /** The camera's start, the tip, straight down, the settled level view. */
  q0: Quaternion;
  qTip: Quaternion;
  qDown: Quaternion;
  qLevel: Quaternion;
  /** Where the water was struck (the pond's surface height): the drop goes straight down through it. */
  strike: Vector3;
}
export const createDivePath = (): DivePath => ({
  swoop: piece(), drop: piece(), under: piece(), dTop: 0, dSurface: 0, dEnd: 0, vTop: TOP_SPEED, vSurface: 0, tDeep: DIVE.deepest,
  q0: new Quaternion(), qTip: new Quaternion(), qDown: new Quaternion(), qLevel: new Quaternion(), strike: new Vector3(),
});

/** How high over the struck point the drop starts (m): its timing carries it there at TOP_SPEED, at vSurface below. */
const dropHeight = (vTop: number, vSurface: number) => ((vTop + vSurface) / 2) * (DIVE.surface - DIVE.top);

/**
 * Sets a dive: from the camera (where it looks), a swoop to straight over the struck point (on the water), arriving
 * heading straight down, the drop through the surface along its normal, then a curve on to the settled place under
 * the pond's centre, arriving from above (the overshoot sinks past it and floats back).
 */
export function prepareDive(path: DivePath, from: V3, fromLook: V3, strike: V3, centre: V3, fromQuat?: Quaternion): DivePath {
  path.strike.set(strike.x, strike.y, strike.z);
  // under the water first: its length sets the speed through the surface (slowing from it to rest by DIVE.deepest)
  const settled = { x: centre.x + DIVE_SETTLED[0], y: centre.y + DIVE_SETTLED[1], z: centre.z + DIVE_SETTLED[2] };
  const [u0, u1, u2, u3] = path.under.p;
  u0.set(strike.x, strike.y - DROP_UNDER, strike.z);
  // (a long first reach straight down: the turn toward its place is gentle at the speed it carries through the
  // surface; a short one turned it at ~3,600 m/s² there: fix round 1)
  u1.set(strike.x, strike.y - DROP_UNDER - 2.2, strike.z);
  u2.set(settled.x, settled.y + 0.9, settled.z);
  u3.set(settled.x, settled.y, settled.z);
  tablePiece(path.under);
  const rest = DROP_UNDER + path.under.len + BUOY_M;
  path.vSurface = Math.min(SURFACE_SPEED.max, Math.max(SURFACE_SPEED.min, rest / (0.5 * (DIVE.deepest - DIVE.surface))));
  // (a slowing that covers its way at an even rate of braking: rest = v T / 2)
  path.tDeep = Math.min(DIVE.end - 0.3, DIVE.surface + Math.max(DIVE.deepest - DIVE.surface, rest / (0.5 * path.vSurface)));
  // the drop and the swoop to its top: built twice when the swoop is short (a dive begun again just over the water):
  // it then arrives slower, so it never runs back along its path to make up the speed (fix round 1)
  path.vTop = TOP_SPEED;
  let h = 0;
  for (let pass = 0; pass < 2; pass++) {
    h = dropHeight(path.vTop, path.vSurface);
    // the drop: straight down from h over the struck point to DROP_UNDER under it
    const [d0, d1, d2, d3] = path.drop.p;
    d0.set(strike.x, strike.y + h, strike.z);
    d3.copy(u0);
    d1.lerpVectors(d0, d3, 1 / 3);
    d2.lerpVectors(d0, d3, 2 / 3);
    tablePiece(path.drop);
    // the swoop: from the camera, out toward the point, arriving over it heading straight down
    const [s0, s1, s2, s3] = path.swoop.p;
    s0.set(from.x, from.y, from.z);
    s3.copy(d0);
    const reach = s0.distanceTo(s3);
    ta.set(s3.x - s0.x, 0, s3.z - s0.z);
    if (ta.lengthSq() > 1e-9) ta.normalize();
    // (from below the top, a dive begun again just over the water climbs first, so it turns over the top on a broad arc,
    // never a tight hook: fix round 2)
    s1.copy(s0).addScaledVector(ta, 0.3 * reach).addScaledVector(UP, Math.max(0, s3.y + 1.5 - s0.y));
    s2.copy(s3).addScaledVector(UP, Math.max(1.5, 0.3 * reach));
    tablePiece(path.swoop);
    const fits = (1.6 * path.swoop.len) / (DIVE.top - DIVE.start);
    if (fits >= path.vTop) break;
    path.vTop = fits;
  }
  path.dTop = path.swoop.len;
  path.dSurface = path.dTop + h;
  path.dEnd = path.dTop + path.drop.len + path.under.len;
  // the orientations: the start (no roll), tipped forward, straight down with its top toward where it was looking,
  // and the settled level view
  // (a dive begun again mid-way back starts from the camera exactly as it is turned: fromQuat)
  if (fromQuat) path.q0.copy(fromQuat);
  else lookQuat(path.q0, from, fromLook);
  path.qTip.copy(path.q0).multiply(tq.setFromAxisAngle(ta.set(1, 0, 0), -GATHER_TIP));
  if (fromQuat) {
    tb.set(0, 0, -1).applyQuaternion(fromQuat);
    tb.y = 0;
  } else tb.set(fromLook.x - from.x, 0, fromLook.z - from.z);
  if (tb.lengthSq() < 1e-9) tb.set(0, 0, -1);
  tb.normalize();
  const hf = new Vector3().copy(tb);
  lookQuat(path.qDown, { x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }, hf);
  lookQuat(path.qLevel, settled, { x: centre.x + DIVE_LOOK[0], y: centre.y + DIVE_LOOK[1], z: centre.z + DIVE_LOOK[2] });
  return path;
}

/**
 * A quintic piece over t in 0..1 from distance a (speed va, no acceleration) to b (speed vb, no acceleration); speeds in
 * distance per unit t. Pieces meeting with the same speed and none: no step in speed anywhere (C²).
 */
function quintic(t: number, a: number, va: number, b: number, vb: number): number {
  const t2 = t * t, t3 = t2 * t, t4 = t3 * t, t5 = t4 * t;
  return (1 - 10 * t3 + 15 * t4 - 6 * t5) * a + (t - 6 * t3 + 8 * t4 - 3 * t5) * va + (-4 * t3 + 7 * t4 - 3 * t5) * vb + (10 * t3 - 15 * t4 + 6 * t5) * b;
}

/** How far along the dive's path at clock s (m; past its end in the overshoot, straight down). */
export function diveDistance(s: number, path: DivePath): number {
  if (s <= DIVE.start) return 0;
  if (s >= DIVE.end) return path.dEnd;
  if (s <= DIVE.top) {
    const T = DIVE.top - DIVE.start;
    return quintic((s - DIVE.start) / T, 0, 0, path.dTop, path.vTop * T);
  }
  if (s <= DIVE.surface) {
    const T = DIVE.surface - DIVE.top;
    return quintic((s - DIVE.top) / T, path.dTop, path.vTop * T, path.dSurface, path.vSurface * T);
  }
  if (s <= path.tDeep) {
    const T = path.tDeep - DIVE.surface;
    return quintic((s - DIVE.surface) / T, path.dSurface, path.vSurface * T, path.dEnd + BUOY_M, 0);
  }
  return quintic((s - path.tDeep) / (DIVE.end - path.tDeep), path.dEnd + BUOY_M, 0, path.dEnd, 0);
}

/** The spring's lift (0..1, peaking at DIVE.gather, gone by twice that). */
const lift = (s: number) => (s <= 0 || s >= 2 * DIVE.gather ? 0 : Math.sin((Math.PI * s) / (2 * DIVE.gather)) ** 2);

/** The level turn's progress (0..1 with a slight overshoot past 1 before settling; no step in its rate at either end). */
export function levelTurn(s: number): number {
  const [a, b] = DIVE.level;
  const q = clamp01((s - a) / (b - a));
  // (a smoothstep, and a bump q³(1-q)² that peaks past it near q 0.8: flat at both ends)
  return q * q * (3 - 2 * q) + (LEVEL_OVER / 0.00667) * q * q * q * (1 - q) * (1 - q);
}

/** The camera's place and orientation at clock s on a prepared dive (written into pos and quat; no allocation). */
export function divePose(s: number, path: DivePath, pos: V3, quat: Quaternion): void {
  const d = diveDistance(s, path);
  if (d <= path.dTop) pointOn(path.swoop, d, pos);
  else if (d <= path.dTop + path.drop.len) pointOn(path.drop, d - path.dTop, pos);
  else if (d <= path.dEnd) pointOn(path.under, d - path.dTop - path.drop.len, pos);
  else {
    // the overshoot: on down past the settled place
    const e = path.under.p[3];
    pos.x = e.x;
    pos.y = e.y - (d - path.dEnd);
    pos.z = e.z;
  }
  pos.y += GATHER_RISE * lift(s);
  if (s <= DIVE.gather) quat.slerpQuaternions(path.q0, path.qTip, smooth(0, DIVE.gather, s));
  else if (s <= DIVE.top) quat.slerpQuaternions(path.qTip, path.qDown, smooth(DIVE.gather, DIVE.top, s));
  else if (s <= DIVE.level[0]) quat.copy(path.qDown);
  else turn(quat as Quaternion, path.qDown, path.qLevel, levelTurn(s));
}

export interface DiveFrame {
  /** The ripple ring from where the water was struck (0..1 out, then gone). */
  ripple: number;
  /** How near the surface the fall has come (0..1): how alive the water is under the camera. */
  near: number;
  /** Seconds since the camera went through the surface (negative before): the impact's own clock. */
  impact: number;
  /** The bubbles streaming out past the lens after the crossing (0..1). */
  burst: number;
  /** The underwater view (0 above .. 1 under), as the timeline has it (the scene keys it on the camera's place). */
  under: number;
  /** How settled the underwater view is (0 at the surface .. 1 there). */
  sink: number;
  /** The panel's content shows. */
  content: boolean;
}

export function diveAt(s: number, out?: DiveFrame): DiveFrame {
  const f = out ?? { ripple: 0, near: 0, impact: -1, burst: 0, under: 0, sink: 0, content: false };
  f.ripple = s <= 0 || s >= DIVE.surface ? 0 : rippleAt(s);
  f.near = smooth(0.4, DIVE.surface, s);
  f.impact = s - DIVE.surface;
  f.burst = burstAt(f.impact);
  f.under = s >= DIVE.surface ? 1 : 0;
  f.sink = s <= DIVE.surface ? 0 : smooth(DIVE.surface, DIVE.end, s);
  f.content = s >= DIVE.content;
  return f;
}

/** The bubbles streaming out past the lens, t s after the surface was broken (0..1; none before, gone by 0.8 s). */
/** The crossing's impact (Impact.ts) is drawn from this long before the surface to this long after it (s). */
export const IMPACT_SPAN = [-0.11, 0.45] as const;

export function burstAt(t: number): number {
  return t <= 0 || t >= 0.8 ? 0 : Math.sin((Math.PI * t) / 0.8) ** 0.5;
}

/** How long the rise's drops fly (s). */
export const DROPS_S = 0.5;

/** Breaking the surface on the way back, t s ago: the ripple ring spreading from there, and a few drops thrown up. */
export function riseAt(since: number): { ripple: number; drops: number } {
  if (since < 0) return { ripple: 0, drops: 0 };
  return { ripple: rippleAt(since), drops: since <= DROPS_S ? 1 : 0 };
}

/**
 * A ripple ring's spread (0..1 of its reach) t s after the water was broken: fast at first, slowing as it spreads,
 * as a real one does, over 0.9 s.
 */
export function rippleAt(t: number): number {
  const k = Math.min(1, Math.max(0, t / 0.9));
  return 1 - (1 - k) * (1 - k);
}

/* ------------------------------------------------------------------------------------------------ the way back */

/** The swim up's share before it breaks the surface (of RISE_S), its speed there (m/s, up), and how far up it looks. */
export const RISE_BREAK_AT = 0.42;
export const RISE_UP_SPEED = 5.5;
/**
 * A guard on the speed carried into the way back (m/s), far above any the dive reaches (its swoop peaks near 75 m/s):
 * only an absurd value (a broken frame) is ever reined in. The real velocity is carried (fix round 1, I2).
 */
export const SPEED_GUARD = 400;
/** How far up it looks through the water as it rises (the rise over 1 m ahead: ~31°), and how soon after breaking the
 * surface it is back at the plaza's view (a share of what is left: never gazing up into the plaza's tree). */
export const RISE_LOOK_UP = 0.6;
export const RISE_TIP = 0.55;

/** A way back: two Hermite pieces (to the break, then to the plaza) or one (closed before going under). */
export interface RisePath {
  under: boolean;
  T: number;
  T1: number;
  a: Vector3;
  va: Vector3;
  b: Vector3;
  vb: Vector3;
  c: Vector3;
  qa: Quaternion;
  qUp: Quaternion;
  qEnd: Quaternion;
}
export const createRise = (): RisePath => ({
  under: false, T: RISE_S, T1: 0, a: new Vector3(), va: new Vector3(), b: new Vector3(), vb: new Vector3(), c: new Vector3(),
  qa: new Quaternion(), qUp: new Quaternion(), qEnd: new Quaternion(),
});

/**
 * Sets the way back from where the camera is (its place, its velocity, its orientation) to the plaza's view it left
 * (end, endQuat). Under the water: it tilts up and swims up, breaking the surface at `breakAt` (on the water, toward
 * the plaza), then tips back to the plaza's view. Above it (a dive closed early): straight back, as quick as the way
 * is short.
 */
export function prepareRise(r: RisePath, at: V3, vel: V3, quat: Quaternion, surfaceY: number, breakAt: V3, end: V3, endQuat: Quaternion): RisePath {
  r.a.set(at.x, at.y, at.z);
  r.va.set(vel.x, vel.y, vel.z);
  if (r.va.length() > SPEED_GUARD) r.va.setLength(SPEED_GUARD);
  r.c.set(end.x, end.y, end.z);
  r.qa.copy(quat);
  r.qEnd.copy(endQuat);
  r.under = at.y < surfaceY;
  if (r.under) {
    r.T = RISE_S;
    r.T1 = RISE_BREAK_AT * RISE_S;
    r.b.set(breakAt.x, surfaceY, breakAt.z);
    // up through the surface, already drifting toward the plaza
    ta.set(end.x - breakAt.x, 0, end.z - breakAt.z);
    if (ta.lengthSq() > 1e-9) ta.normalize();
    r.vb.copy(ta).multiplyScalar(1.5).addScaledVector(UP, RISE_UP_SPEED);
    // looking up through the water as it rises (the way it faced, tilted up)
    const fwd = tb.set(0, 0, -1).applyQuaternion(quat);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-9) fwd.set(-ta.x, 0, -ta.z);
    fwd.normalize();
    lookQuat(r.qUp, r.b, { x: r.b.x + fwd.x, y: r.b.y + RISE_LOOK_UP, z: r.b.z + fwd.z });
  } else {
    r.T = Math.min(RISE_S, Math.max(0.45, 0.35 + r.a.distanceTo(r.c) / 20));
    r.T1 = 0;
  }
  return r;
}

/**
 * A piece in time (t in 0..T) from p0 with velocity v0 to p1 with velocity v1, with no acceleration at either end
 * (quintic Hermite): it meets the next piece with the same speed and eases to rest at the plaza.
 */
function hermite(t: number, T: number, p0: Vector3, v0: Vector3, p1: Vector3, v1: Vector3, out: V3) {
  const u = clamp01(t / T);
  out.x = quintic(u, p0.x, v0.x * T, p1.x, v1.x * T);
  out.y = quintic(u, p0.y, v0.y * T, p1.y, v1.y * T);
  out.z = quintic(u, p0.z, v0.z * T, p1.z, v1.z * T);
}
const ZERO = new Vector3();

/** The camera on the way back, t s into it (written into pos and quat; no allocation). */
export function risePose(t: number, r: RisePath, pos: V3, quat: Quaternion): void {
  if (!r.under) {
    hermite(t, r.T, r.a, r.va, r.c, ZERO, pos);
    quat.slerpQuaternions(r.qa, r.qEnd, smooth(0, r.T, t));
    return;
  }
  if (t <= r.T1) {
    hermite(t, r.T1, r.a, r.va, r.b, r.vb, pos);
    quat.slerpQuaternions(r.qa, r.qUp, smooth(0, r.T1, t));
  } else {
    hermite(t - r.T1, r.T - r.T1, r.b, r.vb, r.c, ZERO, pos);
    quat.slerpQuaternions(r.qUp, r.qEnd, smooth(r.T1, r.T1 + RISE_TIP * (r.T - r.T1), t));
  }
}

/* ------------------------------------------------------------------------------------------------ the entry point */

/** How far toward the rim the entry may go (a share of the pond's half-axes), and its clearance round a stone (m). */
export const ENTRY_EDGE = 0.6;
export const ENTRY_STONE = 1.1;

/**
 * Where a dive goes in, for a click at (x, z): inside the pond within ENTRY_EDGE of its half-axes (the drop never
 * grazes the rim) and at least ENTRY_STONE clear of every stepping stone (x, z, radius), pond-relative in and out:
 * the click itself when it is such a place, else the nearest one (on a 5 cm grid). Pure.
 */
export function entryPoint(at: { x: number; z: number }, ra: number, rb: number, stones: readonly (readonly [number, number, number])[]): { x: number; z: number } {
  const ok = (x: number, z: number) => Math.hypot(x / ra, z / rb) <= ENTRY_EDGE + 1e-9 && stones.every(([sx, sz, r]) => Math.hypot(x - sx, z - sz) >= r + ENTRY_STONE - 1e-9);
  if (ok(at.x, at.z)) return { x: at.x, z: at.z };
  let best = { x: 0, z: 0 }, bd = Infinity;
  const step = 0.05;
  for (let x = -ra * ENTRY_EDGE; x <= ra * ENTRY_EDGE; x += step)
    for (let z = -rb * ENTRY_EDGE; z <= rb * ENTRY_EDGE; z += step) {
      if (!ok(x, z)) continue;
      const d = (x - at.x) ** 2 + (z - at.z) ** 2;
      if (d < bd) {
        bd = d;
        best = { x, z };
      }
    }
  return best;
}

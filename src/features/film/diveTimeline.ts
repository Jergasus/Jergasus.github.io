/*
 * The dive into the koi pond (Task 5f, owner: "mejorar la animación de meterse dentro del agua"), as a timeline on
 * its own clock (s since the water was struck). Pure: the scene reads it each frame (FilmScene.tsx).
 *   0 .. 0.15     anticipation: a ripple ring spreads from where the water was struck, the koi near it scatter
 *   0.15 .. 1.9   the camera's one move (divePose): a single curve from where it was, over the struck point, through
 *                 the surface at speed and on to its settled place, on one timing curve, a small buoyant overshoot
 *                 added as it settles (Task 6c: no stop, no step and no whip of the gaze at the waterline)
 *   1.0 .. 1.38   the crossing: a wavy waterline sweeps up the view, a burst of bubbles streams up past the camera;
 *                 the scene turns to its underwater view while the line still covers it, the camera going under then
 *   1.38 .. 1.9   the settle; the content arrives as it begins
 * The way back is the same timeline run backwards and quicker (DIVE.end in ~1.1 s): rise, the waterline sweeping
 * down, the plaza. Either way it can turn round wherever it is.
 */

export const DIVE = { fall: [0.15, 1.15], cross: [1.0, 1.38], settle: [1.38, 1.9], end: 1.9 } as const;
/** The way back: the whole timeline in this long (s). */
export const SURFACE_S = 1.1;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export interface DiveFrame {
  /** The ripple ring from where the water was struck (0..1 out, then gone). */
  ripple: number;
  /** How far toward the water (0..1): how alive the water is under the camera. */
  fall: number;
  /** The waterline's sweep up the view (0 none .. 1 past the top), and the burst of bubbles (0..1). */
  cross: number;
  burst: number;
  /** The underwater view (0 above .. 1 under): it changes while the waterline still covers the view. */
  under: number;
  /** How deep it has sunk into its settled place (0 at the surface .. 1 there, past 1 in the overshoot). */
  sink: number;
  /** The panel's content shows. */
  content: boolean;
}

/** Where the fall passes over the struck point (x, y up, z toward the camera; m, from the point at the water's height). */
export const DIVE_ARC = { over: [0, 3.2, 1.4] } as const;
/** The settled place under the water, and where it looks from there (from the pond's centre at the water's height). */
export const DIVE_SETTLED = [0, -1.15, 1.9] as const;
export const DIVE_LOOK = [0, -0.15, -2.6] as const; // a little up: the surface and the koi against it
/**
 * Where the gaze aims through the fall: past and under the struck point (from it). A point the camera never reaches,
 * so its direction converges and never flips (motion audit 1: it used to aim at the point itself, and whipped round
 * as the camera passed over it).
 */
export const DIVE_GAZE = [0, -0.6, -3.0] as const;
/**
 * The move (s): one curve from 0.15 to 1.9, travelled at a speed that rises from rest, carries the camera through the
 * surface at DIVE_SURFACE_AT (under the waterline, as the view turns under), sinks it a little past its settled place
 * (a buoyant overshoot, at DIVE_DEEPEST) and floats it back. Its place along the curve is a C² profile of distance in
 * time: quintic pieces meeting with the same speed and no acceleration, so there is no step in speed anywhere.
 */
export const DIVE_MOVE = [0.15, 1.9] as const;
export const DIVE_SURFACE_AT = 1.36;
export const DIVE_DEEPEST = 1.66;
/** Its speed as it breaks the surface (m/s), at most: the plunge is felt, then it slows into the settle. */
export const SURFACE_SPEED = 6;
/** How far past its settled place it sinks before floating back (m, along the curve's last heading). */
export const BUOY_M = 0.14;

export interface V3 {
  x: number;
  y: number;
  z: number;
}
/** How finely the curve's length is tabled (its arc length against its parameter). */
const ARC_N = 96;
/** One dive's curve (a cubic Bézier from the camera to its settled place) and its gaze, set once as it starts. */
export interface DivePath {
  p0: V3;
  p1: V3;
  p2: V3;
  p3: V3;
  look0: V3;
  gaze: V3;
  look2: V3;
  /** The settle's heading (the curve's at its end, unit): the overshoot is along it. */
  dir: V3;
  /** The curve's length up to each tabled parameter, its whole length, the length at the surface, the speed there. */
  arc: Float64Array;
  len: number;
  atSurface: number;
  vSurface: number;
}
const v3 = (): V3 => ({ x: 0, y: 0, z: 0 });
export const createDivePath = (): DivePath => ({
  p0: v3(), p1: v3(), p2: v3(), p3: v3(), look0: v3(), gaze: v3(), look2: v3(), dir: v3(),
  arc: new Float64Array(ARC_N + 1), len: 0, atSurface: 0, vSurface: 0,
});

const bez = (u: number, a: number, b: number, c: number, d: number) => {
  const w = 1 - u;
  return w * w * w * a + 3 * w * w * u * b + 3 * w * u * u * c + u * u * u * d;
};

/**
 * Sets the dive's curve: from the camera (and where it looks), over the struck point (at the water's height), through
 * the surface, to the settled place under the pond's centre. Its third point is just over the water on the line from
 * the second to the settled place, so the curve goes through the surface mid-way, heading down and on.
 */
export function prepareDive(path: DivePath, from: V3, fromLook: V3, strike: V3, centre: V3): DivePath {
  const { p0, p1, p2, p3, arc } = path;
  p0.x = from.x; p0.y = from.y; p0.z = from.z;
  p1.x = strike.x + DIVE_ARC.over[0]; p1.y = strike.y + DIVE_ARC.over[1]; p1.z = strike.z + DIVE_ARC.over[2];
  p3.x = centre.x + DIVE_SETTLED[0]; p3.y = centre.y + DIVE_SETTLED[1]; p3.z = centre.z + DIVE_SETTLED[2];
  const k = (p1.y - (strike.y + 0.1)) / (p1.y - p3.y);
  p2.x = p1.x + (p3.x - p1.x) * k; p2.y = p1.y + (p3.y - p1.y) * k; p2.z = p1.z + (p3.z - p1.z) * k;
  const dl = Math.hypot(p3.x - p2.x, p3.y - p2.y, p3.z - p2.z) || 1;
  path.dir.x = (p3.x - p2.x) / dl; path.dir.y = (p3.y - p2.y) / dl; path.dir.z = (p3.z - p2.z) / dl;
  // its length along the way, and where it breaks the surface (its height only falls: its points' heights do)
  arc[0] = 0;
  let px = p0.x, py = p0.y, pz = p0.z;
  path.atSurface = -1;
  for (let i = 1; i <= ARC_N; i++) {
    const u = i / ARC_N;
    const x = bez(u, p0.x, p1.x, p2.x, p3.x), y = bez(u, p0.y, p1.y, p2.y, p3.y), z = bez(u, p0.z, p1.z, p2.z, p3.z);
    arc[i] = arc[i - 1] + Math.hypot(x - px, y - py, z - pz);
    if (path.atSurface < 0 && y <= strike.y) path.atSurface = arc[i - 1] + ((py - strike.y) / (py - y)) * (arc[i] - arc[i - 1]);
    px = x; py = y; pz = z;
  }
  path.len = arc[ARC_N];
  if (path.atSurface < 0) path.atSurface = path.len;
  // through the surface at speed, never so fast that the way on would have to go back to stop in time
  path.vSurface = Math.min(SURFACE_SPEED, (1.6 * (path.len + BUOY_M - path.atSurface)) / (DIVE_DEEPEST - DIVE_SURFACE_AT));
  path.look0.x = fromLook.x; path.look0.y = fromLook.y; path.look0.z = fromLook.z;
  path.gaze.x = strike.x + DIVE_GAZE[0]; path.gaze.y = strike.y + DIVE_GAZE[1]; path.gaze.z = strike.z + DIVE_GAZE[2];
  path.look2.x = centre.x + DIVE_LOOK[0]; path.look2.y = centre.y + DIVE_LOOK[1]; path.look2.z = centre.z + DIVE_LOOK[2];
  return path;
}

/**
 * A quintic piece over t in 0..1 from distance a (speed va, no acceleration) to b (speed vb, no acceleration); speeds in
 * distance per unit t.
 */
function quintic(t: number, a: number, va: number, b: number, vb: number): number {
  const t2 = t * t, t3 = t2 * t, t4 = t3 * t, t5 = t4 * t;
  return (1 - 10 * t3 + 15 * t4 - 6 * t5) * a + (t - 6 * t3 + 8 * t4 - 3 * t5) * va + (-4 * t3 + 7 * t4 - 3 * t5) * vb + (10 * t3 - 15 * t4 + 6 * t5) * b;
}

/** How far along the dive's curve at clock s (m; past its length in the overshoot, along its last heading). */
export function diveDistance(s: number, path: DivePath): number {
  const [a, b] = DIVE_MOVE;
  if (s <= a) return 0;
  if (s >= b) return path.len;
  if (s <= DIVE_SURFACE_AT) {
    const T = DIVE_SURFACE_AT - a;
    return quintic((s - a) / T, 0, 0, path.atSurface, path.vSurface * T);
  }
  if (s <= DIVE_DEEPEST) {
    const T = DIVE_DEEPEST - DIVE_SURFACE_AT;
    return quintic((s - DIVE_SURFACE_AT) / T, path.atSurface, path.vSurface * T, path.len + BUOY_M, 0);
  }
  return quintic((s - DIVE_DEEPEST) / (b - DIVE_DEEPEST), path.len + BUOY_M, 0, path.len, 0);
}

/** The camera's place and look point at clock s on a prepared dive (written into pos and look; no allocation). */
export function divePose(s: number, path: DivePath, pos: V3, look: V3): void {
  // the curve's parameter at that distance along it (from its table)
  const d = diveDistance(s, path);
  const { arc } = path;
  let lo = 0, hi = ARC_N;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (arc[m] <= d) lo = m;
    else hi = m;
  }
  const seg = arc[hi] - arc[lo];
  const u = Math.min(1, (lo + (seg > 0 ? (d - arc[lo]) / seg : 0)) / ARC_N);
  const { p0, p1, p2, p3, dir } = path;
  const o = Math.max(0, d - path.len);
  pos.x = bez(u, p0.x, p1.x, p2.x, p3.x) + dir.x * o;
  pos.y = bez(u, p0.y, p1.y, p2.y, p3.y) + dir.y * o;
  pos.z = bez(u, p0.z, p1.z, p2.z, p3.z) + dir.z * o;
  // the gaze: from where it looked to past the struck point through the fall, then on to the settled view
  const g = smooth(DIVE_MOVE[0], 1.0, s);
  const h = smooth(1.05, DIVE_MOVE[1], s);
  const { look0, gaze, look2 } = path;
  look.x = look0.x + (gaze.x - look0.x) * g;
  look.y = look0.y + (gaze.y - look0.y) * g;
  look.z = look0.z + (gaze.z - look0.z) * g;
  look.x += (look2.x - look.x) * h;
  look.y += (look2.y - look.y) * h;
  look.z += (look2.z - look.z) * h;
}

export function diveAt(s: number, out?: DiveFrame): DiveFrame {
  const f = out ?? { ripple: 0, fall: 0, cross: 0, burst: 0, under: 0, sink: 0, content: false };
  // the ripple: its ring spreads over 0.9 s; the water stays rippling round the point until the crossing
  f.ripple = s <= 0 || s >= DIVE.cross[1] ? 0 : rippleAt(s);
  // how near the water (eased in toward the moment it breaks the surface)
  f.fall = smooth(DIVE_MOVE[0], DIVE_SURFACE_AT, s);
  const c = clamp01((s - DIVE.cross[0]) / (DIVE.cross[1] - DIVE.cross[0]));
  f.cross = c === 0 || c === 1 ? c : c * c * (3 - 2 * c);
  f.burst = s > DIVE.cross[0] - 0.05 && s < DIVE.end + 0.4 ? Math.sin(Math.PI * clamp01((s - DIVE.cross[0] + 0.05) / 0.9)) : 0;
  // the scene goes under behind the line's last stretch (it covers the view by then)
  f.under = s >= DIVE.cross[1] ? 1 : smooth(DIVE.cross[0] + 0.88 * (DIVE.cross[1] - DIVE.cross[0]), DIVE.cross[1], s);
  // the settle: from the surface to its place, eased out past it (a buoyant overshoot) and back
  // (from the crossing's end: until the view is under the camera stays just over the water)
  const q = clamp01((s - DIVE.cross[1]) / (DIVE.end - DIVE.cross[1]));
  const back = 2.2;
  f.sink = s >= DIVE.end ? 1 : s <= DIVE.cross[1] ? 0 : 1 + (back + 1) * (q - 1) ** 3 + back * (q - 1) ** 2;
  f.content = s >= DIVE.settle[0];
  return f;
}

/**
 * The way back breaks the surface here (the clock, s): the waterline half way down the view. From then the rise has
 * its own forward clock (s since it broke the surface): a ripple ring spreading from where it came up, and a few
 * drops thrown up and falling back (review 5f, m8: the way back is not a rewind, its bubbles rise and it splashes).
 */
export const RISE_BREAK = (DIVE.cross[0] + DIVE.cross[1]) / 2;
/** How long the rise's drops fly (s). */
export const DROPS_S = 0.5;

export function riseAt(since: number): { ripple: number; drops: number } {
  if (since < 0) return { ripple: 0, drops: 0 };
  return { ripple: rippleAt(since), drops: since <= DROPS_S ? 1 : 0 };
}

/**
 * A ripple ring's spread (0..1 of its reach) t s after the water was broken: fast at first, slowing as it spreads,
 * as a real one does, over 0.9 s (Task 6c, motion audit 16: it spread at a constant speed).
 */
export function rippleAt(t: number): number {
  const k = Math.min(1, Math.max(0, t / 0.9));
  return 1 - (1 - k) * (1 - k);
}

/** How quickly the clock's rate turns round (per s): a turn from diving to surfacing takes ~0.23 s, never a snap. */
export const DIVE_TURN = 12;
/** The dive's clock (s) and its rate (clock seconds per second: 1 diving, -DIVE.end/SURFACE_S surfacing). */
export interface DiveClock {
  s: number;
  rate: number;
}

/**
 * The clock's next tick: forward while diving, backward (quicker) while surfacing, within 0 .. DIVE.end. Its rate turns
 * round at DIVE_TURN, so a dive turned round mid-way slows, stops and goes back with no step in the camera's speed
 * (Task 6c: interruptible from its current state). Integrated exactly for its linear ramps: the same at any frame rate.
 */
export function diveClock(c: DiveClock, diving: boolean, dt: number): DiveClock {
  const want = diving ? 1 : -DIVE.end / SURFACE_S;
  const r0 = c.rate;
  const step = DIVE_TURN * dt;
  // (the part of the frame spent ramping, then the rest at the rate wanted)
  const ramp = Math.min(dt, Math.abs(want - r0) / DIVE_TURN);
  const r1 = Math.abs(want - r0) <= step ? want : r0 + Math.sign(want - r0) * step;
  c.s += ((r0 + r1) / 2) * ramp + r1 * (dt - ramp);
  c.rate = r1;
  if (c.s >= DIVE.end) {
    c.s = DIVE.end;
    if (c.rate > 0) c.rate = 0;
  } else if (c.s <= 0) {
    c.s = 0;
    if (c.rate < 0) c.rate = 0;
  }
  return c;
}

/*
 * The cursor's ink at speed (Task 6c, the owner: "mira también la tinta del cursor, que a veces si lo muevo rápido se
 * ve raro"): where the brush lays its ink, pure (inkCursor.ts draws it). CSS px and seconds.
 *
 * It used to be a polyline through the raw pointer samples (a fast circle a 10-sided polygon, a fast curve a chain of
 * chords), its dry streaks fixed parallel offsets (ruler lines that crossed at a corner), and after a rest the next
 * move joined the pooled dot to its first sample with one thick straight bar. Now:
 *  - every sample the browser has (the coalesced pointer events) goes through a centripetal Catmull-Rom curve, and
 *    the ink is laid along it at a fixed arc-length step (STEP), so a fast circle is round;
 *  - each point carries a smoothed normal (a hard reversal keeps its side: the brush pivots, its streaks never cross)
 *    and its arc length, which drives the dry brush's breakup (noise along and across the stroke, seeded per stroke);
 *  - a new stroke starts after a rest, from the rest point, with a taper; a jump (far beyond the recent step), a
 *    pointer that left and came back, or a hidden tab starts a new one instead of drawing across the gap;
 *  - the work per sample is bounded (MAX_PER_SEGMENT points: the step grows for one huge move).
 */
import { dryness, widthAt } from './inkStroke';

/** The ink's spacing along the curve (px). */
export const STEP = 3.5;
/** At most this many points for one segment between two samples (a huge move is laid coarser). */
export const MAX_PER_SEGMENT = 120;
/** A rest this long (s) ends a stroke: the next move starts a new one from where the brush rested. */
export const REST_S = 0.12;
/** A sample this far beyond the recent step (and at least JUMP_PX) is a jump: a new stroke, never a line across. */
export const JUMP_RATIO = 6;
export const JUMP_PX = 60;
/** The taper where a stroke lands: full width after this much of it (px). */
export const TAPER_PX = 22;

/** A point of ink along a stroke. */
export interface InkPoint {
  x: number;
  y: number;
  /** When it was laid (s, the page's clock). */
  t: number;
  /** Its width (px, before the taper) and how dry the brush ran (0..1). */
  r: number;
  dry: number;
  /** How far along its stroke (px) and the stroke's seed. */
  s: number;
  seed: number;
  /** The smoothed normal (unit): the dry brush's streaks lie across it. */
  nx: number;
  ny: number;
}

interface Sample {
  x: number;
  y: number;
  t: number;
  r: number;
  dry: number;
}

/** One stroke under way. */
export interface Brush {
  seed: number;
  /** The last raw samples (up to four, oldest first): the curve runs between the middle two. */
  pts: Sample[];
  /** Arc length laid so far, and how far past the last point the next one is due. */
  s: number;
  due: number;
  /** The smoothed normal, the recent step (px, averaged), the eased width and dryness. */
  nx: number;
  ny: number;
  stepAvg: number;
  r: number;
  dry: number;
  /** The last point laid (for the normal), and whether its first is laid. */
  lx: number;
  ly: number;
  started: boolean;
}

let seeds = 1;
/** A stroke landing at (x, y) at time t. */
export const newBrush = (x: number, y: number, t: number, seed = seeds++): Brush => ({
  seed,
  pts: [{ x, y, t, r: widthAt(0), dry: 0 }],
  s: 0,
  due: 0,
  nx: 0,
  ny: 0,
  stepAvg: 0,
  r: widthAt(0),
  dry: 0,
  lx: x,
  ly: y,
  started: false,
});

/** Whether a sample at (x, y, t) cannot continue the stroke `b`: none, a rest, or a jump. */
export function startsNewStroke(b: Brush | null, x: number, y: number, t: number): boolean {
  if (!b) return true;
  const last = b.pts[b.pts.length - 1];
  if (t - last.t > REST_S) return true;
  const d = Math.hypot(x - last.x, y - last.y);
  return d > JUMP_PX && b.stepAvg > 0 && d > JUMP_RATIO * b.stepAvg;
}

/**
 * Where a stroke starts when the brush moves on from a rest (Task 6c fix round 1, I4): from the rest point if the
 * first step is a short one (at most JUMP_PX: a natural press out of the pool), else at the landing (a jump: never a
 * line from the pool; it drew one long, thick, wet blade). Returns the rest point, or null for the landing.
 */
export function startAfterRest<T extends { x: number; y: number }>(rest: T | null, x: number, y: number): T | null {
  return rest && Math.hypot(x - rest.x, y - rest.y) <= JUMP_PX ? rest : null;
}

/** A 1D value noise (0..1), smooth, seeded: the dry brush's breakup along and across a stroke. */
export function noise1(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const h = (n: number) => {
    const v = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

/** Centripetal Catmull-Rom between p1 and p2 at u (0..1), its knots from the points' distances. */
function catmull(p0: Sample, p1: Sample, p2: Sample, p3: Sample, u: number, out: { x: number; y: number }) {
  const k = (a: Sample, b: Sample) => Math.max(1e-4, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
  const t1 = k(p0, p1), t2 = t1 + k(p1, p2), t3 = t2 + k(p2, p3);
  const t = t1 + (t2 - t1) * u;
  const L = (a: number, b: number, pa: number, pb: number) => ((b - t) / (b - a)) * pa + ((t - a) / (b - a)) * pb;
  for (const c of ['x', 'y'] as const) {
    const a1 = L(0, t1, p0[c], p1[c]), a2 = L(t1, t2, p1[c], p2[c]), a3 = L(t2, t3, p2[c], p3[c]);
    const b1 = L(0, t2, a1, a2), b2 = L(t1, t3, a2, a3);
    out[c] = L(t1, t2, b1, b2);
  }
}

const SUB = 16;
const at = { x: 0, y: 0 };
const prev = { x: 0, y: 0 };

function emit(b: Brush, x: number, y: number, t: number, r: number, dry: number, out: InkPoint[]): void {
  const dx = x - b.lx, dy = y - b.ly;
  const d = Math.hypot(dx, dy);
  b.s += d;
  if (d > 1e-6) {
    let nx = -dy / d, ny = dx / d;
    if (b.nx === 0 && b.ny === 0) {
      b.nx = nx;
      b.ny = ny;
      // (the stroke's first point takes its first normal)
      const first = out[out.length - 1];
      if (first && first.seed === b.seed && first.nx === 0 && first.ny === 0) {
        first.nx = nx;
        first.ny = ny;
      }
    } else {
      // a hard turn back keeps its side (the brush pivots: its streaks never cross); the normal eased over ~8 px
      if (nx * b.nx + ny * b.ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      const a = 1 - Math.exp(-d / 8);
      const mx = b.nx + (nx - b.nx) * a, my = b.ny + (ny - b.ny) * a;
      const m = Math.hypot(mx, my) || 1;
      b.nx = mx / m;
      b.ny = my / m;
    }
  }
  b.lx = x;
  b.ly = y;
  out.push({ x, y, t, r, dry, s: b.s, seed: b.seed, nx: b.nx, ny: b.ny });
}

/** Lays the curve from p1 to p2 (with p0 and p3 around it) into `out`, a point every step along it. */
function lay(b: Brush, p0: Sample, p1: Sample, p2: Sample, p3: Sample, out: InkPoint[]): void {
  // its length, roughly, sets the step (bounded work for one huge move)
  let len = 0;
  prev.x = p1.x;
  prev.y = p1.y;
  for (let i = 1; i <= 4; i++) {
    catmull(p0, p1, p2, p3, i / 4, at);
    len += Math.hypot(at.x - prev.x, at.y - prev.y);
    prev.x = at.x;
    prev.y = at.y;
  }
  const step = Math.max(STEP, len / MAX_PER_SEGMENT);
  if (b.due > step) b.due = step;
  prev.x = p1.x;
  prev.y = p1.y;
  for (let i = 1; i <= SUB; i++) {
    catmull(p0, p1, p2, p3, i / SUB, at);
    const seg = Math.hypot(at.x - prev.x, at.y - prev.y);
    // (due: how far past `prev` the next point falls)
    while (b.due <= seg) {
      const k = seg > 0 ? b.due / seg : 0;
      const w = (i - 1 + k) / SUB;
      emit(b, prev.x + (at.x - prev.x) * k, prev.y + (at.y - prev.y) * k, p1.t + (p2.t - p1.t) * w, p1.r + (p2.r - p1.r) * w, p1.dry + (p2.dry - p1.dry) * w, out);
      b.due += step;
    }
    b.due -= seg;
    prev.x = at.x;
    prev.y = at.y;
  }
}

/** The stroke's first point, where it lands. */
function begin(b: Brush, p: Sample, out: InkPoint[]): void {
  if (b.started) return;
  b.started = true;
  emit(b, p.x, p.y, p.t, p.r, p.dry, out);
  b.due = STEP;
}

/**
 * A pointer sample at (x, y) at time t (s) on the stroke `b`: its speed eases the brush's width and dryness (by time,
 * so the same at any event rate), and the curve up to the sample before it is laid into `out`. Returns the speed.
 */
export function brushTo(b: Brush, x: number, y: number, t: number, out: InkPoint[]): number {
  const last = b.pts[b.pts.length - 1];
  const dt = Math.max(1e-3, t - last.t);
  const d = Math.hypot(x - last.x, y - last.y);
  const speed = d / dt;
  if (b.pts.length === 1) {
    // the stroke's first step: its width and dryness are its own speed's, the landing's too (no easing from the
    // slow, wet width: fix round 1, I4 and m7); the taper shapes where it lands
    b.r = widthAt(speed);
    b.dry = dryness(speed);
    last.r = b.r;
    last.dry = b.dry;
  } else {
    const k = 1 - Math.exp(-dt / 0.035);
    b.r += (widthAt(speed) - b.r) * k;
    b.dry += (dryness(speed) - b.dry) * k;
  }
  b.stepAvg = b.stepAvg === 0 ? d : b.stepAvg + (d - b.stepAvg) * 0.3;
  b.pts.push({ x, y, t, r: b.r, dry: b.dry });
  if (b.pts.length > 4) b.pts.shift();
  const n = b.pts.length;
  // the segment before the newest sample (the newest beyond it shapes it); a stroke's first from its start
  if (n >= 3) {
    const p3 = b.pts[n - 1], p2 = b.pts[n - 2], p1 = b.pts[n - 3], p0 = n >= 4 ? b.pts[n - 4] : p1;
    begin(b, p1, out);
    lay(b, p0, p1, p2, p3, out);
  }
  return speed;
}

/** The stroke's end (a rest, a lift): the curve laid on to its last sample. Laying it twice lays nothing more. */
export function brushEnd(b: Brush, out: InkPoint[]): void {
  const n = b.pts.length;
  if (n < 2) return;
  const p2 = b.pts[n - 1], p1 = b.pts[n - 2], p0 = n >= 3 ? b.pts[n - 3] : p1;
  begin(b, p1, out);
  lay(b, p0, p1, p2, p2, out);
  b.pts.splice(0, n - 1);
}

/** The taper where a stroke lands: its width's share at s px along it. */
export const taperAt = (s: number): number => Math.min(1, 0.25 + (0.75 * s) / TAPER_PX);

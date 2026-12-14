import { HANDOFF } from '../plaza';
import type { Layout } from '../timeline';
import { reseed, rnd } from './brushwork';

/*
 * The plaza's grove (Task 5e, owner: "que en la plaza a ambos lados hayan muchos árboles"): the clearing ringed
 * by forest on both sides and behind. The export's trees lean right (more and taller there); this tops the
 * lighter side up with the heavier side's trees mirrored across the plaza's axis (varied: species, size, place),
 * keeps every tree out of what must stay in view (the clearing, the stair path, the view from the plaza's
 * camera to its stalls), and gives each its tone by depth: near trees in wet black, the middle row in mid ink,
 * the far row a pale wash. Pure: the scene passes the ground's height.
 */

/**
 * x, y, z, height, radius, kind (0 cedar, 1 broadleaf), in the plaza's coordinates; then its brush variant, if kept, and
 * its tone, if set (else the climb's 5d tone, or the plaza's by depth).
 */
export type TreeRow = [number, number, number, number, number, number, variant?: number, tone?: number];

/**
 * The foot of the climb as the scroll's painting frames it (Task 8, owner: "a la derecha del torii hay muchos árboles
 * amontonados y queda feo"). Right of the big gate a tall cedar, a second cedar, five broadleaves and the foreground
 * bough overlapped into one black mass that touched the painting's edge. The painting IS the 3D world from the foot,
 * so the trees themselves change (never hidden in the painting only: they would pop in at the hand-over):
 * - the tall cedar right of the gate (export row 140) stays exactly as it was: the hero pine (nudged toward the gate
 *   or slimmed, its sprays met the gate's lintel on a wide view);
 * - the broadleaves crowding it (rows 14 and 400-403, all within 20 m of the foot, right of the stair line) go;
 * - the second cedar (row 150), just behind the hero, stays as a smaller, paler tree further back;
 * (the bough is world.ts's, not the export's: it is gone too).
 * Rows by export index; the test pins where each stands, so an export that moved them fails loudly.
 */
export const FOOT_CLEARED: readonly number[] = [14, 400, 401, 402, 403];
/** Moved back (m, into -z along the climb's view), resized and toned: the rest of each as exported. */
export const FOOT_MOVED: Readonly<Record<number, { back: number; scale: number; tone: number }>> = {
  150: { back: 3, scale: 0.78, tone: 0.5 },
};

/**
 * The export's rows (with their variants) with the foot cleared: FOOT_CLEARED dropped, FOOT_MOVED moved back
 * (following the ground), resized and toned. Every other row as it was. Pure.
 */
export function clearFoot(rows: readonly TreeRow[], groundAt: (x: number, z: number) => number): TreeRow[] {
  const out: TreeRow[] = [];
  rows.forEach((t, i) => {
    if (FOOT_CLEARED.includes(i)) return;
    const m = FOOT_MOVED[i];
    if (!m) return void out.push(t);
    const [x, z] = [t[0], t[2] - m.back];
    // (its foot as far above or below the ground there as the export had it where it stood)
    const y = t[1] + groundAt(x, z) - groundAt(t[0], t[2]);
    out.push([x, y, z, t[3] * m.scale, t[4] * m.scale, t[5], t[6], m.tone]);
  });
  return out;
}

/**
 * The brush variant (the atlas's column, 0..3) of each exported tree, as the approved 5d build drew them: seeded 77,
 * one draw per export row, in export order. Kept with each row (its 7th element) through the grove's balance, which
 * drops and adds rows: drawn in row order after it, 189 of the climb's 244 trees took another tree's silhouette
 * (re-review 5e, I2).
 */
export function exportVariants(n: number): number[] {
  reseed(77);
  return Array.from({ length: n }, () => Math.floor(rnd() * 4));
}

/** What must stay clear of trees (m, the plaza's coordinates). */
export interface Keep {
  /** The clearing: the fenced square and a margin (stalls, pond and paving inside). */
  clearing: { x0: number; x1: number; z0: number; z1: number };
  /** The stair path coming in from the front (+z): its half width around its line x. */
  path: { x: number; half: number };
  /** Between the plaza's camera and the clearing's front edge: nothing may stand in the view of the stalls. */
  view: { half: number; z1: number };
}

/** The plaza's camera at rest (position, target, vertical fov, aspect), for what the view sees. */
export interface GroveView {
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  fov: number;
  aspect: number;
}

/**
 * The plaza's keep-clear (from the export: its fence runs ±14.6 m across, ±13.6 m along, the stair path comes in
 * on x = 0 from +z, the plaza's cameras stand at z ≈ 23-25 m): a margin round the fence, the path, the view.
 */
export const GROVE_KEEP: Keep = {
  clearing: { x0: -16.3, x1: 16.3, z0: -15.3, z1: 15.3 },
  path: { x: 0, half: 3 },
  view: { half: 17, z1: 34 },
};

/** The plaza's camera at rest, as its hand-off view frames it (its own size's aspect). */
export function groveView(layout: Layout): GroveView {
  const h = HANDOFF[layout];
  return { position: h.position, target: h.target, fov: h.fov, aspect: h.size[0] / h.size[1] };
}

/** Round the plaza (its views see no further): the grove's balance, tones and keep-clear stop there; the climb is as approved. */
export const nearPlaza = (t: { readonly 0: number; readonly 2: number }): boolean => t[2] <= 45 && Math.abs(t[0]) <= 70;

/**
 * The terrain's height under a point (m), from its vertices (x, y, z triples): averaged in 3 m cells, a little under
 * (a tree's foot never floats).
 */
export function heightField(p: { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }): (x: number, z: number) => number {
  const cell = 3;
  const sum = new Map<string, [number, number]>();
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.floor(p.getX(i) / cell)}:${Math.floor(p.getZ(i) / cell)}`;
    const e = sum.get(k) ?? [0, 0];
    e[0] += p.getY(i);
    e[1]++;
    sum.set(k, e);
  }
  return (x, z) => {
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let r = 0; r < 4; r++) {
      let s = 0, n = 0;
      for (let dx = -r; dx <= r; dx++)
        for (let dz = -r; dz <= r; dz++) {
          const e = sum.get(`${cx + dx}:${cz + dz}`);
          if (e) {
            s += e[0];
            n += e[1];
          }
        }
      if (n) return s / n - 0.4;
    }
    return 0;
  };
}

export function keepsClear(t: TreeRow, k: Keep): boolean {
  const [x, , z, , r] = t;
  const c = k.clearing;
  const m = r * 0.6;
  if (x > c.x0 - m && x < c.x1 + m && z > c.z0 - m && z < c.z1 + m) return false;
  // the stair path into the plaza: from its front only as far as the view's (review 5e, I2: never along the climb)
  if (z >= c.z1 && z <= k.view.z1 && Math.abs(x - k.path.x) < k.path.half + m) return false;
  if (z >= c.z1 && z <= k.view.z1 && Math.abs(x) < k.view.half + m) return false;
  return true;
}

/** How dark a tree's ink sits, by its distance from the camera: near wet black, the middle row mid ink, the far row a pale wash. */
export function groveTone(t: TreeRow, v: GroveView): number {
  const d = Math.hypot(t[0] - v.position[0], t[2] - v.position[2]);
  return d < 30 ? 1.0 : d < 48 ? 0.84 : 0.62;
}

/** Where a point falls in the view: across (-1 left .. 1 right) and its depth (≤ 0 behind), or null outside it. */
function project(p: readonly number[], v: GroveView) {
  const f = [v.target[0] - v.position[0], v.target[1] - v.position[1], v.target[2] - v.position[2]];
  const fl = Math.hypot(f[0], f[1], f[2]);
  const fw = f.map((c) => c / fl);
  const rl = Math.hypot(fw[0], fw[2]);
  const r = [-fw[2] / rl, 0, fw[0] / rl];
  const up = [r[1] * fw[2] - r[2] * fw[1], r[2] * fw[0] - r[0] * fw[2], r[0] * fw[1] - r[1] * fw[0]];
  const d = [p[0] - v.position[0], p[1] - v.position[1], p[2] - v.position[2]];
  const z = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];
  if (z < 1) return null;
  const tv = Math.tan((v.fov * Math.PI) / 360);
  const x = (d[0] * r[0] + d[2] * r[2]) / z / (tv * v.aspect);
  const y = (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / z / tv;
  return Math.abs(x) <= 1.15 && Math.abs(y) <= 1.3 ? { x, z } : null;
}

/** A tree's ink in the view: its painted size on screen (height × spread over depth) at its tone; a cedar's sprays are about half a broadleaf's ink. */
export function inkOf(t: TreeRow, v: GroveView): number {
  const p = project([t[0], t[1] + t[3] * 0.5, t[2]], v);
  return p ? (t[3] * t[4] * groveTone(t, v) * (t[5] === 1 ? 1 : 0.45)) / p.z : 0;
}

/** The trees each side of the view's middle: how many, and how much ink. */
export function sideWeights(trees: readonly TreeRow[], v: GroveView) {
  const out = { left: { n: 0, ink: 0 }, right: { n: 0, ink: 0 } };
  for (const t of trees) {
    const p = project([t[0], t[1] + t[3] * 0.5, t[2]], v);
    if (!p) continue;
    const s = p.x < 0 ? out.left : out.right;
    s.n++;
    s.ink += inkOf(t, v);
  }
  return out;
}

/**
 * The grove: the export's trees out of what must stay clear, then the lighter side of the view topped up with
 * the heavier side's trees mirrored across the plaza's axis x = 0 (each a little moved, resized, some of the other
 * species), until both sides carry about the same count and the same ink, in every view given. Deterministic.
 */
export function balanceGrove(trees: readonly TreeRow[], keep: Keep, views: readonly GroveView[], groundAt: (x: number, z: number) => number): TreeRow[] {
  reseed(97);
  // (round the plaza only: the climb's trees stay as exported)
  const out = trees.filter((t) => !nearPlaza(t) || keepsClear(t, keep)).map((t) => [...t] as TreeRow);
  const near = (x: number, z: number) => out.some((t) => Math.hypot(t[0] - x, t[2] - z) < 1.8);
  /** Every view balanced (counts within 8 %, ink within 6 %), and which side of the worst one is light. */
  const balanced = () => {
    let done = true;
    let worst = { gap: 0, light: 1, view: views[0] };
    for (const v of views) {
      const w = sideWeights(out, v);
      const lo = Math.min(w.left.ink, w.right.ink), hi = Math.max(w.left.ink, w.right.ink);
      const nlo = Math.min(w.left.n, w.right.n), nhi = Math.max(w.left.n, w.right.n);
      const ok = lo >= hi * 0.94 && nlo >= nhi * 0.92;
      done &&= ok;
      const gap = Math.max(1 - lo / hi, 1 - nlo / Math.max(nhi, 1));
      if (!ok && gap > worst.gap) worst = { gap, light: w.left.ink + w.left.n * 0.01 < w.right.ink + w.right.n * 0.01 ? -1 : 1, view: v };
    }
    return { done, ...worst };
  };
  for (let pass = 0; pass < 6; pass++) {
    const b = balanced();
    if (b.done) break;
    // the heavier side's trees in that view, in a seeded order: each lends its mirror to the lighter side
    const donors = out.filter((t) => {
      const p = project([t[0], t[1] + t[3] * 0.5, t[2]], b.view);
      return p !== null && Math.sign(p.x) === -b.light;
    });
    for (let i = donors.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [donors[i], donors[j]] = [donors[j], donors[i]];
    }
    for (const d of donors) {
      const now = balanced();
      if (now.done || now.view !== b.view) break;
      const x = -d[0] + (rnd() - 0.5) * 3;
      const z = d[2] + (rnd() - 0.5) * 4;
      const kind = rnd() < 0.55 ? d[5] : 1 - d[5];
      const t: TreeRow = [x, groundAt(x, z), z, d[3] * (0.85 + rnd() * 0.3), d[4] * (0.9 + rnd() * 0.2), kind];
      if (!keepsClear(t, keep) || !nearPlaza(t) || near(x, z)) continue;
      out.push(t);
    }
  }
  return out;
}

/**
 * The world's ground sunk under the pond (the hill remesh is flat at the plaza), in place: 2 m within 7.5 m of the
 * pond's centre. world.ts draws it so; the grove and the plaza's clouds stand on it.
 */
export function sinkPond(p: { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number; setY(i: number, y: number): unknown }, c: readonly number[]): void {
  for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i) - c[0], p.getZ(i) - c[2]) < 7.5) p.setY(i, p.getY(i) - 2.0);
}

/**
 * The trees as world.ts draws them, from the export's rows on the shipped ground: each with its export variant, the
 * foot cleared (clearFoot), the plaza's grove balanced (balanceGrove). `grove` is that list; `rows` the sprites drawn
 * from it: x, y, z, the drawn height and half-width, kind, variant (-1: drawn at random), then its two tones near the
 * plaza (desktop's, phone's) or its set tone. Pure.
 */
export function groveRows(trees: readonly (readonly number[])[], groundAt: (x: number, z: number) => number): { grove: TreeRow[]; rows: number[][] } {
  const views = [groveView('desktop'), groveView('mobile')];
  // each exported tree keeps the brush variant the approved painting and climb drew it with (exportVariants)
  const variants = exportVariants(trees.length);
  const exported = trees.map(([x, y, z, h, r, kind], i): TreeRow => [x, y, z, h, r, kind, variants[i]]);
  // the foot of the climb cleared right of the big gate (Task 8, clearFoot): one hero cedar, one paler behind it
  const grove = balanceGrove(clearFoot(exported, groundAt), GROVE_KEEP, views, groundAt);
  // (review 5e, I2 and M5: the tone by depth is the plaza's only, one for each view, the phone's from the phone's;
  // the climb's trees keep their 5d tone)
  const rows = grove.map(([x, y, z, h, r, kind, variant, tone]): number[] => {
    const t: TreeRow = [x, y, z, h, r, kind];
    const row = [x, y, z, h * (kind ? 1.0 : 1.05), r * (kind ? 1.25 : 0.8), kind, variant ?? -1];
    return nearPlaza(t) ? [...row, groveTone(t, views[0]), groveTone(t, views[1])] : tone !== undefined ? [...row, tone, tone] : row;
  });
  return { grove, rows };
}

/** The sacred camphor's canopy: nine broadleaf blots (sprite rows, kind 2) round its trunk. Deterministic. */
export function camphorBlots(c: { p: readonly number[]; h: number; r: number }): number[][] {
  reseed(23);
  const blots: number[][] = [];
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + rnd() * 0.5;
    const d = (k === 0 ? 0 : 0.45 + rnd() * 0.35) * c.r * 1.1;
    blots.push([c.p[0] + Math.cos(a) * d, c.p[1] + c.h * (0.3 + rnd() * 0.1), c.p[2] + Math.sin(a) * d * 0.7 + 1.5, c.h * (0.42 + rnd() * 0.1), c.r * (0.85 + rnd() * 0.3), 2]);
  }
  return blots;
}

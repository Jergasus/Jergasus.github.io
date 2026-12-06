/*
 * The ink world's brushwork, with no three.js in it (so a worker can paint with it too: trees.worker.ts):
 * the seeded random, one brush stroke bristle by bristle, and the sumi-e tree atlas. Ported from the
 * approved spike (art/realtime/ink/textures.js).
 */

/** A 2D context: a page's canvas or a worker's OffscreenCanvas. */
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

let seed = 1;
export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
export const reseed = (s: number) => (seed = s);

/**
 * The tree atlas's size (px), in 512 px rows: row 0 cedars, row 1 broadleaves (four of each), row 2 the
 * foreground pine bough at the foot (two cells wide, Task 5d).
 */
export const TREE_ATLAS = { w: 2048, h: 1536 } as const;

/**
 * One brush stroke painted bristle by bristle from (x0, y0) to (x1, y1): w wide at the press,
 * tapering, ink pooling where the brush lands (or where it lifts, pool = 1), the bristles drying
 * out along the stroke (dry 0..1). Density in alpha (white).
 */
export function brushStroke(
  g: Ctx2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  w: number,
  { dry = 0.4, pool = 0, a = 0.9, bend = 0 }: { dry?: number; pool?: number; a?: number; bend?: number } = {},
) {
  const L = Math.hypot(x1 - x0, y1 - y0);
  if (L < 1) return;
  const ux = (x1 - x0) / L, uy = (y1 - y0) / L, nx = -uy, ny = ux;
  const bristles = Math.max(4, Math.round(w * 1.4));
  const steps = Math.max(6, Math.round(L / 1.2));
  for (let b = 0; b < bristles; b++) {
    const off = (b / (bristles - 1) - 0.5) * 2;
    let on = true;
    const ba = a * (0.75 + 0.25 * rnd());
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const tp = pool ? 1 - t : t;                                  // 0 where the ink pools
      const width = w * (0.35 + 0.65 * Math.sin(Math.min(1, t * 1.15 + 0.08) * Math.PI) ** 0.7) * (1 + 0.35 * Math.exp(-tp * 9));
      if (Math.abs(off) > width / w) continue;                        // this bristle is outside the taper here
      const dryness = dry * (tp * 0.9 + Math.abs(off) * 0.6);
      if (rnd() < 0.08) on = rnd() > dryness;
      if (!on) continue;
      const cx = x0 + ux * L * t + nx * (bend * Math.sin(t * Math.PI));
      const cy = y0 + uy * L * t + ny * (bend * Math.sin(t * Math.PI));
      const px = cx + nx * off * w * 0.5, py = cy + ny * off * w * 0.5;
      g.fillStyle = `rgba(255,255,255,${ba * (1 - 0.35 * dryness)})`;
      g.fillRect(px - 0.9, py - 0.9, 1.8, 1.8);
    }
  }
}

/**
 * Sumi-e trees, painted stroke by stroke, in one 2048 x 1024 atlas (row 0 cedars, row 1
 * broadleaves, four of each): cedars as tiers of horizontal needle sprays (layered dry strokes
 * fanning down from each bough), broadleaves as clusters of elongated leaf dabs at varied sizes
 * and angles, ink pooling at one end, some dry; trunks in a few dry vertical strokes.
 */
export function drawTreeAtlas(g: Ctx2D, s = 51) {
  reseed(s);
  const { w: W } = TREE_ATLAS;
  const cw = W / 4, ch = W / 4;
  const H = 2 * ch; // the trees' two rows (the bough's row is below them)
  const trunk = (x0: number, y0: number, y1: number, w: number, lean = 0) => {
    for (let k = 0; k < 3; k++) {
      const ox = (k - 1) * w * 0.28;
      brushStroke(g, x0 + ox, y0, x0 + ox + lean, y1, w * (0.45 + rnd() * 0.25), { dry: 0.55, pool: 1, a: 0.85, bend: (rnd() - 0.5) * 6 });
    }
  };
  const leaf = (x: number, y: number, len: number, ang: number, wid: number, a: number) => {
    brushStroke(g, x, y, x + Math.cos(ang) * len, y + Math.sin(ang) * len, wid, { dry: 0.2 + rnd() * 0.5, pool: rnd() < 0.5 ? 1 : 0, a, bend: (rnd() - 0.5) * len * 0.25 });
  };
  for (let v = 0; v < 4; v++) {
    // ---- cedar: tiers of needle sprays down a straight trunk
    const x0 = v * cw + cw / 2;
    trunk(x0, ch - 4, ch * 0.08, cw * 0.05);
    const tiers = 7 + Math.floor(rnd() * 3);
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1);
      const y = ch * (0.06 + 0.74 * f);
      for (const side of [-1, 1]) {
        const reach = cw * (0.06 + 0.34 * f) * (0.8 + 0.4 * rnd());
        // the bough: one long, slightly drooping dry stroke out from the trunk
        brushStroke(g, x0, y - 2, x0 + side * reach, y + reach * 0.12, 5 + f * 4, { dry: 0.6, a: 0.8, bend: side * 4 });
        // the needle sprays: short strokes hanging off it, layered, darker near the trunk
        const n = 5 + Math.floor(f * 12);
        for (let k = 0; k < n; k++) {
          const u = rnd();
          const bx = x0 + side * reach * u, by = y + reach * 0.12 * u;
          const len = 10 + rnd() * (14 + f * 22);
          const ang = Math.PI / 2 + side * (0.6 + rnd() * 0.5);       // fanning down and out
          brushStroke(g, bx, by, bx + Math.cos(ang) * len * 0.35 * side * side, by + Math.sin(ang) * len * 0.45 + 2, 4 + rnd() * 6,
            { dry: 0.35 + rnd() * 0.4, pool: 0, a: 0.55 + (1 - u) * 0.35 });
          brushStroke(g, bx - side * len * 0.4, by + rnd() * 4, bx + side * len * 0.5, by + 3 + rnd() * 5, 3 + rnd() * 4,
            { dry: 0.5, a: 0.5 + rnd() * 0.3 });
        }
      }
    }
    // ---- broadleaf: a leaning trunk, limbs, clusters of elongated leaf dabs
    const bx = v * cw + cw / 2;
    const lean = (rnd() - 0.5) * cw * 0.14;
    trunk(bx, H - 4, ch + ch * 0.4, cw * 0.06, lean);
    const ends: [number, number][] = [];
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (k - 2) * 0.5 + (rnd() - 0.5) * 0.3;
      const L = ch * (0.18 + rnd() * 0.16);
      const sx = bx + lean, sy = ch + ch * 0.48;
      const ex = sx + Math.cos(a) * L, ey = sy + Math.sin(a) * L * 0.9;
      brushStroke(g, sx, sy, ex, ey, 4 + rnd() * 3, { dry: 0.5, pool: 1, a: 0.85, bend: (rnd() - 0.5) * 18 });
      ends.push([ex, ey]);
    }
    ends.push([bx + lean, ch + ch * 0.16]);
    for (const [cx, cy] of ends) {
      const R = cw * (0.1 + rnd() * 0.08);
      const dir = rnd() * Math.PI * 2;                              // a cluster's leaves share a lean
      for (let k = 0; k < 34; k++) {
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * R;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.7;
        const top = 0.5 + 0.5 * (cy - y) / R;                      // darker at the top of a cluster
        leaf(x, y, 12 + rnd() * 20, dir + (rnd() - 0.5) * 1.6, 6 + rnd() * 7, Math.min(0.95, 0.45 + 0.45 * top));
      }
    }
  }
  drawBough(g, 0, 2 * ch, 2 * cw, ch);
}

/**
 * The foreground pine bough (Task 5d): a gnarled limb coming in from the right edge, wet black with dry
 * breaks, two side branches, and the needles in fans of short strokes (pine "wheels") along them, a pale wash
 * behind each cluster (wet into wet). In the box x, y, w × h (px).
 */
export function drawBough(g: Ctx2D, x: number, y: number, w: number, h: number) {
  reseed(83);
  /** A limb along points (px, box-relative): tapering segments, each a few bristle strokes. */
  const limb = (pts: [number, number][], w0: number, w1: number) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const t = i / (pts.length - 1);
      const lw = w0 + (w1 - w0) * t;
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      for (let k = 0; k < 2; k++) {
        brushStroke(g, x + ax, y + ay + (k - 0.5) * lw * 0.18, x + bx, y + by + (k - 0.5) * lw * 0.18, lw * (0.85 + rnd() * 0.25),
          { dry: 0.45 + 0.3 * t, pool: 1, a: 0.95, bend: (rnd() - 0.5) * lw * 0.6 });
      }
    }
  };
  const main: [number, number][] = [[w + 10, h * 0.42], [w * 0.86, h * 0.36], [w * 0.7, h * 0.44], [w * 0.52, h * 0.4], [w * 0.36, h * 0.48], [w * 0.2, h * 0.46], [w * 0.07, h * 0.52]];
  const up: [number, number][] = [[w * 0.62, h * 0.42], [w * 0.55, h * 0.27], [w * 0.44, h * 0.2], [w * 0.33, h * 0.17]];
  const down: [number, number][] = [[w * 0.8, h * 0.4], [w * 0.74, h * 0.58], [w * 0.62, h * 0.7], [w * 0.5, h * 0.74]];
  // the needle clusters' places: along the limbs, a little above them
  const along = (pts: [number, number][], n: number, lift: number): [number, number, number][] => {
    const out: [number, number, number][] = [];
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5 + (rnd() - 0.5) * 0.4) / n;
      const f = t * (pts.length - 1);
      const j = Math.min(pts.length - 2, Math.floor(f));
      const [ax, ay] = pts[j], [bx, by] = pts[j + 1];
      out.push([ax + (bx - ax) * (f - j), ay + (by - ay) * (f - j) - lift * (0.6 + rnd() * 0.8), 1 - 0.5 * t]);
    }
    return out;
  };
  const clusters = [...along(main.slice(1), 7, 26), ...along(up, 4, 20), ...along(down, 3, 16)];
  // pale washes behind the clusters first (wet into wet), soft radial blooms
  for (const [cx, cy] of clusters) {
    const r = 46 + rnd() * 30;
    const grd = g.createRadialGradient(x + cx, y + cy, 0, x + cx, y + cy, r);
    grd.addColorStop(0, 'rgba(255,255,255,0.32)');
    grd.addColorStop(0.6, 'rgba(255,255,255,0.14)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.ellipse(x + cx, y + cy, r * 1.3, r * 0.8, 0, 0, Math.PI * 2);
    g.fill();
  }
  limb(main, 30, 9);
  limb(up, 13, 5);
  limb(down, 12, 5);
  // knots and bark: a few dark dabs and dry scratches along the main limb
  for (let i = 0; i < 9; i++) {
    const t = 0.1 + rnd() * 0.6;
    const f = t * (main.length - 1);
    const j = Math.floor(f);
    const px = main[j][0] + (main[j + 1][0] - main[j][0]) * (f - j), py = main[j][1] + (main[j + 1][1] - main[j][1]) * (f - j);
    brushStroke(g, x + px - 8, y + py + (rnd() - 0.5) * 10, x + px + 10, y + py + (rnd() - 0.5) * 10, 5 + rnd() * 4, { dry: 0.7, a: 0.9 });
  }
  // the needles: each cluster a fan of short strokes opening upward and out, darkest at its heart
  for (const [cx, cy, near] of clusters) {
    const n = 16 + Math.floor(rnd() * 10);
    const spread = 1.7 + rnd() * 0.6;
    const lean = -Math.PI / 2 + (rnd() - 0.5) * 0.5;
    const len = (34 + rnd() * 22) * (0.8 + 0.3 * near);
    for (let k = 0; k < n; k++) {
      const a = lean + (k / (n - 1) - 0.5) * spread * 2 * 0.9 + (rnd() - 0.5) * 0.08;
      const l = len * (0.75 + rnd() * 0.35);
      brushStroke(g, x + cx, y + cy, x + cx + Math.cos(a) * l, y + cy + Math.sin(a) * l * 0.8, 3 + rnd() * 2.5, { dry: 0.35 + rnd() * 0.3, pool: 0, a: 0.92 });
    }
  }
}

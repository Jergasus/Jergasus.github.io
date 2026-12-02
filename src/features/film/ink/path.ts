import { CatmullRomCurve3, Vector3 } from 'three';
import { HANDOFF } from '../plaza';
import type { CameraPose, Layout } from '../timeline';

/*
 * The ink journey's camera and atmosphere (spec §8i), pure functions of the journey's progress u
 * (0..1, timeline.ts `seq`), ported from the approved spike (art/realtime/ink/main.js):
 *   0 .. SWAP    the push into the hanging scroll's painting (the camera holds the foot: the painting is that view)
 *   SWAP .. CUT  a short climb up the stairs through the torii, at eye height, into the sea of clouds
 *   CUT          the hidden cut, inside the densest cloud, to high above the plaza
 *   CUT .. 1     the descent through the plaza's clouds onto the hub's hand-off camera
 * The camera never rolls (up is always +y). Everything is in the plaza's coordinates (`toPlaza`).
 */

export const SWAP = 0.12;
export const CUT = 0.6;
/** The brush front's radius while the painting is the view (m). */
export const PAINT_R = 17;

export type V3 = [number, number, number];

export interface InkCamera {
  p: V3;
  t: V3;
  hfov?: number;
  vfov?: number;
}

/** The ink world's export (art/blender/ink_export.py → public/film/ink/data.json). */
export interface InkData {
  version: number;
  top: number;
  plazaCentre: V3;
  torii: { gate: boolean; p: V3; q: [number, number, number, number]; s: V3 }[];
  /** x, y, z, height, radius, kind (0 cedar, 1 broadleaf). */
  trees: [number, number, number, number, number, number][];
  camphor?: { p: V3; h: number; r: number };
  pond: { c: V3; outline: V3[] };
  lines: { k: string; w?: number; p: V3[] }[];
  cameras: { foot: InkCamera; climb?: InkCamera; land: InkCamera; port: InkCamera };
  sun: V3;
  noren: { name: string; dye: string; ink: string }[];
}

/**
 * The ink world moved into the plaza's coordinates (origin at the plaza's centre on the paving, as the hub
 * has it: plaza.ts): every position minus the export's plaza centre. A new object; the export is untouched.
 */
export function toPlaza(d: InkData): InkData {
  const [ox, oy, oz] = d.plazaCentre;
  const v = (p: readonly number[]): V3 => [p[0] - ox, p[1] - oy, p[2] - oz];
  const cam = (c: InkCamera): InkCamera => ({ ...c, p: v(c.p), t: v(c.t) });
  return {
    ...d,
    top: d.top - oy,
    plazaCentre: [0, d.plazaCentre[1] - oy, 0],
    torii: d.torii.map((t) => ({ ...t, p: v(t.p) })),
    trees: d.trees.map(([x, y, z, h, r, k]) => [x - ox, y - oy, z - oz, h, r, k]),
    camphor: d.camphor ? { ...d.camphor, p: v(d.camphor.p) } : undefined,
    pond: { c: v(d.pond.c), outline: d.pond.outline.map(v) },
    lines: d.lines.map((l) => ({ ...l, p: l.p.map(v) })),
    cameras: { foot: cam(d.cameras.foot), climb: d.cameras.climb ? cam(d.cameras.climb) : undefined, land: cam(d.cameras.land), port: cam(d.cameras.port) },
  };
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const deg = (r: number) => (r * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;

export interface InkPath {
  /** The camera at u for a layout (position, the point it looks at, the vertical fov with the aspect it covers). Pure. */
  pose(u: number, layout: Layout, out?: CameraPose): CameraPose;
  /** Where the descent starts (above and behind the hand-off camera): the plaza's clouds gather there. */
  above(layout: Layout): V3;
}

export function createInkPath(data: InkData): InkPath {
  const [ox, oy, oz] = [0, 0, 0];
  // The stair line, from the torii themselves (each stands on it), in walking order (into -z).
  const gates = data.torii.filter((t) => !t.gate).map((t) => new Vector3(...t.p)).sort((a, b) => b.z - a.z);
  // The export's own foot is at the old origin: in the plaza's coordinates it is the first gate's base, 12.6 m before it.
  const foot = new Vector3(gates[0].x, gates[0].y + 0.02, gates[0].z + 12.6);
  const at = (x: number, y: number, z: number) => new Vector3(foot.x + x + ox, foot.y + y + oy, foot.z + z + oz);
  const eye = (v: Vector3) => v.clone().add(new Vector3(0, 1.55, 0));
  const pos = [at(0, 1.6, 3.4), at(0, 1.6, -2), at(0, 1.6, -9)];
  const tgt = [at(0, 3.0, -8.5), at(0, 2.4, -16), eye(gates[10]).add(new Vector3(0, -0.2, 0))];
  // a short climb: ~35 m of stairs, into the clouds
  const last = Math.min(gates.length - 16, 64);
  for (let i = 0; i <= last; i += 8) {
    pos.push(eye(gates[i]));
    tgt.push(eye(gates[Math.min(gates.length - 1, i + 14)]).add(new Vector3(0, -0.15, 0)));
  }
  const climbPos = new CatmullRomCurve3(pos, false, 'centripetal');
  const climbTgt = new CatmullRomCurve3(tgt, false, 'centripetal');
  // The foot's lens: its vertical fov, covering the aspect its horizontal one gives (a wider view keeps its width).
  const f = data.cameras.foot;
  const footV = f.vfov ?? 50;
  const footAspect = f.hfov ? Math.tan(rad(f.hfov) / 2) / Math.tan(rad(footV) / 2) : 1;
  // The descent: from high above and a little behind the hand-off camera, sinking onto it.
  const above = (layout: Layout): V3 => {
    const h = HANDOFF[layout];
    const fx = h.target[0] - h.position[0];
    const fz = h.target[2] - h.position[2];
    const l = Math.hypot(fx, fz) || 1;
    return [h.position[0] - (8 * fx) / l, h.position[1] + 22, h.position[2] - (8 * fz) / l];
  };
  const p = new Vector3();
  const t = new Vector3();
  return {
    above,
    pose(u, layout, out) {
      const pose = out ?? { position: [0, 0, 0], target: [0, 0, 0], fov: 50, roll: 0 };
      if (u < CUT) {
        // the climb: SWAP .. CUT, eased a touch at the start
        const g = (Math.min(Math.max(u, SWAP), CUT) - SWAP) / (CUT - SWAP);
        const k = Math.max(0, g * 0.9 + 0.1 * g * g);
        climbPos.getPoint(k, p);
        climbTgt.getPoint(k, t);
        pose.fov = footV;
        pose.cover = footAspect;
      } else {
        // the descent: eased out at the end, onto the hand-off view
        const h = HANDOFF[layout];
        const e = 1 - Math.pow(1 - clamp01((u - CUT) / (1 - CUT)), 2.2);
        const a = above(layout);
        p.set(lerp(a[0], h.position[0], e), lerp(a[1], h.position[1], e), lerp(a[2], h.position[2], e));
        t.set(...h.target);
        pose.fov = h.fov;
        pose.cover = h.size[0] / h.size[1];
      }
      pose.position[0] = p.x;
      pose.position[1] = p.y;
      pose.position[2] = p.z;
      pose.target[0] = t.x;
      pose.target[1] = t.y;
      pose.target[2] = t.z;
      pose.roll = 0;
      return pose;
    },
  };
}

/** The world's state along the journey: what the shared ink uniforms take (materials.ts). */
export interface Atmosphere {
  /** The drawing-in brush front's radius around the camera (m). */
  revealR: number;
  /** The mist bands: near, far (m). */
  mist: [number, number];
  /** The cloud sea: the visible distance's near, far (m), and how much of it (0..1). */
  fogUp: [number, number, number];
  /** The climb's clouds (beside the tunnel and below the stairs), and the plaza's layer the descent sinks through (0..1). */
  climbClouds: number;
  plazaClouds: number;
  /** A faint wash of sky behind everything. */
  sky: number;
}

export function atmosphere(u: number, out?: Atmosphere): Atmosphere {
  const a = out ?? { revealR: 0, mist: [0, 0], fogUp: [0, 0, 0], climbClouds: 0, plazaClouds: 0, sky: 0 };
  a.revealR = u < SWAP ? PAINT_R : u < CUT ? PAINT_R + (46 - PAINT_R) * smooth(SWAP, 0.24, u) : 90;
  a.mist[0] = u < CUT ? 14 : 26;
  a.mist[1] = u < CUT ? 55 : 63;
  // inside the sea the visible distance closes in as the camera climbs: 22-60 m when it starts, 0.4-3.5 m at the cut
  const inSea = u < CUT ? smooth(0.34, 0.585, u) : 0;
  a.fogUp[0] = lerp(22, 0.4, inSea);
  a.fogUp[1] = lerp(60, 3.5, inSea);
  a.fogUp[2] = u < CUT ? smooth(0.3, 0.4, u) : 0;
  // the climb's clouds (clouds.ts) come in only once the camera is inside the tunnel (it passes the first gate at
  // u ≈ 0.261), full a dozen gates in: none at the foot, none in the scroll's painting
  a.climbClouds = u < CUT ? smooth(0.27, 0.36, u) : 0;
  a.plazaClouds = u < CUT ? 0 : 1 - smooth(0.9, 0.98, u);
  a.sky = u < CUT ? 0.4 : 0.7;
  return a;
}

/** A vertical fov (deg) that keeps a horizontal one on a view of `aspect`. */
export const vfovFor = (hfov: number, aspect: number): number => deg(2 * Math.atan(Math.tan(rad(hfov) / 2) / aspect));

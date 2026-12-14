import { CatmullRomCurve3, Vector3 } from 'three';
import { JOURNEY_MARKS, JOURNEY_VH, tunedU } from '@/content/story';
import { HANDOFF } from '../plaza';
import { PLAZA_CLEAR_VH } from './clouds';
import type { CameraPose, Layout } from '../timeline';

/*
 * The ink journey's camera and atmosphere (spec §8i), pure functions of the journey's progress u
 * (0..1, timeline.ts `seq`), ported from the approved spike (art/realtime/ink/main.js):
 *   0 .. SWAP          the push into the hanging scroll's painting (the camera holds the foot: the painting is that view)
 *   SWAP .. TUNNEL_IN  through the big gate, across the forecourt, to the tunnel's first gate
 *   TUNNEL_IN .. CUT   a short climb up the stairs through the torii (Task 5d: ~1 vh of scroll, ~12 m of
 *                      stairs), into the sea of clouds, which closes in from SEA
 *   CUT                the hidden cut, inside the densest cloud, to high above the plaza
 *   CUT .. 1           the descent through the plaza's clouds onto the hub's hand-off camera (~1 vh of scroll: Task 6a)
 * The camera never rolls (up is always +y). Everything is in the plaza's coordinates (`toPlaza`).
 * Up to the cut every stretch keeps the scroll it was tuned at (story.ts `tunedU`); the descent is ~1 vh.
 */

export const SWAP = JOURNEY_MARKS.swap;
/** Where the camera passes the tunnel's first gate (createInkPath paces the approach to land it there). */
export const TUNNEL_IN = tunedU(0.35);
export const SEA = JOURNEY_MARKS.sea;
export const CUT = JOURNEY_MARKS.cut;
/** The brush front's radius while the painting is the view (m). */
export const PAINT_R = 19.5;
/** The tunnel's gates kept (of the export's 106): the climb's own, and as many again lost in its mist. */
export const TUNNEL_GATES = 44;
/** One viewport height of scroll, in the journey's u. */
const ONE_VH = 1 / JOURNEY_VH;
/**
 * The veil over the cut thins away over this much of the descent (vh after the cut): the plaza's clouds take over as the
 * cover from there (Task 8, point 4: it lifted at 0.16 vh, when most of the clouds' parting was already behind it).
 */
const VEIL_OUT_VH = [0.0258, 0.11] as const;
/** The veil's stream: how many of its layers pass per unit of the journey (~one every 0.25 vh of scroll). */
const VEIL_FLOW = 26 / tunedU(1);
/** The gate the climb ends at (the cut falls there, inside the cloud). */
const LAST = 19;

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
  // the tunnel: its first TUNNEL_GATES gates up the stairs (walking order is into -z)
  const tunnel = d.torii.filter((t) => !t.gate).sort((a, b) => b.p[2] - a.p[2]).slice(0, TUNNEL_GATES);
  const v = (p: readonly number[]): V3 => [p[0] - ox, p[1] - oy, p[2] - oz];
  const cam = (c: InkCamera): InkCamera => ({ ...c, p: v(c.p), t: v(c.t) });
  return {
    ...d,
    top: d.top - oy,
    plazaCentre: [0, d.plazaCentre[1] - oy, 0],
    torii: d.torii.filter((t) => t.gate || tunnel.includes(t)).map((t) => ({ ...t, p: v(t.p) })),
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
  /**
   * How fast the view grows as the climb starts at SWAP (d ln(size)/du of the big gate, FOOT_BACK ahead): the push
   * into the painting ends at this rate (Opening.render), so the hand-over keeps moving (Task 6c, motion audit 6).
   */
  handover(layout: Layout): number;
}

/** The climb's lens on a portrait view (Task 5d): a wider vertical fov, so no beam overhead fills a phone. */
const PORTRAIT_VFOV = 70;
/** How far before the big gate the foot stands (m): the gate spans about half the view either way. */
const FOOT_BACK: Record<Layout, number> = { desktop: 9, mobile: 11 };
/** The climb's smoothed gaze: its table's size, its Gaussian's width (u), its pitch kept (of its swing), its ease-in (u). */
const GAZE_N = 600;
const GAZE_SIGMA = 0.045;
const GAZE_PITCH = 0.5;
const GAZE_IN = 0.06;
const smooth01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/**
 * The climb's first speed at SWAP, as a share of its pace up the stairs (Task 6c, motion audit 6: it started from
 * rest, and the push into the painting eased to a stop: ~280 px at 1440×900 where the view barely moved). Lower
 * where the forecourt is too short to gather the rest of the pace smoothly.
 */
const HANDOVER = 0.5;

/**
 * The descent's share covered at x (0..1 of it): a cubic from the speed `v0` (in descents per descent: the climb's
 * pace, so the cut's two sides move at the same speed) to rest at the hand-off. It peaks a little before the middle
 * and eases onto the view as a quadratic (an ease-out of exponent 2: the motion audit's bound). Monotone for
 * v0 ≤ 3. Pure.
 */
export function descentEase(x: number, v0: number): number {
  return v0 * x + (3 - 2 * v0) * x * x + (v0 - 2) * x * x * x;
}

export function createInkPath(data: InkData): InkPath {
  // The stair line, from the torii themselves (each stands on it), in walking order (into -z).
  const gates = data.torii.filter((t) => !t.gate).map((t) => new Vector3(...t.p)).sort((a, b) => b.z - a.z);
  const big = data.torii.find((t) => t.gate);
  const G = big ? new Vector3(...big.p) : gates[0].clone().add(new Vector3(0, 0, 3.5));
  const ground = gates[0].y + 0.02;
  const eye = (v: Vector3, h = 1.55) => v.clone().add(new Vector3(0, h, 0));
  const last = Math.min(LAST, gates.length - 1);
  // The foot's lens: its vertical fov, covering the aspect its horizontal one gives (a wider view keeps its width).
  const f = data.cameras.foot;
  const footV = f.vfov ?? 50;
  const footAspect = f.hfov ? Math.tan(rad(f.hfov) / 2) / Math.tan(rad(footV) / 2) : 1;
  /**
   * The climb for a layout: the foot (FOOT_BACK before the big gate, looking a little up at it), through the
   * big gate, across the forecourt to the first tunnel gate, then up the stairs to gate LAST. Paced by arc
   * length: from rest at SWAP to the climb's speed at TUNNEL_IN, then steady to the cut.
   */
  const climb = (layout: Layout) => {
    const portrait = layout === 'mobile';
    const h = portrait ? 1.45 : 1.55;              // a touch lower on a phone: more of the tunnel's height in view
    const drop = portrait ? 0.4 : 0.15;           // and looking a little more along the stairs than up them
    const pos = [new Vector3(G.x, ground + 1.6, G.z + FOOT_BACK[layout]), new Vector3(G.x, ground + 1.6, G.z + 1.2), eye(gates[0], h)];
    const tgt = [new Vector3(G.x, ground + 2.55, G.z), eye(gates[6], h).add(new Vector3(0, 0.6 - drop, 0)), eye(gates[12], h).add(new Vector3(0, -drop, 0))];
    for (const i of [6, 12, last]) {
      pos.push(eye(gates[i], h));
      tgt.push(eye(gates[Math.min(gates.length - 1, i + 14)], h).add(new Vector3(0, -drop, 0)));
    }
    const P = new CatmullRomCurve3(pos, false, 'centripetal');
    const T = new CatmullRomCurve3(tgt, false, 'centripetal');
    // arc lengths: the approach (to the first tunnel gate, the 3rd point) and the whole. One table for the lengths
    // and the lookup (getUtoTmapping reads the curve's own, at arcLengthDivisions): a shorter one ran off its end
    // just before the cut (review 5d, I1)
    const N = 600;
    P.arcLengthDivisions = N;
    const lengths = P.getLengths();
    const total = lengths[N];
    let approach = 0;
    for (let i = 0; i <= N; i++) if (P.getPoint(i / N).z >= gates[0].z) approach = lengths[i];
    const vClimb = (total - approach) / (CUT - TUNNEL_IN); // m per u, up the stairs
    const span = TUNNEL_IN - SWAP;
    /**
     * Metres along the climb at u. From HANDOVER of the climb's pace at SWAP (moving as the push hands over) the
     * camera eases up to that pace (a smoothstep in speed over the first `r` of the approach, the length the
     * approach needs) and keeps it: it is never faster than the stairs' pace.
     */
    // (from f0 of the pace, a smoothstep in speed over the first r of the approach, then the pace: the approach's
    // length fixes r for a given f0, and f0 is kept where r fits)
    const A = approach / (vClimb * span);
    const f0 = Math.max(0, Math.min(HANDOVER, 2 * A - 1));
    const r = Math.min(1, Math.max(0.05, (2 * (1 - A)) / (1 - f0)));
    const ramp = (x: number) => (x < r ? f0 * x + (1 - f0) * r * ((x / r) ** 3 - (x / r) ** 4 / 2) : x - ((1 - f0) * r) / 2);
    const along = (u: number) => {
      if (u <= SWAP) return 0;
      if (u >= TUNNEL_IN) return Math.min(total, approach + vClimb * (u - TUNNEL_IN));
      return (approach * ramp((u - SWAP) / span)) / ramp(1);
    };
    const v0 = (approach / ramp(1) / span) * f0;
    return { P, T, total, along, vClimb, v0, fov: portrait ? PORTRAIT_VFOV : footV, cover: portrait ? 1 : footAspect };
  };
  const climbs: Record<Layout, ReturnType<typeof climb>> = { mobile: climb('mobile'), desktop: climb('desktop') };
  /**
   * The climb's gaze, smoothed (Task 6c, motion audit 7): aimed at the stairs 14 gates on, it nodded with their flights
   * and landings (pitch 15° → 6.6° → 16.9° over ~900 px, the turn rate pumping 0.1 → 3.4 °/100 px). A table of its look
   * directions over [SWAP, CUT], Gaussian-smoothed (GAZE_SIGMA), the pitch pulled halfway to its mean; eased in from
   * the raw gaze just after SWAP, so the foot still registers with the painting. Its position is untouched.
   */
  const p = new Vector3();
  const t = new Vector3();
  const gazes = {} as Record<Layout, Float64Array>;
  for (const layout of ['mobile', 'desktop'] as const) {
    const c = climbs[layout];
    const raw = new Float64Array(3 * (GAZE_N + 1));
    for (let i = 0; i <= GAZE_N; i++) {
      const k = c.P.getUtoTmapping(0, Math.min(c.along(SWAP + ((CUT - SWAP) * i) / GAZE_N), c.total));
      c.P.getPoint(k, p);
      c.T.getPoint(k, t).sub(p).normalize();
      raw[3 * i] = t.x;
      raw[3 * i + 1] = t.y;
      raw[3 * i + 2] = t.z;
    }
    const sig = (GAZE_SIGMA / (CUT - SWAP)) * GAZE_N;
    const reach = Math.ceil(3 * sig);
    const out = new Float64Array(raw.length);
    let pitchSum = 0;
    for (let i = 0; i <= GAZE_N; i++) {
      let x = 0, y = 0, z = 0;
      for (let j = -reach; j <= reach; j++) {
        const q = Math.min(GAZE_N, Math.max(0, i + j));
        const w = Math.exp(-(j * j) / (2 * sig * sig));
        x += raw[3 * q] * w;
        y += raw[3 * q + 1] * w;
        z += raw[3 * q + 2] * w;
      }
      const l = Math.hypot(x, y, z);
      out[3 * i] = x / l;
      out[3 * i + 1] = y / l;
      out[3 * i + 2] = z / l;
      pitchSum += Math.asin(out[3 * i + 1]);
    }
    const mean = pitchSum / (GAZE_N + 1);
    for (let i = 0; i <= GAZE_N; i++) {
      const pitch = Math.asin(out[3 * i + 1]);
      const flat = Math.hypot(out[3 * i], out[3 * i + 2]);
      const p2 = mean + GAZE_PITCH * (pitch - mean);
      out[3 * i] = (out[3 * i] / flat) * Math.cos(p2);
      out[3 * i + 2] = (out[3 * i + 2] / flat) * Math.cos(p2);
      out[3 * i + 1] = Math.sin(p2);
    }
    gazes[layout] = out;
  }
  // The descent: from high above and a little behind the hand-off camera, sinking onto it.
  const above = (layout: Layout): V3 => {
    const h = HANDOFF[layout];
    const fx = h.target[0] - h.position[0];
    const fz = h.target[2] - h.position[2];
    const l = Math.hypot(fx, fz) || 1;
    return [h.position[0] - (8 * fx) / l, h.position[1] + 22, h.position[2] - (8 * fz) / l];
  };
  return {
    above,
    handover: (layout) => climbs[layout].v0 / FOOT_BACK[layout],
    pose(u, layout, out) {
      const pose = out ?? { position: [0, 0, 0], target: [0, 0, 0], fov: 50, roll: 0 };
      if (u < CUT) {
        const c = climbs[layout];
        const k = c.P.getUtoTmapping(0, Math.min(c.along(u), c.total));
        c.P.getPoint(k, p);
        c.T.getPoint(k, t);
        if (u > SWAP) {
          // the smoothed gaze, eased in over GAZE_IN after SWAP, the look point as far ahead as it was
          const g = gazes[layout];
          const f = ((u - SWAP) / (CUT - SWAP)) * GAZE_N;
          const i = Math.min(GAZE_N - 1, Math.floor(f));
          const a = f - i;
          const w = smooth01((u - SWAP) / GAZE_IN);
          const far = t.distanceTo(p);
          const rx = (t.x - p.x) / far, ry = (t.y - p.y) / far, rz = (t.z - p.z) / far;
          let dx = lerp(g[3 * i], g[3 * i + 3], a), dy = lerp(g[3 * i + 1], g[3 * i + 4], a), dz = lerp(g[3 * i + 2], g[3 * i + 5], a);
          dx = lerp(rx, dx, w);
          dy = lerp(ry, dy, w);
          dz = lerp(rz, dz, w);
          const l = Math.hypot(dx, dy, dz);
          t.set(p.x + (dx / l) * far, p.y + (dy / l) * far, p.z + (dz / l) * far);
        }
        pose.fov = c.fov;
        pose.cover = c.cover;
      } else {
        // the descent: one continuous eased sink onto the hand-off view (descentEase: its first speed the climb's
        // own, so no step in speed across the hidden cut; at rest on the hand-off)
        const h = HANDOFF[layout];
        const a = above(layout);
        const len = Math.hypot(a[0] - h.position[0], a[1] - h.position[1], a[2] - h.position[2]);
        const e = descentEase(clamp01((u - CUT) / (1 - CUT)), (climbs[layout].vClimb * (1 - CUT)) / len);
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
  /**
   * The climb's clouds (beside the tunnel and below the stairs, 0..1); whether the plaza's layers the descent sinks
   * through still show (0..1: 1 from the cut, easing to 0 where the last of them is out, clouds.ts PLAZA_CLEAR_VH);
   * and how far the descent has gone (vh of scroll after the cut, -1 before it): each plaza cloud parts on its own
   * stretch of it (clouds.ts plazaCloudAt).
   */
  climbClouds: number;
  plazaClouds: number;
  descent: number;
  /** A faint wash of sky behind everything. */
  sky: number;
  /** The far mountains behind the torii (0..1): in the painting and up the climb, gone as the cloud sea closes. */
  far: number;
  /** The veil (0..1): streaming mist over the whole view inside the bank; all of it over the hidden cut. */
  veil: number;
  /** The veil's stream (its phase): follows the journey, so it runs on unbroken across the cut. */
  flow: number;
}

export function atmosphere(u: number, out?: Atmosphere): Atmosphere {
  const a = out ?? { revealR: 0, mist: [0, 0], fogUp: [0, 0, 0], climbClouds: 0, plazaClouds: 0, descent: -1, sky: 0, far: 0, veil: 0, flow: 0 };
  // the brush front opens out over the first ~1 vh of the climb
  a.revealR = u < SWAP ? PAINT_R : u < CUT ? PAINT_R + (46 - PAINT_R) * smooth(SWAP, SWAP + ONE_VH, u) : 90;
  // (every offset before the cut is in the journey's u as tuned at 6.45 vh: tunedU keeps its scroll)
  a.mist[0] = u < CUT ? 14 : 26;
  a.mist[1] = u < CUT ? 55 : 63;
  // inside the sea the visible distance closes in as the camera climbs: 22-60 m when it starts, 0.4-3.5 m at the cut
  // (Task 5d, round 2) by distance: the bank grows toward the camera from the tunnel's far end while the nearest
  // gates (within ~2.6 m) stay crisp, then in a last quick close it takes them too
  const inSea = u < CUT ? smooth(SEA - tunedU(0.02), CUT - tunedU(0.016), u) : 0;
  const last = u < CUT ? smooth(CUT - tunedU(0.016), CUT - tunedU(0.004), u) : 0;
  a.fogUp[0] = lerp(22, 2.6, inSea) - 2.2 * last;
  a.fogUp[1] = lerp(60, 5, inSea) - 1.5 * last;
  a.fogUp[2] = u < CUT ? smooth(SEA - tunedU(0.04), SEA + tunedU(0.01), u) : 0;
  // the climb's clouds (clouds.ts) come in only once the camera is inside the tunnel (TUNNEL_IN), full a
  // few gates in: none at the foot, none in the scroll's painting
  a.climbClouds = u < CUT ? smooth(TUNNEL_IN + tunedU(0.004), TUNNEL_IN + tunedU(0.045), u) : 0;
  // the plaza's clouds: the camera sinks through their layers, which part as it goes, each on its own stretch of the
  // scroll (clouds.ts), all of them out where the plaza beat starts (Task 8, point 4)
  a.descent = u < CUT ? -1 : (u - CUT) * JOURNEY_VH;
  a.plazaClouds = u < CUT ? 0 : 1 - smooth(CUT, CUT + PLAZA_CLEAR_VH * ONE_VH, u);
  a.sky = u < CUT ? 0.4 : 0.7;
  a.far = u < CUT ? 1 - smooth(SEA - tunedU(0.04), SEA + tunedU(0.01), u) : 0;
  // the veil closes over everything only in the climb's last ~0.06 vh (a quick final ramp: round 2), takes the whole
  // view across the cut, and thins away
  // over the descent's first ~0.16 vh, as the plaza's layers take over; its stream: a layer every ~0.25 vh
  a.veil = u < CUT ? smooth(CUT - tunedU(0.012), CUT - tunedU(0.002), u) : 1 - smooth(CUT + VEIL_OUT_VH[0] * ONE_VH, CUT + VEIL_OUT_VH[1] * ONE_VH, u);
  a.flow = u * VEIL_FLOW;
  return a;
}

/**
 * The hidden cut guaranteed in time as well as in scroll (Task 6c, motion audit 13): the full veil spans ~35 px of
 * scroll at 1440×900 (~0.04 vh), which a hard flick's damped progress can step across in one frame, showing a frame of
 * the far side through a thin veil. A frame that crosses CUT holds the veil whole for CUT_HOLD.frames frames and
 * CUT_HOLD.s seconds, whichever is longer. A jump (a deep link, "↑") is not a crossing: it lands where it jumped.
 */
export const CUT_HOLD = { frames: 2, s: 0.05, fade: 0.1 } as const;
export interface CutHold {
  side: number;
  frames: number;
  s: number;
  jumped: boolean;
  /** The held veil's release still to run (s): it eases out over CUT_HOLD.fade, never a pop (fix round 1, m2). */
  fade: number;
}
export const createCutHold = (): CutHold => ({ side: 0, frames: 0, s: 0, jumped: false, fade: 0 });
/** One frame at u (dt s since the last): whether the veil must be whole now. Fills `h` in place. */
export function holdCut(h: CutHold, u: number, dt: number): boolean {
  const side = u < CUT ? -1 : 1;
  if (h.side !== 0 && side !== h.side && !h.jumped) {
    h.frames = CUT_HOLD.frames;
    h.s = CUT_HOLD.s;
  }
  h.side = side;
  h.jumped = false;
  if (h.frames <= 0 && h.s <= 1e-6) return false;
  h.frames--;
  h.s -= dt;
  h.fade = CUT_HOLD.fade;
  return true;
}

/**
 * The veil the hidden cut asks for at least this frame (0..1): whole while holdCut holds it, then easing out over
 * CUT_HOLD.fade to nothing, so the held veil dissolves into the far side's own (a 1 → 0 step in one frame was a 50 ms
 * flash: fix round 1, m2). Fills `h` in place.
 */
export function cutVeil(h: CutHold, u: number, dt: number): number {
  if (holdCut(h, u, dt)) return 1;
  if (h.fade <= 0) return 0;
  h.fade = Math.max(0, h.fade - dt);
  const k = h.fade / CUT_HOLD.fade;
  return k * k * (3 - 2 * k);
}

/** A vertical fov (deg) that keeps a horizontal one on a view of `aspect`. */
export const vfovFor = (hfov: number, aspect: number): number => deg(2 * Math.atan(Math.tan(rad(hfov) / 2) / aspect));

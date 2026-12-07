import { projects, type Project, type ProjectSlug } from '@/content/projects';
import { FWD, HANDOFF, PLAZA_HALF, PLAZA_PLACES, POND, RIGHT, STALL, type Vec3, type Wing } from './plaza';
import type { CameraPose, Layout } from './timeline';

/*
 * The hub (spec §8f/§8g/§8h): the plaza the journey lands on, where the
 * scroll ends. Two wings around a koi pond: the client businesses on the
 * left, the own products on the right, each stall facing the arriving camera
 * across the pond. Pure numbers, venue-agnostic: a slot is a place on the
 * paving (x, z, its centre), the way it faces (rotY about y: 0 faces +z,
 * toward the arriving camera) and what stands there. The ink world
 * (ink/world.ts) draws the plaza; the mechanics (the camera, the 2D pan,
 * the tap) only need the slots.
 */

/**
 * What stands in a slot: `stall` a business client, `kiosk` an own product
 * (the same stall, the other wing), `spare` an empty dressed place in a wing
 * (ready for the next stall), `pond` the koi pond at the centre (its dive is
 * Task 5b's; until then nothing chooses it).
 */
export type HubKind = 'stall' | 'kiosk' | 'spare' | 'pond';

export interface HubSlot {
  kind: HubKind;
  /** The project it stands for (null: a spare place, the pond). */
  slug: ProjectSlug | null;
  /** Its place among the slots you can choose, -1 for one you cannot. */
  index: number;
  /** Its centre on the paving and the way it faces (rad about y; 0 faces +z). */
  x: number;
  z: number;
  rotY: number;
  /** Its frontage (m). */
  width: number;
  /** Its wing (null: the pond). */
  wing: Wing | null;
}

/**
 * The plaza for a list of projects, as the Blender script fills it: each
 * wing's places from the head outward, the businesses in the left wing and
 * the products in the right, in the data's order; a place with nobody is a
 * spare; the pond at the centre. A project with no place left is not placed
 * (the script refuses to build such a plaza: a wing needs another place).
 * Deterministic.
 */
export function hubLayout(list: readonly Project[]): HubSlot[] {
  const out: Omit<HubSlot, 'index'>[] = [];
  for (const wing of ['business', 'product'] as const) {
    const members = list.filter((p) => p.kind === wing);
    PLAZA_PLACES.filter((pl) => pl.wing === wing).forEach((pl, k) => {
      const p = members[k];
      out.push({
        kind: p ? (wing === 'business' ? 'stall' : 'kiosk') : 'spare',
        slug: p?.slug ?? null,
        x: pl.position[0],
        z: pl.position[2],
        rotY: (pl.yaw * Math.PI) / 180,
        width: STALL.w,
        wing,
      });
    });
  }
  out.push({ kind: 'pond', slug: null, x: POND.centre[0], z: POND.centre[2], rotY: 0, width: 2 * POND.ra, wing: null });
  // The order you choose them in: the business wing from the head out, then the products.
  let index = 0;
  return out.map((s) => ({ ...s, index: s.kind === 'stall' || s.kind === 'kiosk' ? index++ : -1 }));
}

/** The plaza of the real projects. */
export const HUB: readonly HubSlot[] = hubLayout(projects);

/** The slots you can choose, in index order (the pond joins them with its dive, Task 5b). */
export const pickable = (slots: readonly HubSlot[]): HubSlot[] => slots.filter((s) => s.index >= 0).sort((a, b) => a.index - b.index);
/** The pond's slot. */
export const pondSlot = (slots: readonly HubSlot[]): HubSlot => slots.find((s) => s.kind === 'pond')!;

/* ---------------------------------------------------------------- geometry */

/** A local point of a slot (its own frame: x along the frontage, z out of its front) in the world. */
export function slotPoint(s: HubSlot, lx: number, ly: number, lz: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const c = Math.cos(s.rotY);
  const n = Math.sin(s.rotY);
  out[0] = s.x + lx * c + lz * n;
  out[1] = ly;
  out[2] = s.z - lx * n + lz * c;
  return out;
}

/** A slot's footprint on the paving (world AABB of its plinth). */
export function footprint(s: HubSlot): { x0: number; x1: number; z0: number; z1: number } {
  if (s.kind === 'pond') {
    const a = Math.abs(RIGHT[0]) * POND.ra + Math.abs(FWD[0]) * POND.rb;
    const b = Math.abs(RIGHT[2]) * POND.ra + Math.abs(FWD[2]) * POND.rb;
    return { x0: s.x - a, x1: s.x + a, z0: s.z - b, z1: s.z + b };
  }
  const xs: number[] = [];
  const zs: number[] = [];
  for (const lx of [-STALL.w / 2, STALL.w / 2]) {
    for (const lz of [-STALL.d / 2, STALL.d / 2]) {
      const p = slotPoint(s, lx, 0, lz);
      xs.push(p[0]);
      zs.push(p[2]);
    }
  }
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
}

/** A stall's front (four world corners, bottom-left first): what a tap or a hover chooses it by. */
export function frontCorners(s: HubSlot): Vec3[] {
  const w = s.width / 2;
  return [slotPoint(s, -w, 0, STALL.front), slotPoint(s, w, 0, STALL.front), slotPoint(s, w, STALL.h, STALL.front), slotPoint(s, -w, STALL.h, STALL.front)];
}

/* ---------------------------------------------------------------- the camera */

export interface Pan {
  x: number;
  z: number;
}

/** A pan (m on the paving: x across the plaza, z along it, + back toward the entrance) as a world offset [dx, dz]. */
export function panOffset(pan: Pan, out: [number, number] = [0, 0]): [number, number] {
  out[0] = RIGHT[0] * pan.x - FWD[0] * pan.z;
  out[1] = RIGHT[2] * pan.x - FWD[2] * pan.z;
  return out;
}

/** The frame's aspect of a layout's hand-off camera (the real-time view covers the view as the frame does). */
export const handoffAspect = (layout: Layout): number => HANDOFF[layout].size[0] / HANDOFF[layout].size[1];

const scratchOffset: [number, number] = [0, 0];

/**
 * The camera over the plaza at a pan: the journey's hand-off camera (its last
 * frame), moved over the paving. `cover` is the frame's aspect: the camera
 * frames the view as the frame does (object-fit: cover). Pure: with `out` it
 * fills it in place.
 */
export function hubPose(layout: Layout, pan: Pan, out?: CameraPose): CameraPose {
  const h = HANDOFF[layout];
  const pose = out ?? { position: [0, 0, 0], target: [0, 0, 0], fov: h.fov, roll: 0 };
  const [dx, dz] = panOffset(pan, scratchOffset);
  pose.position[0] = h.position[0] + dx;
  pose.position[1] = h.position[1];
  pose.position[2] = h.position[2] + dz;
  pose.target[0] = h.target[0] + dx;
  pose.target[1] = h.target[1];
  pose.target[2] = h.target[2] + dz;
  pose.fov = h.fov;
  pose.roll = 0;
  pose.cover = handoffAspect(layout);
  return pose;
}

/** The vertical fov that frames a view of `aspect` as a frame of `frameAspect` and vertical fov `fov` covers it (object-fit: cover). */
export function coverFov(fov: number, frameAspect: number, aspect: number): number {
  const tanV = Math.tan(((fov / 2) * Math.PI) / 180);
  const t = aspect > frameAspect ? (tanV * frameAspect) / aspect : tanV;
  return (2 * Math.atan(t) * 180) / Math.PI;
}

/** A world point on screen (CSS px) through a pose, with its depth along the view (≤ 0 behind the camera). */
export function project(pose: CameraPose, view: { w: number; h: number }, p: readonly [number, number, number], out = { x: 0, y: 0, depth: 0 }) {
  const [cx, cy, cz] = pose.position;
  let fx = pose.target[0] - cx;
  let fy = pose.target[1] - cy;
  let fz = pose.target[2] - cz;
  const fl = Math.hypot(fx, fy, fz);
  fx /= fl;
  fy /= fl;
  fz /= fl;
  // right = forward × up(0,1,0); up' = right × forward
  let rx = -fz;
  let rz = fx;
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  const ux = -rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy;
  const dx = p[0] - cx;
  const dy = p[1] - cy;
  const dz = p[2] - cz;
  const depth = dx * fx + dy * fy + dz * fz;
  const aspect = view.w / view.h;
  const fov = pose.cover ? coverFov(pose.fov, pose.cover, aspect) : pose.fov;
  const tanV = Math.tan(((fov / 2) * Math.PI) / 180);
  const sx = (dx * rx + dz * rz) / (depth * tanV * aspect);
  const sy = (dx * ux + dy * uy + dz * uz) / (depth * tanV);
  out.x = ((sx + 1) / 2) * view.w;
  out.y = ((1 - sy) / 2) * view.h;
  out.depth = depth;
  return out;
}

/* ---------------------------------------------------------------- the pan */

export interface PanBounds {
  x: [number, number];
  z: [number, number];
}

const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** How far the camera may pull back behind the arrival frame (m). */
const PULL_BACK = 3;
/** The head of the plaza (m along FWD, from its centre): the kerb in front of the camphor (build_torii DARK_B - 1.4). */
const HEAD_KERB = 8.3;
/**
 * Toward the head the camera ends up over the camphor looking into the forest, where the far views
 * (projected from the plaza's centre) show their seams: the along bound keeps 60 % of the way (Task 4b).
 */
const HEAD_SHARE = 0.6;
/** On a phone, the frame's side edge may pass the plaza's wall by this much at most (m, at the aim point's distance). */
const EDGE_OUT = 1;

/**
 * How far the plaza pans (Task 4b's measured bounds): across, to each wing
 * (a phone, whose view is narrow, needs the most, but its frame's edge never
 * passes the wall by more than EDGE_OUT; its camera aims left of the axis, so
 * its bounds are asymmetric); along, from a little behind the arrival frame
 * (z 0, the entrance end) toward the head.
 */
export function hubPanBounds(slots: readonly HubSlot[], view: { w: number; h: number }): PanBounds {
  const stalls = slots.filter((s) => s.kind !== 'pond');
  const half = Math.max(...stalls.map((s) => Math.abs(s.x * RIGHT[0] + s.z * RIGHT[2]))) - 1.3;
  const along = Math.min(...stalls.map((s) => s.x * FWD[0] + s.z * FWD[2]));
  const depth = HEAD_KERB - Math.max(-13, along - 2.5);
  const z: [number, number] = [-(depth + 1) * HEAD_SHARE, PULL_BACK];
  const portrait = view.w / Math.max(view.h, 1) < 1;
  if (!portrait) return { x: [-0.6 * half, 0.6 * half], z };
  const across = half + 0.8;
  const h = HANDOFF.mobile;
  const a0 = dot(h.position, RIGHT);
  const d = [h.target[0] - h.position[0], h.target[1] - h.position[1], h.target[2] - h.position[2]];
  const dl = Math.hypot(d[0], d[1], d[2]);
  // Where the view's axis meets the paving, and the frame's half width there.
  const reach = -h.position[1] / (d[1] / dl);
  const tanV = Math.tan(((h.fov / 2) * Math.PI) / 180);
  const halfW = reach * tanV * handoffAspect('mobile');
  const lim = PLAZA_HALF.across + EDGE_OUT - halfW;
  return { x: [Math.max(-across, -lim - a0), Math.min(across, lim - a0)], z };
}

/** A drag past an edge gives at most this share of the axis' range (then springs back). */
export const RUBBER = 0.15;

const clamp = (v: number, [min, max]: readonly [number, number]) => (v < min ? min : v > max ? max : v);
export const clampPan = (pan: Pan, b: PanBounds): Pan => ({ x: clamp(pan.x, b.x), z: clamp(pan.z, b.z) });

/** A value past [min, max] gives ever less, never more than RUBBER of the range (a rubber band). */
function rubber(v: number, [min, max]: readonly [number, number]): number {
  const limit = RUBBER * (max - min);
  if (v > max) return max + limit * (1 - Math.exp(-(v - max) / limit));
  if (v < min) return min - limit * (1 - Math.exp(-(min - v) / limit));
  return v;
}

/** Metres on the paving per CSS px of drag where the hand-off camera looks, for a layout and a view. */
export function metresPerPx(layout: Layout, view: { w: number; h: number }): number {
  const h = HANDOFF[layout];
  const d = [h.target[0] - h.position[0], h.target[1] - h.position[1], h.target[2] - h.position[2]];
  const dist = -h.position[1] / (d[1] / Math.hypot(d[0], d[1], d[2]));
  const fov = coverFov(h.fov, handoffAspect(layout), view.w / Math.max(view.h, 1));
  return (2 * dist * Math.tan(((fov / 2) * Math.PI) / 180)) / Math.max(view.h, 1);
}

/**
 * A drag of dx, dy CSS px over the plaza (owner, round 2): it grabs the
 * world on both axes (the ground under the finger follows it) and is always a
 * free 2D pan, never the page's scroll. `raw` is the drag's own unbounded
 * position (carry it through the drag); `pan` is where the plaza goes, which
 * past an edge gives a little (a rubber band). On release, `clampPan` it: the
 * scene's damping springs it back.
 */
export function panDrag(raw: Pan, dx: number, dy: number, k: number, b: PanBounds): { raw: Pan; pan: Pan } {
  const next = { x: raw.x - dx * k, z: raw.z - dy * k };
  return { raw: next, pan: { x: rubber(next.x, b.x), z: rubber(next.z, b.z) } };
}

/* ------------------------------------------------------------------ fling */

/** How far back a release's velocity is read (ms). */
export const FLING_WINDOW = 80;
/** A finger still this long (ms) before it lets go had stopped: no glide (as Android's and Flutter's trackers judge it). */
export const FLING_STOP = 40;
/** The glide after a release: the pan decays toward pan + v / FLING_DECAY (x(t) = v/k·(1 − e^(−kt)), as iOS scrolls). */
export const FLING_DECAY = 4;
/** No glide faster than this (m/s): a wild flick ends at the edge with a small give, never flung past it. */
export const FLING_MAX = 24;

/** A drag's recent moves (CSS px and ms), oldest first, kept to the last FLING_WINDOW: the fling's velocity. */
export interface DragSample {
  t: number;
  x: number;
  y: number;
}

/**
 * The plaza's velocity as a drag lets go (m/s on the paving; Task 6c, motion audit 3): from its moves over the last
 * FLING_WINDOW ms (k metres per px, grabbed: the world moves against the finger). Nothing if the finger had stopped.
 */
export function flingVelocity(samples: readonly DragSample[], upAt: number, k: number): Pan {
  const last = samples[samples.length - 1];
  if (!last || upAt - last.t > FLING_STOP) return { x: 0, z: 0 };
  const first = samples.find((s) => last.t - s.t <= FLING_WINDOW) ?? last;
  const dt = (last.t - first.t) / 1000;
  if (dt < 0.012) return { x: 0, z: 0 };
  let x = (-(last.x - first.x) * k) / dt;
  let z = (-(last.y - first.y) * k) / dt;
  const v = Math.hypot(x, z);
  if (v > FLING_MAX) {
    x *= FLING_MAX / v;
    z *= FLING_MAX / v;
  }
  return { x, z };
}

/** Where a fling glides to: on by v / FLING_DECAY, inside the bounds. */
export const flingTarget = (pan: Pan, v: Pan, b: PanBounds): Pan => clampPan({ x: pan.x + v.x / FLING_DECAY, z: pan.z + v.z / FLING_DECAY }, b);

/**
 * A drag let go at `pan` with velocity `v` (Task 6c fix round 1, I1): where the plaza goes and whether it glides. Let
 * go past an edge (already in the rubber band) it springs back, no glide; inside, it glides toward flingTarget.
 */
export function releaseGlide(pan: Pan, v: Pan, b: PanBounds): { target: Pan; glide: boolean } {
  const inside = pan.x >= b.x[0] && pan.x <= b.x[1] && pan.z >= b.z[0] && pan.z <= b.z[1];
  if (!inside || (v.x === 0 && v.z === 0)) return { target: clampPan(pan, b), glide: false };
  return { target: flingTarget(pan, v, b), glide: true };
}

/**
 * One frame of the glide on one axis toward its target (s: where it is, its velocity per s): first order at
 * FLING_DECAY, so it leaves at the release's own speed when the target is the free glide's (x = v/k·(1 − e^(−kt))),
 * slower when an edge clamped it, and never passes the target (it was given 2.2-3.7 m past the edge by a spring).
 * Frame-rate independent; lands exactly.
 */
export function glideStep(s: { x: number; v: number }, target: number, dt: number): void {
  const next = target + (s.x - target) * Math.exp(-FLING_DECAY * dt);
  s.v = dt > 0 ? (next - s.x) / dt : 0;
  s.x = Math.abs(next - target) < 1e-5 ? target : next;
  if (s.x === target) s.v = 0;
}

/* ---------------------------------------------------------------- picking */

/** A slot's front as drawn: its four corners on screen (CSS px) and its distance, for picking. */
export interface ScreenQuad {
  index: number;
  depth: number;
  pts: number[];
}

function inQuad(x: number, y: number, p: readonly number[]): boolean {
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const xi = p[2 * i];
    const yi = p[2 * i + 1];
    const xj = p[2 * j];
    const yj = p[2 * j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The slot under a point (the nearest where fronts overlap), or -1. */
export function pickSlot(point: { x: number; y: number }, quads: readonly ScreenQuad[]): number {
  let best = -1;
  let depth = Infinity;
  for (const q of quads) {
    if (q.depth > 0 && q.depth < depth && inQuad(point.x, point.y, q.pts)) {
      best = q.index;
      depth = q.depth;
    }
  }
  return best;
}

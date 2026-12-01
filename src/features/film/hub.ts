import { projects, type Project, type ProjectSlug } from '@/content/projects';
import { SHOP_HALF, VARIANT_WIDTH, type StreetVariant } from './street';
import type { CameraPose, Layout } from './timeline';

/*
 * The hub (spec §8f, revised by the owner): a plaza where every client is a
 * lit stall, every product a smaller kiosk, and one dark stall, yours, stands
 * at its head, on the axis the camera arrives along (the place of honour). The
 * scroll ends here, and the plaza is the end of the page. Pure numbers,
 * venue-agnostic: a slot is a place on the ground (x, z), the way it faces
 * (rotY about y: 0 faces +z, toward the arriving camera), its frontage, and
 * what stands there. The venue (scene/Hub.ts `createHubVenue`) dresses the
 * slots; the mechanics (the camera, the 2D pan, the tap) only need them.
 *
 * Each slot's origin is its kerb front-centre (the shop kit's and the street
 * kit's convention): its facade stands FACE_Z behind it, along its facing.
 */

/** The facades' line behind each slot's origin (the shop kit's and the street kit's). */
export const FACE_Z = -1.36;

/**
 * What stands in a slot: `lead` the first featured case (the shop kit the
 * camera comes out of, at the origin), `stall` every other business client
 * (lit), `kiosk` a product (smaller), `dark` your business (the head of the
 * plaza, the last one you can choose), `filler` an anonymous closed neighbour.
 */
export type HubKind = 'lead' | 'stall' | 'kiosk' | 'dark' | 'filler';

export interface HubSlot {
  kind: HubKind;
  /** The project it stands for (null: the dark stall and the fillers). */
  slug: ProjectSlug | null;
  /** Its place among the slots you can choose, -1 for a filler. */
  index: number;
  /** Its origin on the ground (the kerb front-centre) and the way it faces (rad about y; 0 faces +z). */
  x: number;
  z: number;
  rotY: number;
  /** Its frontage (m). */
  width: number;
  /** The placeholder venue's dressing hint: which street-kit variant stands there (the lead is the shop kit). */
  variant: StreetVariant;
}

/** Each front's height and depth (m): build_street.py VARIANTS, the shop kit's 3.41 m (SHOP_CONTRACT). */
export const FRONT: Record<StreetVariant | 'lead', { h: number; d: number }> = {
  lead: { h: 3.41, d: 3.2 },
  a: { h: 5.8, d: 3.0 },
  b: { h: 3.9, d: 3.4 },
  c: { h: 6.6, d: 3.0 },
  d: { h: 3.3, d: 2.6 },
};
const front = (s: HubSlot) => FRONT[s.kind === 'lead' ? 'lead' : s.variant];

/** The plaza's half width at its kerbs (m): the two wings face each other across it. */
export const HALF_WIDTH = 6.4;
/** Where the wings start, in front of the head row's kerb (m). */
const WING_START = 1.2;
/** Business clients alternate these two lit fronts. */
const STALL_VARIANTS: readonly StreetVariant[] = ['a', 'c'];

/**
 * The plaza for a list of projects. The head row faces the arriving camera:
 * the lead (featured[0], at the origin), the dark stall (the head, on the
 * axis), a closed neighbour. Then every other business client and every
 * product, in the data's order, alternate between the left wing (facing +x)
 * and the right wing (facing -x), each wing running from the head toward the
 * entrance. Deterministic, overlap-free, and it grows with the number of
 * clients (the wings get longer).
 */
export function hubLayout(list: readonly Project[]): HubSlot[] {
  const lead = list.find((p) => p.featured && p.kind === 'business') ?? null;
  const others = [...list.filter((p) => p.kind === 'business' && p !== lead), ...list.filter((p) => p.kind === 'product')];
  const out: Omit<HubSlot, 'index'>[] = [];

  // The head row, left to right, edge to edge from the lead's left edge (or from the dark stall's).
  let left = lead ? -SHOP_HALF : -VARIANT_WIDTH.b / 2;
  const head = (kind: HubKind, slug: ProjectSlug | null, variant: StreetVariant, width: number) => {
    out.push({ kind, slug, x: left + width / 2, z: 0, rotY: 0, width, variant });
    left += width;
  };
  if (lead) head('lead', lead.slug, 'a', 2 * SHOP_HALF);
  head('dark', null, 'b', VARIANT_WIDTH.b);
  head('filler', null, 'c', VARIANT_WIDTH.c);
  const axis = out.find((s) => s.kind === 'dark')!.x;

  // The wings: kerbs at the axis ± HALF_WIDTH, their facades looking across the plaza.
  const run = [WING_START, WING_START];
  others.forEach((p, i) => {
    const side = i % 2;
    const kind: HubKind = p.kind === 'product' ? 'kiosk' : 'stall';
    const variant = kind === 'kiosk' ? 'd' : STALL_VARIANTS[Math.floor(i / 2) % STALL_VARIANTS.length];
    const width = VARIANT_WIDTH[variant];
    // Facing +x (left), a slot's frontage runs toward -z in its own frame: its origin is its centre either way.
    out.push({ kind, slug: p.slug, x: axis + (side === 0 ? -HALF_WIDTH : HALF_WIDTH), z: run[side] + width / 2, rotY: side === 0 ? Math.PI / 2 : -Math.PI / 2, width, variant });
    run[side] += width;
  });

  let index = 0;
  const pickOrder = out.filter((s) => s.kind !== 'filler' && s.kind !== 'dark');
  const indexOf = new Map(pickOrder.map((s) => [s, index++]));
  const darkIndex = index;
  return out.map((s) => ({ ...s, index: s.kind === 'filler' ? -1 : s.kind === 'dark' ? darkIndex : indexOf.get(s)! }));
}

/** The plaza of the real projects. */
export const HUB: readonly HubSlot[] = hubLayout(projects);

export const darkSlot = (slots: readonly HubSlot[]): HubSlot => slots.find((s) => s.kind === 'dark')!;
/** The slots you can choose, in index order (the dark stall last). */
export const pickable = (slots: readonly HubSlot[]): HubSlot[] => slots.filter((s) => s.index >= 0).sort((a, b) => a.index - b.index);
/** How far the plaza runs from the head toward the entrance (the longer wing's end, m). */
export const plazaDepth = (slots: readonly HubSlot[]): number => Math.max(WING_START, ...slots.filter((s) => s.rotY !== 0).map((s) => s.z + s.width / 2));

/* ---------------------------------------------------------------- geometry */

/** A local point of a slot (its own frame: x along the frontage, z out of it) in the world. */
export function slotPoint(s: HubSlot, lx: number, ly: number, lz: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const c = Math.cos(s.rotY);
  const n = Math.sin(s.rotY);
  out[0] = s.x + lx * c + lz * n;
  out[1] = ly;
  out[2] = s.z - lx * n + lz * c;
  return out;
}

/** A slot's footprint on the ground (world AABB: its frontage × its depth behind the kerb). */
export function footprint(s: HubSlot): { x0: number; x1: number; z0: number; z1: number } {
  const { d } = front(s);
  const a = slotPoint(s, -s.width / 2, 0, 0);
  const b = slotPoint(s, s.width / 2, 0, FACE_Z - d);
  return { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[2], b[2]), z1: Math.max(a[2], b[2]) };
}

/** A slot's front (four world corners on its facade, bottom-left first): what a tap or a hover chooses it by. */
export function frontCorners(s: HubSlot): [number, number, number][] {
  const { h } = front(s);
  const w = s.width / 2;
  return [slotPoint(s, -w, 0, FACE_Z), slotPoint(s, w, 0, FACE_Z), slotPoint(s, w, h, FACE_Z), slotPoint(s, -w, h, FACE_Z)];
}

/* ---------------------------------------------------------------- the camera */

/**
 * The plaza seen from above at a high three-quarter angle, from the entrance,
 * looking down the axis at the head. Per layout: the camera's height, how far
 * back of the plaza's entrance it stands, and where it looks (z, as a share
 * from the head's kerb to the entrance). The phone stands nearer: its view is
 * narrow, the pan carries it across.
 */
export const HUB_VIEW: Record<Layout, { height: number; back: number; look: number; lookY: number; fov: number }> = {
  mobile: { height: 10, back: 5, look: 0.45, lookY: 1.6, fov: 62 },
  desktop: { height: 15, back: 11, look: 0.34, lookY: 1.4, fov: 38 },
};

export interface Pan {
  x: number;
  z: number;
}

/** The camera over the plaza at a pan (m on the ground, from the arrival frame). Pure: with `out` it fills it in place. */
export function hubPose(slots: readonly HubSlot[], layout: Layout, pan: Pan, out?: CameraPose): CameraPose {
  const v = HUB_VIEW[layout];
  const axis = darkSlot(slots).x;
  const depth = plazaDepth(slots);
  const pose = out ?? { position: [0, 0, 0], target: [0, 0, 0], fov: v.fov, roll: 0 };
  pose.position[0] = axis + pan.x;
  pose.position[1] = v.height;
  pose.position[2] = depth + v.back + pan.z;
  pose.target[0] = axis + pan.x;
  pose.target[1] = v.lookY;
  pose.target[2] = v.look * depth + pan.z;
  pose.fov = v.fov;
  pose.roll = 0;
  return pose;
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
  const tanV = Math.tan(((pose.fov / 2) * Math.PI) / 180);
  const aspect = view.w / view.h;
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

/**
 * How far the plaza pans: across, to each wing (a phone, whose view is
 * narrow, needs the most); and along, from a little behind the arrival frame
 * (z 0, the entrance end) to over the head.
 */
export function hubPanBounds(slots: readonly HubSlot[], view: { w: number; h: number }): PanBounds {
  const portrait = view.w / Math.max(view.h, 1) < 1;
  const across = portrait ? HALF_WIDTH + 0.8 : 0.6 * HALF_WIDTH;
  const toHead = plazaDepth(slots) + 1;
  return { x: [-across, across], z: [-toHead, PULL_BACK] };
}

/** How far the camera may pull back behind the arrival frame (m). */
const PULL_BACK = 3;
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

/** Metres on the ground per CSS px of drag at the plaza's centre, for a layout and a view. */
export function metresPerPx(layout: Layout, view: { w: number; h: number }): number {
  const v = HUB_VIEW[layout];
  const dist = Math.hypot(v.height - v.lookY, v.back + 4);
  return (2 * dist * Math.tan(((v.fov / 2) * Math.PI) / 180)) / Math.max(view.h, 1);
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

/* ---------------------------------------------------------------- signs */

/** A wing stall's blade sign (m): how far it stands out of the facade, its height and its centre's height. */
export const BLADE_SIGN = { out: 1.75, h: 0.46, y: 3.05 } as const;

/** Each front's sign band (m, in its own frame): centre height and height (build_street.py `sign`, SHOP_CONTRACT sign_face). */
export const SIGN_BAND: Record<StreetVariant | 'lead', { y: number; h: number }> = {
  lead: { y: 3.04, h: 0.24 },
  a: { y: 2.725, h: 0.29 },
  b: { y: 3.2, h: 0.44 },
  c: { y: 2.74, h: 0.26 },
  d: { y: 2.715, h: 0.27 },
};

/** How tall a slot's sign stands on screen (CSS px) from a pose: its top and bottom edges projected. */
export function signHeightPx(s: HubSlot, pose: CameraPose, view: { w: number; h: number }): number {
  const band = SIGN_BAND[s.kind === 'lead' ? 'lead' : s.variant];
  const top = project(pose, view, slotPoint(s, 0, band.y + band.h / 2, FACE_Z + 0.12));
  const topY = top.y;
  const bottom = project(pose, view, slotPoint(s, 0, band.y - band.h / 2, FACE_Z + 0.12));
  if (top.depth <= 0 || bottom.depth <= 0) return 0;
  return Math.abs(bottom.y - topY);
}

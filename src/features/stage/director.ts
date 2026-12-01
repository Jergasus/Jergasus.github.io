import { BEATS, type Dressing, type SectionId, type ShopState } from '@/content/showcase';
/** Plain tuple vector, three.js axes: +x right, +y up. */
export type Vec3 = [number, number, number];

/** The shop's place in the scene (metres, three.js axes). The camera is fixed. */
export interface ShopPose {
  position: Vec3;
  rotationY: number;
  scale: number;
}

/** 'desktop' is `(min-width: 64rem)` (1024px), where the case card leaves the bottom and sits left. */
export type Layout = 'mobile' | 'desktop';

/** Media query that selects the 'desktop' layout. */
export const DESKTOP_QUERY = '(min-width: 64rem)';

export interface StageFrame extends Omit<ShopState, 'dressing'> {
  section: SectionId;
  progress: number;
  pose: ShopPose;
  dressing: Dressing;
  dressingTo: Dressing;
  /** Cross-fade from `dressing` to `dressingTo`, 0..1. */
  dressingMix: number;
}

/** State settles over the first 75% of a section; the last 25% blends into the next. */
const SETTLE = 0.75;

const TURN = -0.35;
const pose = (x: number, y: number, z: number, scale = 1): ShopPose => ({ position: [x, y, z], rotationY: TURN, scale });

/*
 * The shop is ~4 m wide. Desktop: both case cards sit on the left, so the
 * shop goes right in both. `products` keeps the
 * process position and shrinks to 0 in place. Task 6 tunes these by eye.
 */
export const POSES: Record<Layout, Record<SectionId, ShopPose>> = {
  desktop: {
    hero: pose(1.6, 0, 0),
    opening: pose(0, 0, 0),
    'le-tigre-cakes': pose(1.8, 0, 0),
    'los-3-toboganes': pose(1.8, 0, 0),
    process: pose(0, 0, 0),
    products: pose(0, 0, 0, 0),
    contact: pose(0, 0, 0.8),
  },
  mobile: {
    hero: pose(0, 0.9, -1.2, 0.7),
    opening: pose(0, 0.9, -1.2, 0.7),
    'le-tigre-cakes': pose(0, 0.9, -1.2, 0.7),
    'los-3-toboganes': pose(0, 0.9, -1.2, 0.7),
    process: pose(0, 0.9, -1.2, 0.7),
    products: pose(0, 0.9, -1.2, 0),
    contact: pose(0, 0.9, -0.8, 0.7),
  },
};

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Which section holds the viewport centre, and how far through it.
 * Progress 0 = section top at the centre, 1 = bottom at the centre.
 * Zero-height rects are skipped; indices refer to the full list.
 */
export function sectionProgress(
  rects: readonly { top: number; height: number }[],
  viewportH: number,
): { index: number; progress: number } {
  const c = viewportH / 2;
  let last = -1;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (r.height <= 0) continue;
    if (last < 0 && c < r.top) return { index: 0, progress: 0 };
    if (c < r.top) return { index: i, progress: 0 }; // gap between sections
    if (c <= r.top + r.height) return { index: i, progress: (c - r.top) / r.height };
    last = i;
  }
  return last < 0 ? { index: 0, progress: 0 } : { index: last, progress: 1 };
}

/** Fresh frame; only for the first call, then reuse it as `out`. */
const makeFrame = (): StageFrame => ({
  shutter: 0,
  door: 0,
  explode: 0,
  lights: 0,
  screen: null,
  visible: true,
  section: 'hero',
  progress: 0,
  pose: { position: [0, 0, 0], rotationY: 0, scale: 1 },
  dressing: 'neutral',
  dressingTo: 'neutral',
  dressingMix: 0,
});

/**
 * The shop's pose and state at `progress` through section `index`.
 * Pass `out` to write in place with no allocation (the per-frame form).
 */
export function frameAt(index: number, progress: number, layout: Layout, out: StageFrame = makeFrame()): StageFrame {
  const i = Math.min(Math.max(Math.round(index), 0), BEATS.length - 1);
  const p = clamp01(progress);
  const beat = BEATS[i];
  const hasNext = i < BEATS.length - 1;
  const next = hasNext ? BEATS[i + 1] : beat;
  const s = smoothstep(p / SETTLE);
  const w = hasNext ? smoothstep((p - SETTLE) / (1 - SETTLE)) : 0;
  const { from, to } = beat;
  const nf = next.from;

  out.section = beat.id;
  out.progress = p;

  out.shutter = lerp(lerp(from.shutter, to.shutter, s), nf.shutter, w);
  out.door = lerp(lerp(from.door, to.door, s), nf.door, w);
  out.explode = lerp(lerp(from.explode, to.explode, s), nf.explode, w);
  out.lights = lerp(lerp(from.lights, to.lights, s), nf.lights, w);

  out.dressing = from.dressing;
  out.dressingTo = w > 0 ? nf.dressing : from.dressing;
  out.dressingMix = out.dressingTo !== out.dressing ? w : 0;

  const flip = w >= 0.5;
  const late = s >= 0.5;
  out.screen = flip ? nf.screen : late ? to.screen : from.screen;
  out.visible = flip ? nf.visible : late ? to.visible : from.visible;

  const poses = POSES[layout];
  const a = poses[beat.id];
  const b = poses[next.id];
  const o = out.pose;
  // A hidden shop keeps its neighbour's place and only shrinks (to 0 at the flip, back up after it).
  const fromHidden = !to.visible;
  const toHidden = !nf.visible;
  const src = fromHidden ? b : a;
  const dst = toHidden ? a : b;
  for (let k = 0; k < 3; k++) o.position[k] = lerp(src.position[k], dst.position[k], w);
  o.rotationY = lerp(src.rotationY, dst.rotationY, w);
  let scale = a.scale;
  if (hasNext) {
    if (toHidden && to.visible) scale = a.scale * Math.max(0, 1 - 2 * w);
    else if (fromHidden) scale = b.scale * Math.max(0, 2 * w - 1);
    else scale = lerp(a.scale, b.scale, w);
  }
  o.scale = scale;
  return out;
}

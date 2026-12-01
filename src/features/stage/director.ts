import { BEATS, type Dressing, type SectionId, type ShopState } from '@/content/showcase';
/** Plain tuple vector, three.js axes: +x right, +y up. */
export type Vec3 = [number, number, number];

/** The shop's place in the scene (metres, three.js axes). The camera is fixed. */
export interface ShopPose {
  position: Vec3;
  rotationY: number;
  scale: number;
}

/**
 * The kit's footprint centre along z (it is 3.41 m deep, its front at z = 0):
 * the shop turns about it (shopRig.ts `inner`).
 */
export const SHOP_CENTRE_Z = 3.41 / 2;

/**
 * 'desktop' is `(min-width: 64rem)` (1024px), where the case card leaves the
 * bottom and sits left. 'landscape' is a phone held sideways (short and wide,
 * below 64rem): the copy keeps the left half and the shop stands on the right,
 * as on a desktop, on a lens that fits the short view. 'mobile' is the rest.
 */
export type Layout = 'mobile' | 'landscape' | 'desktop';

/** Media query that selects the 'desktop' layout. */
export const DESKTOP_QUERY = '(min-width: 64rem)';
/** Media query that selects the 'landscape' layout (globals.css repeats it for the copy). */
export const LANDSCAPE_QUERY = '(max-width: 63.99rem) and (orientation: landscape) and (max-height: 32rem)';

/** The layout for the two media queries' answers. */
export function pickLayout({ desktop, landscape }: { desktop: boolean; landscape: boolean }): Layout {
  if (desktop) return 'desktop';
  return landscape ? 'landscape' : 'mobile';
}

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

/**
 * The 3/4 turn of the approved renders: the camera stood 30° to the left, so
 * the shop shows its front and its LEFT side wall (esc-1, esc-3). Here the
 * camera is fixed and the shop turns instead, a little less than 30° because
 * sitting right of centre already shows some of that wall.
 */
const TURN = 0.42;
const pose = (x: number, y: number, z: number, scale = 1, rotationY = TURN): ShopPose => ({ position: [x, y, z], rotationY, scale });

/*
 * Tuned by eye against the approved renders (esc-1…6 at 1440×900, esc-m1/m3/m6
 * at 390×844) with the lens of `lensFov`. Desktop: the copy and the case cards
 * sit on the left, so the shop stands right (esc-1, esc-3); the exploded
 * process shop sits centre-left under the heading (esc-5). Phones: the shop
 * fills most of the width, below the copy in the hero, opening and contact,
 * above the case card in the cases, inside the stage box in the process.
 * `products` keeps the process place and shrinks to 0 there.
 */
export const POSES: Record<Layout, Record<SectionId, ShopPose>> = {
  desktop: {
    hero: pose(1.95, 0.27, 0),
    opening: pose(1.95, 0.27, 0),
    'le-tigre-cakes': pose(2.0, 0.3, 0),
    'los-3-toboganes': pose(2.0, 0.3, 0),
    process: pose(-0.5, -0.15, 0, 0.74, 0.55),
    products: pose(-0.5, -0.15, 0, 0, 0.55),
    contact: pose(1.95, 0.2, 0),
  },
  // The copy holds the left half (globals.css, the short landscape block): the shop stands right of it.
  landscape: {
    hero: pose(3.1, 0.7, 0, 0.82),
    opening: pose(3.1, 0.7, 0, 0.82),
    'le-tigre-cakes': pose(3.1, 0.7, 0, 0.82),
    'los-3-toboganes': pose(3.1, 0.7, 0, 0.82),
    process: pose(-0.2, 0.2, 0, 0.62, 0.55),
    products: pose(-0.2, 0.2, 0, 0, 0.55),
    contact: pose(3.1, 0.6, 0, 0.82),
  },
  mobile: {
    hero: pose(0, -2.55, 0),
    opening: pose(0, -2.65, 0),
    // High enough to clear the card's top even with a two-line name (Los Tres / Toboganes).
    'le-tigre-cakes': pose(0, 1.5, 0),
    'los-3-toboganes': pose(0, 1.5, 0),
    process: pose(-0.1, 0.55, 0, 0.6, 0.55),
    products: pose(-0.1, 0.55, 0, 0, 0.55),
    contact: pose(0, -2.3, 0),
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
 * Zero-height rects are skipped; indices refer to the full list. Pass `out`
 * to write in place (the per-frame form).
 */
export function sectionProgress(
  rects: readonly { top: number; height: number }[],
  viewportH: number,
  out: { index: number; progress: number } = { index: 0, progress: 0 },
): { index: number; progress: number } {
  const c = viewportH / 2;
  let index = 0;
  let progress = 0;
  let last = -1;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (r.height <= 0) continue;
    if (c < r.top) {
      // Above the first section, or in a gap before this one.
      index = last < 0 ? 0 : i;
      last = -2;
      break;
    }
    if (c <= r.top + r.height) {
      index = i;
      progress = (c - r.top) / r.height;
      last = -2;
      break;
    }
    last = i;
  }
  if (last >= 0) {
    index = last;
    progress = 1;
  }
  out.index = index;
  out.progress = progress;
  return out;
}

/**
 * How far a section has handed over to the next one, 0..1: nothing over its
 * first 75%, then eased to 1 at its end. The page backdrop cross-fades by it.
 */
export function handoff(progress: number): number {
  return smoothstep((clamp01(progress) - SETTLE) / (1 - SETTLE));
}

/** The dressing that dominates the look: the one being left until the cross-fade is half done. */
export function shownDressing(frame: Pick<StageFrame, 'dressing' | 'dressingTo' | 'dressingMix'>): Dressing {
  return frame.dressingMix >= 0.5 ? frame.dressingTo : frame.dressing;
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
  const w = hasNext ? handoff(p) : 0;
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

/**
 * The frame at a continuous rail position `t` = section index + progress
 * (0 at the top of the first section, BEATS.length at the end of the last),
 * the form the damped scroll uses.
 */
export function railFrame(t: number, layout: Layout, out?: StageFrame): StageFrame {
  const last = BEATS.length - 1;
  const rail = Math.min(Math.max(t, 0), BEATS.length);
  const index = Math.min(Math.floor(rail), last);
  return frameAt(index, rail - index, layout, out);
}

/**
 * The fixed camera (the shop moves, not the camera): it looks at `target`
 * from `distance` m, `elevation` radians above the horizon, like the renders
 * (build_shop.py `mockup_camera`: 6° up, far away on a long lens).
 */
export const CAMERA_RIG = { distance: 25, elevation: (6 * Math.PI) / 180, target: [0, 1.6, 0] as Vec3 } as const;

/**
 * What the lens must show at the target distance (m). Desktop: the renders'
 * 80 mm lens on a 36 mm sensor (25 × 36 / 80 = 11.25 m across), so the shop
 * fills about half the width; never less than `height` tall on a very wide
 * screen. Phones: a narrower stage, so the shop fills most of the width.
 */
export const STAGE_VIEW = {
  distance: CAMERA_RIG.distance,
  desktop: { width: 11.25, height: 6.6 },
  landscape: { width: 11.25, height: 6.6 },
  mobile: { width: 7, height: 7 },
} as const;

/** Below this width a desktop shows up to 25% more stage, so the shop keeps clear of the left-hand card. */
const DESKTOP_FULL_WIDTH = 1440;

/** Vertical field of view (degrees) that shows at least the layout's stage width and height. */
export function lensFov(width: number, height: number, layout: Layout): number {
  const aspect = width > 0 && height > 0 ? width / height : 1;
  const view = STAGE_VIEW[layout];
  const roomy = layout === 'desktop' && width > 0 ? Math.min(Math.max(DESKTOP_FULL_WIDTH / width, 1), 1.25) : 1;
  const visibleH = Math.max((view.width * roomy) / aspect, view.height);
  return (2 * Math.atan(visibleH / 2 / STAGE_VIEW.distance) * 180) / Math.PI;
}

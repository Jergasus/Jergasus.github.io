import { SHOT_PIECES } from '@/content/shots/pieces';
import { JOURNEY_END, SECTION_VH, beatAt, type BeatId } from '@/content/story';
import { hubPose } from './hub';
import { NEXT_SHOP_X } from './street';

/*
 * The film as a pure function of its progress p (spec §6, §8b, §8g). Every
 * scene value comes from `frameAt(p, layout)`, so a jump to any p, a reload or
 * a reverse scroll renders exactly the same state. Only p itself is damped
 * (FilmScene.tsx).
 *
 * The film is the journey (spec §8i), in real time: its progress `seq` (0..1,
 * the ink path's u, film/ink/path.ts: the hanging scroll, the climb, the
 * clouds, the descent) ends on the plaza's hand-off camera. There the plaza
 * goes live (`plaza`, then `hub`): the scroll ends there. The journey's camera
 * is the ink path's (the scene's, from the world's data); this frame holds the
 * plaza's. The 2D pan over the plaza is interaction state, layered on by the
 * scene, never stored here.
 *
 * The approved act 1 (the dive through a shop's glass, its site building
 * itself, then explorable) lives on for the stall stories (shopTimeline.ts):
 * `spikeFrameAt(s)` on the spike's own clock s (branch spike/dive, world.ts:
 * the approach, the glass, the landing, the build), `aliveFrameAt(t)` for the
 * built site's explorable hold, and Task 3's paper unfold `linearNext(u)`.
 */

export type Vec3 = [number, number, number];
export type Layout = 'mobile' | 'desktop';

export interface CameraPose {
  position: Vec3;
  target: Vec3;
  /** Vertical field of view (deg), authored for the layout's design aspect (see fitFov). */
  fov: number;
  roll: number;
  /**
   * The aspect of the frame the fov belongs to, when the camera must frame the view as that frame covers it
   * (object-fit: cover, hub.ts coverFov): the plaza's hand-off camera. Unset: fitFov.
   */
  cover?: number;
}

/** A stall story's own sections (shopTimeline.ts), named in its frames. */
export type StoryBeatId = 'dive' | 'build' | 'alive' | 'exit';

export interface FilmFrame {
  p: number;
  beat: BeatId | StoryBeatId;
  /** 0..1 inside the beat. */
  local: number;
  camera: CameraPose;
  /** The warm flash as the camera goes through the glass, 0..1. */
  flash: number;
  /** The ripple rings spreading after the glass, 0..1 (0 and 1 show nothing). */
  ripple: number;
  /** How far the site has assembled, 0 before the build beat, 1 once every piece is in. */
  build: number;
  /** Each piece's eased flight into its slot: 0 away, 1 in place, a little over 1 on the click. */
  snap: number[];
  /** No visible subtitles (spec §8d): always 0, kept for the interface. */
  subtitle: number;

  /** True once the camera is through the glass (the shop hides, the sketch's washi shows). */
  crossed: boolean;
  /** The tiny "Jesús García" and the scroll cue (beat 1), 0..1 opacity. */
  name: number;
  cue: number;
  /** The camera's idle breathing weight (the scene adds the motion with its clock). */
  idle: number;
  /** Glass: the reflection band's position, the pane turning into light, the halo around the window. */
  sheen: number;
  glass: number;
  halo: number;
  /** How much the warm light is drawn to the window as we dive, 0..1. */
  pull: number;
  /** Speed streaks at the edges, 0..1. */
  streak: number;
  /** The sketch's reveal radius (world units) and the dust's opacity. */
  grid: number;
  dust: number;
  /** The page settling (turning to face you, outlines fading), 0..1. */
  settle: number;
  /** The page's tilt while it builds: [x, y] radians. */
  pageRot: [number, number];
  /** Each piece's distance off the page (shrinks as it settles), as a factor. */
  depth: number;
  /** The page's push back on each click (summed). */
  kick: number;
  /** The outlines (frame + pieces): draw progress, click glow, overall fade. */
  draw: number[];
  glow: number[];
  outline: number;
  /** The frame (the page behind the pieces): its top-to-bottom scan. */
  scan: number;
  /** Each piece: opacity, colour flood after the click, edge flash on the click. */
  appear: number[];
  flood: number[];
  pieceFlash: number[];
  /** Beats 4 and 5: the built page is explorable (its glowing outline, the label, the tap that opens the real site), 0..1. */
  explore: number;
  /** Which featured case's page is the explorable one: 0 (beat 4) or 1 (beat 5). */
  exploreCase: number;
  /** No beat is a placeholder now (always 0, kept for the interface). */
  placeholder: number;
  /** The hub is live (the camera has landed over the plaza): its taps, its pan, the dark stall's cue, 0..1. */
  hub: number;

  /* beat 5: out one window and into the next */
  /** The night street around the camera, 0..1 (0: none drawn; it lights up as the camera comes out). */
  street: number;
  /** The first shop's pane, turned to light as the camera comes out through it, 0..1. */
  exitGlass: number;
  /** The next shop's glass: its reflection band, the pane turning to light, the halo. */
  nextSheen: number;
  nextGlass: number;
  nextHalo: number;
  /** The beat-5 passage over the frame: a softer warm flash, already weighted, and its streaks, 0..1. */
  passage: number;
  passageStreak: number;
  /** True once the camera is through the next shop's glass (its paper space). */
  paper: boolean;
  /** The paper build, 0 before beat 5 and 1 once unfolded: the packet arriving, the side flaps, each fold (top to bottom), each piece flopping in. */
  unfold: number;
  paperIn: number;
  flaps: number;
  folds: number[];
  pop: number[];
  /** The print coming alive: paper and ink (0) to the site's own screen colours (1). */
  ink: number;
  /** The floating WhatsApp pill: hidden through act 1 and the exit, it fades in as the plaza starts, 0..1. */
  pill: number;
  /** The fly build's HUD (HUD_LABELS): each label's strength and its decode progress, 0..1 (hud.ts). */
  hud: number[];
  decode: number[];
  /** A stall's story (shopTimeline.ts `shopFrameAt`), not the film: no journey, no plaza. */
  shop: boolean;
  /** The journey's progress, 0 (the hanging scroll) .. 1 (the plaza's hand-off view), linear in p (the ink path's u). */
  seq: number;
  /** The journey has landed on the plaza (its hand-off view). */
  plaza: boolean;
}

/** Beat 3's HUD labels: three pieces, both buttons as one, and the page's size. */
export const HUD_LABELS = ['header', 'hero', 'text', 'buttons', 'size'] as const;
export type HudLabel = (typeof HUD_LABELS)[number];
export const HUD_COUNT = HUD_LABELS.length;

/* ---------------------------------------------------------------- shop numbers */

/** The window glass (`window_screen`, art/blender/SHOP_CONTRACT.md): centre, front face and size, metres. */
export const WINDOW = { x: -0.65, y: 1.634, z: -1.445, w: 2.02, h: 1.212 } as const;
/** Where the night camera looks (the shop's centre). */
const SHOP_CENTRE: Vec3 = [0, 1.75, -1.6];

/* ---------------------------------------------------------------- the spike's clock */

const T = { p0: 0.025, pc: 0.3, pl: 0.44, settleA: 0.84, settleB: 0.95, end: 0.98 } as const;
/** The spike clock's marks (the shop stories map their dive and build onto it): start, crossing, landing, end. */
export const SPIKE_CLOCK = T;
/** The site is complete once the last piece is in (its window's end). */
const BUILT = 0.835;

/* ---------------------------------------------------------------- the pieces */

/** The pieces of the site, in the order of the shot's slices (src/content/shots). */
export const PIECE_NAMES = SHOT_PIECES;
export type PieceName = (typeof PIECE_NAMES)[number];
export const PIECE_COUNT = PIECE_NAMES.length;
/** Which captured shot each layout builds from. */
export const SHOT_LAYOUT = { mobile: '390', desktop: '1440' } as const satisfies Record<Layout, string>;

interface Timing {
  /** When the piece flies in (spike clock). */
  win: [number, number];
  /** When its outline draws. */
  draw: [number, number];
}
/** The frame first (the page behind), then each piece. From the spike, the frame's outline starts at the landing. */
const FRAME_TIMING: Timing = { win: [0.575, 0.64], draw: [0.44, 0.515] };
const PIECE_TIMING: readonly Timing[] = [
  { win: [0.61, 0.69], draw: [0.47, 0.53] },
  { win: [0.645, 0.735], draw: [0.495, 0.575] },
  { win: [0.7, 0.78], draw: [0.54, 0.6] },
  { win: [0.74, 0.81], draw: [0.565, 0.615] },
  { win: [0.765, 0.835], draw: [0.58, 0.63] },
];
/** When a piece clicks into place. */
const snapAt = (t: Timing) => t.win[0] + 0.72 * (t.win[1] - t.win[0]);

/**
 * The HUD (spec §8e, item 3), on the spike clock: each label shows as its
 * piece starts flying in and decodes until it clicks into place (the buttons'
 * one spans both, its tick settling as the second floods with colour); the
 * size label decodes with the frame's outline. They all fade as the page
 * turns to face you.
 */
const HUD_TIMING: readonly [number, number][] = [
  [PIECE_TIMING[0].win[0], snapAt(PIECE_TIMING[0])],
  [PIECE_TIMING[1].win[0], snapAt(PIECE_TIMING[1])],
  [PIECE_TIMING[2].win[0], snapAt(PIECE_TIMING[2])],
  [PIECE_TIMING[3].win[0], snapAt(PIECE_TIMING[4]) + 0.022],
  [FRAME_TIMING.draw[0], FRAME_TIMING.draw[1]],
];
const HUD_IN = 0.015;
const HUD_OUT: [number, number] = [T.settleA + 0.015, T.settleA + 0.055];

/* ---------------------------------------------------------------- per layout */

interface LayoutSpec {
  /** The aspect the layout is authored for (fitFov keeps its width on narrower views). */
  aspect: number;
  fov: number;
  startZ: number;
  startY: number;
  /** How far past the glass the camera lands. */
  d2: number;
  page: { w: number; h: number; dist: number };
  /** Sideways sway of the camera while the page builds. */
  sway: number;
  /** How far the camera moves in as the page settles, as a share of the page distance. */
  push: number;
  /** How far below the page's centre the camera looks (world units): the page sits a touch high. */
  lift: number;
  /** The page's starting yaw. */
  yaw: number;
}

const tanHalf = (fov: number) => Math.tan(((fov / 2) * Math.PI) / 180);

function layoutSpec(layout: Layout): LayoutSpec {
  const mobile = layout === 'mobile';
  const aspect = mobile ? 390 / 844 : 1440 / 900;
  const fov = mobile ? 50 : 38;
  const tanV = tanHalf(fov);
  const tanH = tanV * aspect;
  // Night: the shop small in the dark (as the spike).
  const startZ = Math.max(5.4 / 2 / (tanH * (mobile ? 0.8 : 0.55)), 3.8 / 2 / (tanV * 0.5));
  const d1 = startZ - WINDOW.z;
  // Match the speed at the crossing: before = d1 · 2.6 u^1.6, after = 3 d2 (1 - v)^2.
  const d2 = (2.6 * d1 * (T.pl - T.pc)) / (3 * (T.pc - T.p0));
  // The page: the shot's own proportions. A phone's settles at ~80% of the height, with air
  // around it (no push in as it settles), and a touch above centre, clear of the bottom chrome.
  const h = 5;
  const w = mobile ? (h * 390) / 844 : (h * 1440) / 900;
  const dist = mobile
    ? Math.max(w / 2 / (tanH * 0.9), h / 2 / (tanV * 0.8))
    : Math.max(w / 2 / (tanH * 0.82), h / 2 / (tanV * 0.62));
  const push = mobile ? 0 : 0.1;
  const lift = mobile ? 2 * 0.035 * dist * tanV : 0;
  return { aspect, fov, startZ, startY: 1.9, d2, page: { w, h, dist }, sway: mobile ? 0.78 : 1.3, push, lift, yaw: mobile ? 0.22 : 0.34 };
}

export const LAYOUTS: Record<Layout, LayoutSpec> = { mobile: layoutSpec('mobile'), desktop: layoutSpec('desktop') };

/* ---------------------------------------------------------------- act 2: the exit, and Task 3's linear beat 5 (kept) */

/** The most folds a paper page has (frame arrays are this long). */
export const MAX_FOLDS = 6;
/** How the next site's page is folded, per layout: `folds` horizontal folds (an accordion) and a letter fold in three columns. */
export const PAPER: Record<Layout, { folds: number; cols: 3 }> = { mobile: { folds: 5, cols: 3 }, desktop: { folds: 4, cols: 3 } };

/*
 * The linear beat 5's own clock (u, 0..1), as Task 3 tuned it: three sections
 * about as long as each other in scroll (out, down the street and into the
 * next take one build; the paper unfold another; the explorable hold as long
 * as beat 4).
 */
const BUILD_VH = SECTION_VH.build;
const NEXT_VH = 2 * SECTION_VH.build + SECTION_VH.alive;
const CROSS = BUILD_VH / NEXT_VH;
const SETTLED = 2 * CROSS;
/** A share of the way to the next glass, and of the unfold after it. */
const toGlass = (t: number) => t * CROSS;
const toSettled = (t: number) => CROSS + t * (SETTLED - CROSS);
const HOLD = 1 - SETTLED;
const N = {
  exit: toGlass(0.34),
  glide: [toGlass(0.2), toGlass(0.84)],
  dive: toGlass(0.72),
  aim: toGlass(0.94),
  cross: CROSS,
  land: toSettled(0.267),
  unfold: [toSettled(0.067), toSettled(0.933)],
  settle: [toSettled(0.867), SETTLED],
  explore: [SETTLED, SETTLED + 0.06 * HOLD],
  out: [1 - 0.18 * HOLD, 1],
} as const;
/** The linear beat 5's sections on its own clock u: the next glass, the landing past it, the paper settled. */
export const LINEAR_NEXT = { dive: N.dive, cross: CROSS, land: N.land, settled: SETTLED } as const;
/** Eye height on the street (m). */
const EYE = 1.75;
/** Where the camera looks on the street: the facades' middle. */
const STREET_LOOK = { y: 1.75, z: -1.6 } as const;

interface NextSpec {
  /** The camera on beat 4's settled page (z), the page's z, and how far out on the street it pulls back (z). */
  zA: number;
  pageZ: number;
  zOut: number;
  /** Where the camera comes out through the first window, as a share of the pull-back. */
  exitShare: number;
  /** How far past the next glass the camera lands (the paper space, linear beat 5). */
  d2: number;
}

const smoothT = (t: number) => t * t * (3 - 2 * t);
/** The scroll (vh) the short effects were first authored on (0.23 p of Task 3's 18.1 vh run): they keep that length. */
const SPAN_VH = 0.23 * 18.1;

function nextSpec(layout: Layout): NextSpec {
  const L = LAYOUTS[layout];
  const zA = WINDOW.z - L.d2 - L.page.dist * L.push;
  const pageZ = WINDOW.z - L.d2 - L.page.dist;
  // Far enough out on the street to see the shop and its neighbours: the phone needs the distance for the width.
  const zOut = layout === 'mobile' ? 12 : 8;
  // Solve smoothstep(t) = the share of the pull-back where the glass is.
  const share = (WINDOW.z - zA) / (zOut - zA);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (smoothT(mid) < share) lo = mid;
    else hi = mid;
  }
  // Match the speed at the next glass: before = Δz · 2.2 / (cross - dive), after = 3 d2 / (land - cross).
  const d2 = ((zOut - WINDOW.z) * 2.2 * (N.land - N.cross)) / (3 * (N.cross - N.dive));
  return { zA, pageZ, zOut, exitShare: lo, d2 };
}

const NEXT_SPECS: Record<Layout, NextSpec> = { mobile: nextSpec('mobile'), desktop: nextSpec('desktop') };

/** Where the linear beat 5's paper page stands (its centre), past Task 3's second shop's window. */
export function nextPageCentre(layout: Layout, out: Vec3 = [0, 0, 0]): Vec3 {
  out[0] = NEXT_SHOP_X + WINDOW.x;
  out[1] = WINDOW.y;
  out[2] = WINDOW.z - NEXT_SPECS[layout].d2 - LAYOUTS[layout].page.dist;
  return out;
}

/** Portrait views build the site in its phone layout (spec §8d). */
export const layoutFor = (aspect: number): Layout => (aspect < 1 ? 'mobile' : 'desktop');

/** Where the page stands (its centre), for the scene. */
export function pageCentre(layout: Layout, out: Vec3 = [0, 0, 0]): Vec3 {
  const L = LAYOUTS[layout];
  out[0] = WINDOW.x;
  out[1] = WINDOW.y;
  out[2] = WINDOW.z - L.d2 - L.page.dist;
  return out;
}

/** Where the camera lands past the glass (the sketch's origin). */
export function landing(layout: Layout, out: Vec3 = [0, 0, 0]): Vec3 {
  out[0] = WINDOW.x;
  out[1] = WINDOW.y;
  out[2] = WINDOW.z - LAYOUTS[layout].d2;
  return out;
}

/**
 * The vertical fov to render with on a view of `aspect`: the authored one on
 * views at least as wide as the layout's design, and wider on narrower views
 * so the authored width still fits (a tall phone sees the whole shop).
 */
export function fitFov(fov: number, layout: Layout, aspect: number): number {
  const design = LAYOUTS[layout].aspect;
  if (aspect >= design) return fov;
  return (2 * Math.atan((tanHalf(fov) * design) / aspect) * 180) / Math.PI;
}

/* ---------------------------------------------------------------- easing */

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t: number, s = 2.4) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
const gauss = (x: number, w: number) => Math.exp(-(x / w) * (x / w));
/** Float, then click: ease to a hover just short of the slot, then snap in with a little overshoot. */
const snapEase = (t: number) => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const H = 0.9;
  const S = 0.72;
  if (t < S) return H * easeOutCubic(t / S);
  return H + (1 - H) * easeOutBack((t - S) / (1 - S));
};

/* ---------------------------------------------------------------- the frame */

export function createFrame(): FilmFrame {
  return {
    p: 0,
    beat: 'foot',
    local: 0,
    camera: { position: [0, 0, 0], target: [0, 0, 0], fov: 40, roll: 0 },
    flash: 0,
    ripple: 0,
    build: 0,
    snap: new Array(PIECE_COUNT).fill(0),
    subtitle: 0,
    crossed: false,
    name: 1,
    cue: 1,
    idle: 1,
    sheen: 0,
    glass: 0,
    halo: 0,
    pull: 0,
    streak: 0,
    grid: 0,
    dust: 0,
    settle: 0,
    pageRot: [0, 0],
    depth: 1,
    kick: 0,
    draw: new Array(PIECE_COUNT + 1).fill(0),
    glow: new Array(PIECE_COUNT + 1).fill(0),
    outline: 1,
    scan: 0,
    appear: new Array(PIECE_COUNT).fill(0),
    flood: new Array(PIECE_COUNT).fill(0),
    pieceFlash: new Array(PIECE_COUNT).fill(0),
    explore: 0,
    exploreCase: 0,
    placeholder: 0,
    hub: 0,
    street: 0,
    exitGlass: 0,
    nextSheen: -0.5,
    nextGlass: 0,
    nextHalo: 0,
    passage: 0,
    passageStreak: 0,
    paper: false,
    unfold: 0,
    paperIn: 0,
    flaps: 0,
    folds: new Array(MAX_FOLDS).fill(0),
    pop: new Array(PIECE_COUNT).fill(0),
    ink: 0,
    pill: 0,
    hud: new Array(HUD_COUNT).fill(0),
    decode: new Array(HUD_COUNT).fill(0),
    shop: false,
    seq: 0,
    plaza: false,
  };
}

/** Puts a frame back to createFrame's state, in place (no allocation). */
export function clearFrame(out: FilmFrame): FilmFrame {
  const fresh = CLEAR;
  for (const key of Object.keys(fresh) as (keyof FilmFrame)[]) {
    const v = fresh[key];
    if (Array.isArray(v)) {
      const arr = out[key] as number[];
      for (let i = 0; i < v.length; i++) arr[i] = (v as number[])[i];
    } else if (key === 'camera') {
      const c = out.camera;
      c.position[0] = c.position[1] = c.position[2] = 0;
      c.target[0] = c.target[1] = c.target[2] = 0;
      c.fov = 40;
      c.roll = 0;
      c.cover = undefined;
    } else (out as unknown as Record<string, unknown>)[key] = v;
  }
  return out;
}
const CLEAR = createFrame();

/**
 * How quickly the plaza goes live once the arrival is complete (p, from the journey's end into the hold after it):
 * ~0.017 vh of scroll, live (hub ≥ 0.5) ~8 px past the arrival at 900 px tall.
 */
const HUB_RAMP = 0.004;
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * The film's state at progress p for a layout: the journey's progress (`seq`),
 * then the plaza from the hand-off on, its camera the hand-off camera (the
 * scene adds the pan; during the journey it takes the ink path's). Pure: with
 * `out` it fills that frame in place and allocates nothing.
 */
export function frameAt(p: number, layout: Layout, out: FilmFrame = createFrame()): FilmFrame {
  p = clamp01(p);
  clearFrame(out);
  const beat = beatAt(p);
  out.p = p;
  out.beat = beat.id;
  out.local = clamp01((p - beat.from) / (beat.to - beat.from));
  hubPose(layout, ORIGIN, out.camera);
  out.seq = p >= JOURNEY_END ? 1 : p / JOURNEY_END;
  out.plaza = p >= JOURNEY_END;
  // The ink world is drawn all along the journey (spec §8i), and the plaza is part of it.
  out.street = 1;
  // The plaza is live once the arrival is complete (Task 8, point 5; owner: "la línea del bottom con toda la info
  // aparece antes de haber completado el scroll en la plaza y poderte mover"): the descent done, the camera at rest on
  // the hand-off view; its taps, hover, pan and chrome all at once, nothing looking usable before it is (Task 6a had it
  // live from the plaza beat on, while the camera still sank). The pill shows with it; the name and the cue only at
  // the foot.
  out.hub = smoothstep(JOURNEY_END, JOURNEY_END + HUB_RAMP, p);
  out.pill = out.hub;
  const foot = BEAT_FOOT_END;
  out.name = 1 - smoothstep(0.25 * foot, 0.9 * foot, p);
  // the scroll cue: gone at the first scroll (~40 px: Task 6d, item 6)
  out.cue = 1 - smoothstep(0.004 * foot, 0.045 * foot, p);
  out.idle = 0;
  out.outline = 0;
  out.depth = 0;
  return out;
}

const ORIGIN = { x: 0, z: 0 } as const;
const BEAT_FOOT_END = beatAt(0).to;

/**
 * The approved spike's dive and build on its own clock s (T.p0 → T.end): the
 * approach to a shop's glass, through it, the landing, and the site building
 * itself. The stall stories map their dive and build onto it. Pure: with
 * `out` it fills that frame in place.
 */
export function spikeFrameAt(s: number, layout: Layout, out: FilmFrame = createFrame()): FilmFrame {
  const L = LAYOUTS[layout];
  s = clamp01(s);
  out.p = 0;
  out.beat = s < T.pl ? 'dive' : 'build';
  out.local = s < T.pl ? clamp01((s - T.p0) / (T.pl - T.p0)) : clamp01((s - T.pl) / (T.end - T.pl));
  out.subtitle = 0;
  out.seq = 0;
  out.plaza = false;

  const crossed = s >= T.pc;
  out.crossed = crossed;
  const u = clamp01((s - T.p0) / (T.pc - T.p0));
  const cam = out.camera;
  const pos = cam.position;
  const look = cam.target;
  cam.cover = undefined;

  /* camera */
  if (!crossed) {
    const e = Math.pow(u, 2.6);
    const k = smooth(0, 0.8, u);
    pos[0] = lerp(0, WINDOW.x, k);
    pos[1] = lerp(L.startY, WINDOW.y, k);
    pos[2] = lerp(L.startZ, WINDOW.z, e);
    look[0] = lerp(SHOP_CENTRE[0], WINDOW.x, k);
    look[1] = lerp(SHOP_CENTRE[1], WINDOW.y, k);
    look[2] = lerp(SHOP_CENTRE[2], WINDOW.z - 30, k);
    cam.fov = L.fov + 26 * Math.pow(smooth(T.pc - 0.11, T.pc, s), 2);
    cam.roll = 0.07 * smooth(T.pc - 0.08, T.pc, s);
  } else {
    const v = clamp01((s - T.pc) / (T.pl - T.pc));
    const e = 1 - Math.pow(1 - v, 3);
    // The sway starts at the landing, so the camera is still at the dive/build boundary.
    const sway = Math.sin(Math.PI * smooth(T.pl, T.settleB, s));
    const settle = smooth(T.settleA, T.settleB + 0.02, s);
    pos[0] = WINDOW.x - L.sway * sway;
    pos[1] = WINDOW.y + 0.55 * sway;
    pos[2] = WINDOW.z - L.d2 * e - L.page.dist * L.push * settle;
    // Down the corridor before landing, then at the page.
    const straight = 1 - smooth(T.pc, T.pl, s);
    look[0] = lerp(WINDOW.x, pos[0], straight);
    look[1] = lerp(WINDOW.y - L.lift, pos[1], straight);
    look[2] = lerp(WINDOW.z - L.d2 - L.page.dist, pos[2] - 30, straight);
    cam.fov = L.fov + 26 * (1 - smooth(T.pc, T.pc + 0.08, s));
    cam.roll = 0.07 * (1 - smooth(T.pc, T.pc + 0.09, s));
  }

  /* beat 1: night */
  out.idle = 1 - smooth(0, 0.08, u);
  out.name = 1 - smooth(0.06, 0.22, s);
  out.cue = 1 - smooth(0.012, 0.07, s);
  out.sheen = lerp(-0.5, 1.7, smooth(0.25, 0.92, u));
  out.glass = crossed ? 0 : Math.pow(smooth(T.pc - 0.05, T.pc - 0.001, s), 1.8);
  // The halo swells as we approach, then gives way to the glass itself: stacked, they would burn to white.
  out.halo = (0.28 + 0.9 * Math.pow(smooth(T.pc - 0.12, T.pc, s), 2)) * (1 - smooth(T.pc - 0.04, T.pc - 0.008, s));
  out.pull = smooth(0, 0.7, u);

  /* beat 2: through the glass. A short warm flash (≈0.1 vh of scroll), then the rings. */
  out.flash = crossed ? Math.pow(1 - smooth(T.pc, T.pc + 0.014, s), 2) : Math.pow(smooth(T.pc - 0.006, T.pc, s), 2);
  out.ripple = crossed ? clamp01((s - T.pc) / 0.1) : 0;
  out.streak = crossed ? 1 - smooth(T.pc, T.pc + 0.06, s) : smooth(T.pc - 0.06, T.pc, s);
  out.grid = crossed ? 150 * easeOutCubic(clamp01((s - T.pc) / 0.16)) : 0;
  out.dust = crossed ? smooth(T.pc, T.pc + 0.06, s) : 0;

  /* beat 3: the site builds itself */
  out.build = clamp01((s - T.pl) / (BUILT - T.pl));
  const settle = smooth(T.settleA, T.settleB, s);
  out.settle = settle;
  out.depth = lerp(1, 0.04, settle);
  out.pageRot[0] = lerp(-0.08, 0, settle);
  out.pageRot[1] = lerp(L.yaw, 0, easeInOut(settle));
  out.outline = lerp(1, 0.1, settle);

  out.draw[0] = easeInOut(clamp01((s - FRAME_TIMING.draw[0]) / (FRAME_TIMING.draw[1] - FRAME_TIMING.draw[0])));
  out.glow[0] = 0;
  out.scan = easeInOut(clamp01((s - FRAME_TIMING.win[0]) / (FRAME_TIMING.win[1] - FRAME_TIMING.win[0])));
  let kick = 0;
  for (let i = 0; i < PIECE_COUNT; i++) {
    const timing = PIECE_TIMING[i];
    const sa = snapAt(timing);
    const t = clamp01((s - timing.win[0]) / (timing.win[1] - timing.win[0]));
    out.snap[i] = snapEase(t);
    out.appear[i] = smooth(0, 0.18, t);
    out.flood[i] = smooth(sa - 0.004, sa + 0.045, s);
    const click = smooth(sa - 0.004, sa, s) * Math.exp(-Math.max(s - sa, 0) / 0.014);
    out.pieceFlash[i] = click;
    out.draw[i + 1] = easeInOut(clamp01((s - timing.draw[0]) / (timing.draw[1] - timing.draw[0])));
    out.glow[i + 1] = smooth(sa - 0.004, sa, s) * Math.exp(-Math.max(s - sa, 0) / 0.012);
    kick += gauss(s - sa - 0.004, 0.008);
  }
  out.kick = Math.min(kick, 1);

  const hudOn = 1 - smooth(HUD_OUT[0], HUD_OUT[1], s);
  for (let i = 0; i < HUD_COUNT; i++) {
    const [a, b] = HUD_TIMING[i];
    out.hud[i] = smooth(a, a + HUD_IN, s) * hudOn;
    out.decode[i] = clamp01((s - a) / (b - a));
  }

  out.explore = 0;
  out.exploreCase = 0;
  clearLinear(out);
  out.street = out.exitGlass = out.passage = out.passageStreak = 0;
  out.placeholder = 0;
  out.hub = out.pill = 0;
  out.shop = false;
  return out;
}

/**
 * The built site's explorable hold on its own clock t (0..1): the camera
 * where the build settled, the page explorable right as it starts (its
 * glowing outline and label: a tap opens the real site), and no longer near
 * its end. Pure: with `out` it fills that frame in place.
 */
export function aliveFrameAt(t: number, layout: Layout, out: FilmFrame = createFrame()): FilmFrame {
  t = clamp01(t);
  spikeFrameAt(T.end, layout, out);
  out.beat = 'alive';
  out.local = t;
  out.explore = smooth(0, 0.06, t) * (1 - smooth(0.82, 1, t));
  out.exploreCase = 0;
  return out;
}

const lerp3 = (out: Vec3, a: Vec3 | readonly [number, number, number], b: Vec3 | readonly [number, number, number], t: number) => {
  out[0] = lerp(a[0], b[0], t);
  out[1] = lerp(a[1], b[1], t);
  out[2] = lerp(a[2], b[2], t);
  return out;
};
/** A paper flap flopping into place: past it a little, then settled. */
const flop = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : easeOutBack(t, 1.4));
const scratch = { exit: [0, 0, 0] as Vec3, dive: [0, 0, 0] as Vec3, page: [0, 0, 0] as Vec3 };

/** Zeroes the linear beat 5's paper and next-glass fields (the main timeline never shows them). */
function clearLinear(out: FilmFrame): void {
  out.nextGlass = out.nextHalo = 0;
  out.nextSheen = -0.5;
  out.paper = false;
  out.unfold = out.paperIn = out.flaps = out.ink = 0;
  out.folds.fill(0);
  out.pop.fill(0);
}

/**
 * Task 3's linear beat 5 on its own clock u (0..1): out of featured[0]'s
 * window, down a short street, a lighter dive into Task 3's second shop and
 * its site unfolding like paper, ending explorable. Kept, pure, for the shop
 * stories (Task 5); the main timeline no longer plays it.
 */
export function linearNext(u: number, layout: Layout, out: FilmFrame = createFrame()): FilmFrame {
  u = clamp01(u);
  const L = LAYOUTS[layout];
  const S = NEXT_SPECS[layout];
  const inBeat = u < 1;
  const cam = out.camera;
  const pos = cam.position;
  const look = cam.target;
  const xw = NEXT_SHOP_X + WINDOW.x;
  const span = (x: number) => (x * SPAN_VH) / NEXT_VH;

  /* the camera: one continuous move made of overlapping eased terms */
  const e = smooth(0, N.exit, u);
  const g = smooth(N.glide[0], N.glide[1], u);
  const arc = Math.sin(Math.PI * g);
  const v = clamp01((u - N.dive) / (N.cross - N.dive));
  const dive = Math.pow(v, 2.2);
  const w = clamp01((u - N.cross) / (N.land - N.cross));
  const landed = 1 - Math.pow(1 - w, 3);
  const settle = smooth(N.settle[0], N.settle[1], u);
  const sway = Math.sin(Math.PI * smooth(N.land, N.settle[1], u));
  pos[0] = WINDOW.x + NEXT_SHOP_X * g - 0.3 * L.sway * sway;
  pos[1] = lerp(WINDOW.y, EYE, e) + 0.22 * arc + (WINDOW.y - EYE) * smooth(N.dive, N.cross - span(0.02), u) + 0.12 * sway;
  pos[2] = lerp(S.zA, S.zOut, e) + 1.2 * arc + (WINDOW.z - S.zOut) * dive - S.d2 * landed - L.page.dist * L.push * settle;

  const lead = 3 * arc;
  const exitLook = scratch.exit;
  exitLook[0] = lerp(WINDOW.x, NEXT_SHOP_X * g + lead, e);
  exitLook[1] = lerp(WINDOW.y - L.lift, STREET_LOOK.y, e);
  exitLook[2] = lerp(S.pageZ, STREET_LOOK.z, e);
  const page = nextPageCentre(layout, scratch.page);
  page[1] -= L.lift;
  const straight = 1 - smooth(N.cross, N.land, u);
  const diveLook = lerp3(scratch.dive, page, [xw, WINDOW.y, pos[2] - 12], straight);
  lerp3(look, exitLook, diveLook, smooth(N.dive, N.aim, u));

  const c1 = N.exit * S.exitShare;
  const kick1 = smooth(c1 - span(0.05), c1, u) - smooth(c1, c1 + span(0.05), u);
  const kick2 = smooth(N.cross - span(0.08), N.cross, u) - smooth(N.cross, N.cross + span(0.08), u);
  cam.fov = L.fov + 6 * kick1 + 10 * kick2;
  cam.roll = -0.025 * arc + 0.04 * (smooth(N.cross - span(0.05), N.cross, u) - smooth(N.cross, N.cross + span(0.08), u));

  out.crossed = u < c1;
  out.paper = u >= N.cross;
  out.street = !out.crossed && !out.paper ? smooth(c1, c1 + span(0.06), u) : 0;
  out.exitGlass = inBeat && u >= c1 ? Math.pow(1 - smooth(c1, c1 + span(0.05), u), 1.5) : 0;
  out.nextSheen = lerp(-0.5, 1.7, smooth(N.dive, N.cross - span(0.02), u));
  out.nextGlass = u < N.cross ? Math.pow(smooth(N.cross - span(0.05), N.cross - span(0.0005), u), 1.8) : 0;
  out.nextHalo = (0.28 + 0.8 * Math.pow(smooth(N.cross - span(0.1), N.cross, u), 2)) * (1 - smooth(N.cross - span(0.04), N.cross - span(0.008), u));
  const flashOut = u < c1 ? 0.55 * Math.pow(smooth(c1 - span(0.025), c1, u), 2) : 0;
  const flashIn = u >= N.cross ? 0.6 * Math.pow(1 - smooth(N.cross, N.cross + span(0.014), u), 2) : 0;
  out.passage = inBeat ? flashOut + flashIn : 0;
  const streak = (c: number) => smooth(c - span(0.04), c, u) * (1 - smooth(c, c + span(0.04), u));
  out.passageStreak = inBeat ? 0.4 * streak(c1) + 0.5 * streak(N.cross) : 0;

  const t = clamp01((u - N.unfold[0]) / (N.unfold[1] - N.unfold[0]));
  out.unfold = t;
  out.paperIn = smooth(0, 0.12, t);
  out.flaps = smooth(0.08, 0.3, t);
  const folds = PAPER[layout].folds;
  for (let i = 0; i < MAX_FOLDS; i++) {
    const start = 0.3 + i * 0.08;
    out.folds[i] = i < folds ? smooth(start, start + 0.18, t) : 0;
  }
  for (let i = 0; i < PIECE_COUNT; i++) {
    const start = 0.7 + i * 0.05;
    out.pop[i] = flop(clamp01((t - start) / 0.1));
  }
  out.ink = settle;
  out.explore = smooth(N.explore[0], N.explore[1], u) * (1 - smooth(N.out[0], N.out[1], u));
  out.exploreCase = 1;
  return out;
}

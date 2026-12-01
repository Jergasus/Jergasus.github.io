import { SHOT_PIECES } from '@/content/shots/pieces';
import { BEATS, beatAt, type BeatId } from '@/content/story';

/*
 * The film as a pure function of its progress p (spec §6, §8b). Every scene
 * value (camera, glass, flash, ripple, grid, the pieces of the site and their
 * click) comes from `frameAt(p, layout)`, so a jump to any p, a reload or a
 * reverse scroll renders exactly the same state. Only p itself is damped
 * (Film.tsx). Ambient motion that is not story state (the camera's idle
 * breathing, the dust drift, the light that follows the finger) is layered on
 * by the scene, never stored here.
 *
 * Beats 1-3 are the approved spike (branch spike/dive, world.ts), whose own
 * clock `s` ran 0..1 over 5 viewport heights. Each beat maps its local
 * progress onto a stretch of that clock: night holds its first frame
 * (s 0 → 0.025), the dive runs the approach, the crossing and the landing
 * (→ 0.44), and the build draws, flies and snaps the site in, then settles
 * and holds (→ 1.24). Beat 4 holds the camera on the finished site, which
 * becomes explorable (a glowing outline and a label: a click or a tap opens
 * the real site), and beats 5-7 hold it, dimmed, until their own tasks.
 */

export type Vec3 = [number, number, number];
export type Layout = 'mobile' | 'desktop';

export interface CameraPose {
  position: Vec3;
  target: Vec3;
  /** Vertical field of view (deg), authored for the layout's design aspect (see fitFov). */
  fov: number;
  roll: number;
}

export interface FilmFrame {
  p: number;
  beat: BeatId;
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

  /** True once the camera is through the glass (the shop hides, the blueprint shows). */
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
  /** The blueprint grid's reveal radius (world units) and the dust's opacity. */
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
  /** Beat 4: the built page is explorable (its glowing outline, the label, the tap that opens the real site), 0..1. */
  explore: number;
  /** Beats 5-7 are not built yet: the finished site dims while the camera holds. */
  placeholder: number;
  /** The floating WhatsApp pill: hidden through the film, it fades in from the contacto beat on, 0..1. */
  pill: number;
  /** Beat 1's blueprint lens: there through the night, gone as the dive gets underway, 0..1 (scene/Night.ts). */
  lens: number;
  /** Beat 3's blueprint HUD (HUD_LABELS): each label's strength and its decode progress, 0..1 (hud.ts). */
  hud: number[];
  decode: number[];
}

/** Beat 3's HUD labels: three pieces, both buttons as one, and the page's size. */
export const HUD_LABELS = ['header', 'hero', 'text', 'buttons', 'size'] as const;
export type HudLabel = (typeof HUD_LABELS)[number];
export const HUD_COUNT = HUD_LABELS.length;

/* ---------------------------------------------------------------- shop numbers */

/** The window glass (`window_screen`, art/blender/SHOP_CONTRACT.md): centre, front face and size, metres. */
export const WINDOW = { x: -0.65, y: 1.634, z: -1.445, w: 2.02, h: 1.212 } as const;
/** The facade's front face. */
export const FACADE_Z = -1.36;
/** Where the night camera looks (the shop's centre). */
const SHOP_CENTRE: Vec3 = [0, 1.75, -1.6];

/* ---------------------------------------------------------------- the spike's clock */

const T = { p0: 0.025, pc: 0.3, pl: 0.44, settleA: 0.84, settleB: 0.95, end: 1.24 } as const;
/** The site is complete once the last piece is in (its window's end). */
const BUILT = 0.835;
/** Each beat's stretch of the spike clock. */
const CLOCK: Partial<Record<BeatId, [number, number]>> = {
  night: [0, T.p0],
  dive: [T.p0, T.pl],
  build: [T.pl, T.end],
};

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

/** Where the camera lands past the glass (the blueprint's origin). */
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
    beat: 'night',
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
    placeholder: 0,
    pill: 0,
    lens: 1,
    hud: new Array(HUD_COUNT).fill(0),
    decode: new Array(HUD_COUNT).fill(0),
  };
}

/** The spike clock at film progress p. */
function clockAt(p: number): number {
  const beat = beatAt(p);
  const span = CLOCK[beat.id];
  if (!span) return T.end;
  const local = clamp01((p - beat.from) / (beat.to - beat.from));
  return lerp(span[0], span[1], local);
}

const ALIVE = BEATS.find((b) => b.id === 'alive')!;
const ALIVE_LEN = ALIVE.to - ALIVE.from;
const NEXT_FROM = BEATS.find((b) => b.id === 'next')!.from;
const FINALE_FROM = BEATS.find((b) => b.id === 'finale')!.from;

/**
 * The whole film's state at progress p for a layout. Pure: with `out` it
 * fills that frame in place and allocates nothing.
 */
export function frameAt(p: number, layout: Layout, out: FilmFrame = createFrame()): FilmFrame {
  const L = LAYOUTS[layout];
  p = clamp01(p);
  const beat = beatAt(p);
  const s = clockAt(p);
  out.p = p;
  out.beat = beat.id;
  out.local = clamp01((p - beat.from) / (beat.to - beat.from));
  out.subtitle = 0;

  const crossed = s >= T.pc;
  out.crossed = crossed;
  const u = clamp01((s - T.p0) / (T.pc - T.p0));
  const cam = out.camera;
  const pos = cam.position;
  const look = cam.target;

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
  out.lens = 1 - smooth(0, 0.12, u);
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

  /* beat 4: the built site becomes explorable soon after the beat starts, and stops before it ends. */
  out.explore = smooth(ALIVE.from + 0.12 * ALIVE_LEN, ALIVE.from + 0.32 * ALIVE_LEN, p) * (1 - smooth(ALIVE.to - 0.18 * ALIVE_LEN, ALIVE.to, p));

  /* beats 5-7: not built yet */
  out.placeholder = smooth(NEXT_FROM, NEXT_FROM + 0.03, p);
  /* the pill, only once the call to action is near (beat 7) */
  out.pill = smooth(FINALE_FROM, FINALE_FROM + 0.01, p);
  return out;
}

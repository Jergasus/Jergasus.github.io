import { projects, type BuildStyle, type ProjectSlug } from '@/content/projects';
import { BEAT_VH, BEATS } from '@/content/story';
import { HALF_WIDTH, HUB, slotPoint, type HubSlot } from './hub';
import type { StreetVariant } from './street';
import { NEXT_SHOP_X } from './street';
import { LAYOUTS, LINEAR_NEXT, SPIKE_CLOCK as T, WINDOW, clearFrame, createFrame, frameAt, linearNext, type CameraPose, type FilmFrame, type Layout, type Vec3 } from './timeline';

/*
 * A stall's story (spec §8f/§8g): tapped on the plaza, the camera flies to
 * face the stall (an eased move the scene layers on: interaction, not story),
 * and the scroll plays the stall's own story, a pure function of its progress
 * q (0..1), like the film's `frameAt`:
 *
 *   dive   the camera closes on the stall's window and goes through it
 *   build  its site builds itself in its own style, from its data: `fly`
 *          (the pieces fly in over the blueprint: Build.ts, the film's guided
 *          first build) or `paper` (a folded sheet unfolds: Paper.ts)
 *   hold   the built site is explorable (a tap opens the real site)
 *   out    back out through the window, to the pose it started from
 *
 * Scrolling past the end returns to the plaza (shopStore.ts). Outside the
 * window the camera is in the world, in front of the stall (any slot of the
 * plaza, whichever way it faces); past it, it is in the build's own space
 * (where Build.ts and Paper.ts draw it), the jump hidden behind the pane
 * turned to light. Le Tigre's story is the film's own first dive and build:
 * its stall is the lead shop, at the origin, and it faces it from the
 * night's first frame.
 */

/** A stall with a story: its slot on the plaza and how its site builds. */
export interface Story {
  slug: ProjectSlug;
  slot: HubSlot;
  build: BuildStyle;
}

/** The stalls with a story: every client with film media (spec §8c), on its slot. */
export const STORY_STORIES: readonly Story[] = projects.flatMap((p) => {
  const slot = HUB.find((s) => s.slug === p.slug);
  return p.film && slot ? [{ slug: p.slug, slot, build: p.film.build }] : [];
});

/** A slug's story, or null (a product, an unknown slug). */
export function storyOf(slug: string | null | undefined): Story | null {
  return STORY_STORIES.find((s) => s.slug === slug) ?? null;
}

/**
 * Each kit's shop window, the pane you dive through, in its slot's frame
 * (x across the frontage, z out of it; centre, glass front, size, m): the
 * shop kit's `window_screen` and each street variant's largest pane
 * (COLOR_0 slot 5), measured from the GLBs (assets.test.ts).
 */
export const STALL_WINDOW: Record<'lead' | StreetVariant, { x: number; y: number; z: number; w: number; h: number } | null> = {
  lead: { x: WINDOW.x, y: WINDOW.y, z: WINDOW.z, w: WINDOW.w, h: WINDOW.h },
  a: { x: -0.55, y: 1.5, z: -1.49, w: 1.8, h: 1.76 },
  b: null,
  c: { x: 0.675, y: 1.525, z: -1.49, w: 1.25, h: 1.55 },
  d: { x: -0.425, y: 1.45, z: -1.49, w: 1.15, h: 1.7 },
};
/** The window a slot's story dives through (a variant without one, the shuttered `b`, falls back to `a`'s). */
export const windowOf = (slot: HubSlot) => STALL_WINDOW[slot.kind === 'lead' ? 'lead' : slot.variant] ?? STALL_WINDOW.a!;

/* ---------------------------------------------------------------- the clock */

/**
 * Each section's scroll (owner: every section about the same scroll): the
 * dive as the film's, the build the reference section, the hold Le Tigre's,
 * and the way out as long as the hold.
 */
export const STORY_VH = { dive: BEAT_VH.dive, build: BEAT_VH.build, hold: BEAT_VH.alive, out: BEAT_VH.alive } as const;
const RUN_VH = STORY_VH.dive + STORY_VH.build + STORY_VH.hold + STORY_VH.out;
/** The story's scroll wrapper, in viewport heights (the scroll runs over all but the last one). */
export const STORY_HEIGHT_VH = RUN_VH + 1;
const A = STORY_VH.dive / RUN_VH;
const B = A + STORY_VH.build / RUN_VH;
const C = B + STORY_VH.hold / RUN_VH;
/** The sections on the story's clock q. */
export const SHOP_STORY = { dive: [0, A], build: [A, B], hold: [B, C], out: [C, 1] } as const;

const DIVE = BEATS.find((b) => b.id === 'dive')!;
const BUILD = BEATS.find((b) => b.id === 'build')!;
const ALIVE = BEATS.find((b) => b.id === 'alive')!;
/** The film's p for a spike clock s in the dive or the build (the inverse of timeline's clockAt). */
const filmP = (s: number) =>
  s < T.pl ? DIVE.from + ((s - T.p0) / (T.pl - T.p0)) * (DIVE.to - DIVE.from) : BUILD.from + ((Math.min(s, T.end) - T.pl) / (T.end - T.pl)) * (BUILD.to - BUILD.from);

/** Where the way out passes the glass (a share of the out section). */
const OUT_CROSS = 0.45;

/* ---------------------------------------------------------------- easing */

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const section = (q: number, [a, b]: readonly [number, number]) => clamp01((q - a) / (b - a));

/* ---------------------------------------------------------------- the stall */

/** How far out from a wing's kerb the camera may stand: short of the opposite wing (m). */
const WING_REACH = 2 * HALF_WIDTH - 2.4;
/** Where the camera looks on a stall (its own frame): the shop's centre, as the night's first frame. */
const LOOK = { y: 1.75, z: -1.6 } as const;
/** How far out in front of the stall the camera faces it (m, its own frame). */
const faceDistance = (slot: HubSlot, layout: Layout) => (slot.rotY === 0 ? LAYOUTS[layout].startZ : Math.min(LAYOUTS[layout].startZ, WING_REACH));

const local: Vec3 = [0, 0, 0];
const put = (slot: HubSlot, x: number, y: number, z: number, out: Vec3) => {
  slotPoint(slot, x, y, z, local);
  out[0] = local[0];
  out[1] = local[1];
  out[2] = local[2];
};

/**
 * The camera facing a stall: out in front of it at eye height, looking at its
 * shop. For the lead shop (Le Tigre) it is exactly the film's opening frame.
 */
export function facingPose(slot: HubSlot, layout: Layout, out?: CameraPose): CameraPose {
  const L = LAYOUTS[layout];
  const pose = out ?? { position: [0, 0, 0], target: [0, 0, 0], fov: L.fov, roll: 0 };
  put(slot, 0, L.startY, faceDistance(slot, layout), pose.position);
  put(slot, 0, LOOK.y, LOOK.z, pose.target);
  pose.fov = L.fov;
  pose.roll = 0;
  return pose;
}

/* ---------------------------------------------------------------- the story */

/** Where the build's own space has its window (Build.ts at the lead's, Paper.ts at Task 3's second shop's). */
const NATIVE_WINDOW: Record<BuildStyle, Vec3> = { fly: [WINDOW.x, WINDOW.y, WINDOW.z], paper: [NEXT_SHOP_X + WINDOW.x, WINDOW.y, WINDOW.z] };
/** The settled page's camera, as the hold left it (the way out starts there). */
const held = { position: [0, 0, 0] as Vec3, target: [0, 0, 0] as Vec3 };

/** A slug's story at q, or the plaza-less empty frame for a slug without one. Pure: with `out`, in place. */
export function shopFrameAt(slug: string, q: number, layout: Layout, out: FilmFrame = createFrame()): FilmFrame {
  const story = storyOf(slug);
  if (!story) {
    clearFrame(out);
    out.shop = true;
    return out;
  }
  return storyFrameAt(story, q, layout, out);
}

/** A story's frame at q (0..1) for a layout. Pure: with `out` it fills that frame in place. */
export function storyFrameAt(story: Story, q: number, layout: Layout, out: FilmFrame = createFrame()): FilmFrame {
  q = clamp01(q);
  const { slot, build } = story;
  const L = LAYOUTS[layout];
  const W = windowOf(slot);
  const D = faceDistance(slot, layout);

  if (q < SHOP_STORY.build[1]) {
    // The dive and the build share the film's spike clock: the approach, the glass, the landing, the build.
    const s = q < SHOP_STORY.dive[1] ? lerp(T.p0, T.pl, section(q, SHOP_STORY.dive)) : lerp(T.pl, T.end, section(q, SHOP_STORY.build));
    if (s < T.pc || build === 'fly') frameAt(filmP(s), layout, out);
    else {
      // Paper: from the glass to the settled sheet, Task 3's linear beat 5 past its glass.
      const w = (s - T.pc) / (T.end - T.pc);
      clearFrame(out);
      linearNext(lerp(LINEAR_NEXT.cross, LINEAR_NEXT.settled, w), layout, out);
      out.beat = s < T.pl ? 'dive' : 'build';
    }
    if (s < T.pc) {
      // Before the glass: in front of this stall, closing on its window (the film's approach, in its frame).
      const u = clamp01((s - T.p0) / (T.pc - T.p0));
      const e = Math.pow(u, 2.6);
      const k = smooth(0, 0.8, u);
      put(slot, lerp(0, W.x, k), lerp(L.startY, W.y, k), lerp(D, W.z, e), out.camera.position);
      put(slot, lerp(0, W.x, k), lerp(LOOK.y, W.y, k), lerp(LOOK.z, W.z - 30, k), out.camera.target);
      out.street = 1;
      out.paper = false;
    } else out.street = 0;
    out.explore = 0;
  } else if (q < SHOP_STORY.out[0]) {
    // The hold: the built site, explorable.
    const t = section(q, SHOP_STORY.hold);
    if (build === 'fly') frameAt(lerp(ALIVE.from, ALIVE.to, t), layout, out);
    else {
      clearFrame(out);
      linearNext(lerp(LINEAR_NEXT.settled, 1, t), layout, out);
      out.beat = 'alive';
    }
    out.street = 0;
  } else {
    outOf(story, section(q, SHOP_STORY.out), layout, out);
  }

  /* never the night's, never the plaza's */
  out.shop = true;
  out.name = out.cue = out.idle = 0;
  out.hub = out.pill = 0;
  out.exploreCase = build === 'fly' ? 0 : 1;
  if (build === 'fly') out.paper = false;
  else out.crossed = false;
  return out;
}

/** The way out (o, 0..1): back from the built page to the glass, through it, and out to the facing pose. */
function outOf(story: Story, o: number, layout: Layout, out: FilmFrame): void {
  const { slot, build } = story;
  const L = LAYOUTS[layout];
  const W = windowOf(slot);
  const D = faceDistance(slot, layout);
  // The settled page, as the hold left it (its explore already faded out); its camera is where the way out starts.
  if (build === 'fly') frameAt(ALIVE.to - 1e-9, layout, out);
  else {
    clearFrame(out);
    linearNext(1, layout, out);
  }
  for (let i = 0; i < 3; i++) {
    held.position[i] = out.camera.position[i];
    held.target[i] = out.camera.target[i];
  }
  out.beat = 'exit';
  out.local = o;
  out.explore = 0;
  const pos = out.camera.position;
  const look = out.camera.target;
  const X = OUT_CROSS;
  const kick = smooth(X - 0.08, X, o) - smooth(X, X + 0.08, o);
  out.camera.fov = L.fov + 6 * kick;
  out.camera.roll = 0;
  if (o < X) {
    // Backing away from the page toward the glass, still looking at it.
    const t = Math.pow(o / X, 2);
    const g = NATIVE_WINDOW[build];
    for (let i = 0; i < 3; i++) {
      pos[i] = lerp(held.position[i], g[i], t);
      look[i] = held.target[i];
    }
    out.crossed = build === 'fly';
    out.paper = build === 'paper';
    out.street = 0;
    out.exitGlass = 0;
    out.passage = 0.55 * Math.pow(smooth(X - 0.06, X, o), 2);
    out.passageStreak = 0.4 * smooth(X - 0.1, X, o);
  } else {
    // Out through the stall's window (still light behind us) and back to where the story began.
    const v = (o - X) / (1 - X);
    const e = 1 - Math.pow(1 - v, 2.2);
    const k = smooth(0, 1, v);
    put(slot, lerp(W.x, 0, e), lerp(W.y, L.startY, e), lerp(W.z + 0.02, D, e), pos);
    put(slot, lerp(W.x, 0, k), lerp(W.y, LOOK.y, k), lerp(W.z - 8, LOOK.z, k), look);
    out.crossed = false;
    out.paper = false;
    out.street = 1;
    out.exitGlass = Math.pow(1 - smooth(X, X + 0.12, o), 1.5);
    out.passage = 0;
    out.passageStreak = 0.4 * (1 - smooth(X, X + 0.1, o));
    out.flash = out.ripple = out.streak = 0;
  }
  out.glass = 0;
  out.halo = 0.28;
  out.sheen = -0.5;
}

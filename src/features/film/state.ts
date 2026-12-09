import type { Tier } from './tier';
import { HUB, pickable, type ScreenQuad } from './hub';
import { HUD_COUNT, createFrame, frameAt, type FilmFrame, type Layout } from './timeline';

/**
 * Transient values shared between the page (Film.tsx) and the 3D scene. A
 * plain mutable object, read and written every frame: never React state.
 */
export const filmState = {
  /** Picked once on mount (stage/tier.ts); a sustained low frame rate turns `full` into `lite`. */
  tier: 'static' as Tier,
  /** True once the runtime monitor asked for fewer effects (or the tier started as lite). */
  lite: false,
  /** E2E only (`window.__filmHoldTier`): the runtime monitor never drops the tier, so a budget test measures the tier it asked for. */
  holdTier: false,
  /**
   * E2E only (`window.__filmNoRescue`, set for every test by e2e/fixtures.ts): the monitor's last resort (lite
   * still too slow: the calm page) never fires, so a suite under parallel load never loses its film.
   */
  noRescue: false,
  /** The scroll's exact progress, 0..1 (filmProgress). */
  target: 0,
  /** The rendered progress: damped toward `target`, the only damped value of the film. */
  p: 0,
  /** Set by a deep link: the scene jumps to `target` on its next frame instead of damping. */
  snap: true,
  /** Which build the view gets (portrait → the phone layout). */
  layout: 'desktop' as Layout,
  /** The film's frame at `p`, written in place every frame. */
  frame: createFrame() as FilmFrame,
  /** Frames per second over the monitor's window, and the last frame's draw calls. */
  fps: 0,
  drawCalls: 0,
  /** The most draw calls any frame of this visit drew (the < 60 budget). */
  maxDrawCalls: 0,
  /** Frames the scene has drawn (it stops counting while the loop rests). */
  frames: 0,
  /** The scene's clock at its last frame (s): what its time-based moves (a fly) run on. */
  frameTime: 0,
  /** The hidden cut's held veil at the last frame (path.ts cutVeil: eased out after a frame crossed the cut; 0 once
   * it has; the bank's own mist is not in it). */
  cutVeil: 0,
  /** True while the 3D canvas is mounted. */
  canvas: false,
  /** Counts the frame loop's resumes (tab shown, film back in view): the perf monitor warms up again on each. */
  resumes: 0,
  /** True once the scene drew its first frame. */
  ready: false,
  /**
   * The real-time plaza's loads, once in the scene: what the hand-off frame needs (`plaza`), the pan
   * environment (`env`, after the hand-off), the fly build (its shot: after the environment, or as a fly story
   * starts), and which story's shot is printed (its slug).
   */
  loaded: { plaza: false, env: false, build: false, story: null as string | null },
  /** The camera as drawn: its orientation and vertical fov (e2e). */
  view: { quaternion: [0, 0, 0, 1] as [number, number, number, number], fov: 0 },
  /** The 3D canvas is on screen (from its mount: the hanging scroll is its first picture). */
  glShown: false,
  /** When the plaza was first drawn (ms, performance.now; -1 before): nothing beyond what it needs may load before. */
  plazaAt: -1,
  /** The hanging scroll is what is drawn (the opening: loading, or the push into its painting). */
  onScroll: true,
  /**
   * The opening (ink/opening.ts): how far the scroll has unrolled (0..1), the load's share in (0..1), and
   * when the world was in and the scroll got its painting (ms, performance.now; -1 before).
   */
  /** (`way`: how the scroll's painting went, every way tried: Opening.trail, the black painting.) */
  /** (`sway`: the scroll's sway about its nail now, rad: 0 by the time the film is ready.) */
  opening: { open: 0, load: 0, paintedAt: -1, way: '', sway: 0 },
  /**
   * For checks (E2E): what of the ink world is drawn (the climb's clouds, the torii) and a held shader clock
   * (s; -1 runs), so two frames can be compared pixel for pixel.
   */
  inkCheck: { clouds: true, gates: true, time: -1 },
  /**
   * The koi pond dive (Task 5b, spec §8h/§8i): asked open (pond.ts), how far the dive has gone (0 the plaza .. 1
   * under the water, damped by the scene), the pond's outline on screen (x, y pairs; empty off the plaza), and
   * where the koi gather (pond-relative, koi.ts) and how strongly (damped).
   */
  /** (Task 5f: `clock` is the dive's own, s since the water was struck: diveTimeline.ts; `t` is it over the dive's length.) */
  /**
   * (`school`: the koi feeding and their mean place, pond-relative; `bubbles`: the crossing's burst and the rise's drops
   * as drawn, Task 5f.)
   */
  pond: {
    open: false,
    t: 0,
    clock: 0,
    /** The crossing's impact (Impact.ts) on the view: going in head first, or coming up from below. */
    impact: false,
    /** For checks: the underwater amount drawn (0..1) and the impact's own clock (s since the surface broke; -9 when none). */
    under: 0,
    impactT: -9,
    pts: [] as number[],
    school: { feeding: 0, x: 0, z: 0, fish: [] as number[] },
    bubbles: { burst: 0, drops: 0 },
    /** The ring on the water as drawn (0..1 out): the strike's, or the rise's on the way back. */
    ripple: 0,
  },
  /**
   * The hub (spec §8f/§8g): interaction state, never story state. The 2D pan
   * over the plaza (`target` where input asked, `pan` as drawn, damped by the
   * scene), the hovered slot, each slot's front on screen (written by the
   * scene for picking and the overlay), and when the visitor last did anything.
   */
  hub: {
    target: { x: 0, z: 0 },
    pan: { x: 0, z: 0 },
    /**
     * Task 6c (motion audit 3): a finger or mouse dragging the plaza (the drawn pan is the target, 1:1 under it), and
     * the velocity it let go with (m/s, set by Film.tsx on release, taken up by the scene: the plaza glides on from it).
     */
    dragging: false,
    fling: null as { x: number; z: number } | null,
    hover: -1,
    /** The stall the cursor or finger lights (its pickable index, -1 none) and how lit it is (0..1, damped). */
    lit: -1,
    glow: 0,
    /** Task 5e: how much of the woken stall's brush mark is drawn (0..1), and the stall whose key has the keyboard's focus (-1 none). */
    draw: 0,
    focus: -1,
    /** The pointer is over the pond (Task 5e): it ripples and shows its tag. */
    pond: false,
    pondFocus: false,
    quads: pickable(HUB).map((s): ScreenQuad => ({ index: s.index, depth: -1, pts: new Array(8).fill(0) })),
    idleAt: 0,
    /** The visitor has panned (a drag, a wheel): the arrival's pan hint is no longer needed. */
    panned: false,
    /** The arrival's pan hint, once per visit: `playing` while it drifts, `hinted` once it is over (or skipped); `peek` is its drift as drawn (m). */
    playing: false,
    hinted: false,
    peek: 0,
    /** The largest |peek| drawn this visit, recorded by the scene's own frames (a sampler in the page can miss it). */
    peekMax: 0,
  },
  /**
   * A stall's story (shopStore.ts, shopTimeline.ts): the stall whose story the scroll plays (null on
   * the film), its progress (`target` from the scroll, `q` as drawn, damped by the scene; `snap` jumps
   * there), the camera's eased fly to it or back to the plaza (`fly` asked of the scene, which clears it;
   * `flying` while it plays), and a return under way.
   */
  shop: {
    slug: null as string | null,
    target: 0,
    q: 0,
    snap: false,
    fly: null as 'in' | 'out' | null,
    flying: false,
    /** The last fly's length as it played (ms, wall clock; 0 with reduced motion). */
    flyMs: 0,
    returning: false,
    /** A fly story waiting at the end of its dive for its page's shot (FilmScene.tsx). */
    held: false,
  },
  /** Where the camera is as drawn (world, m), written by the scene each frame (e2e: the fly lands in front of the stall). */
  eye: [0, 0, 0] as [number, number, number],
  /** Keyboard focus is in the contact block or the footer (shown when focused): the plaza's chrome steps aside. */
  away: false,
  /** False while the tab is hidden. */
  active: true,
  /** The built page's rectangle on screen (CSS px, from the scene's camera): where the live site opens on a desktop. Width 0 when unknown. */
  pageRect: { x: 0, y: 0, width: 0, height: 0 },
  /** A mouse is over the explorable page (beat 4): its outline brightens. Ambient, not story state. */
  hover: false,
  /** The case whose real site is open over the film (liveStore.ts), or null. */
  live: null as string | null,
  /** The finger or cursor, in NDC (-1..1, y up), once there has been one. */
  pointer: { x: 0, y: 0, active: false },
  /** Beat 4: a finger has rested on the explorable page (explore.ts HOLD_MS). Interaction state. */
  hold: false,
  /** Beat 4's disarm as drawn, 0..1: damped toward disarmTarget by the scene. Interaction state, never story state. */
  disarm: 0,
  /** Beat 3's HUD anchors on screen (CSS px), written by the scene: x, y per label, and the size label's two ends. NaN when off. */
  hudAnchors: new Float32Array(2 * (HUD_COUNT + 1)),
  /** The chrome that follows the frame (chrome.ts): the tiny name, the scroll cue, the WhatsApp pill's dock, the explore cues. */
  chrome: {
    name: null as HTMLElement | null,
    cue: null as HTMLElement | null,
    pill: null as HTMLElement | null,
    /** The explore cues, keyed by their `data-film-explore` value: the film's (`film`, beat 4) and each story's (its slug). */
    explore: new Map<string, HTMLElement>(),
    /** The fly build's HUD (BuildHud.tsx). */
    hud: null as HTMLElement | null,
    /** The hub's overlay (HubOverlay.tsx): the hover outline and name. */
    hub: null as HTMLElement | null,
    /** The plaza's compact footer bar (HubBar.tsx): shown with the hub, like the pill. */
    bar: null as HTMLElement | null,
    /** The real-time canvas's box (`data-shown` once it is over the journey's). */
    canvas: null as HTMLElement | null,
  },
};

export type FilmState = typeof filmState;

/** Back to the state before any film mounted. */
export function resetFilmState(): void {
  filmState.lite = false;
  filmState.target = 0;
  filmState.p = 0;
  filmState.snap = true;
  filmState.fps = 0;
  filmState.drawCalls = 0;
  filmState.maxDrawCalls = 0;
  filmState.frames = 0;
  filmState.cutVeil = 0;
  filmState.canvas = false;
  filmState.ready = false;
  filmState.loaded.plaza = false;
  filmState.loaded.env = false;
  filmState.loaded.build = false;
  filmState.loaded.story = null;
  filmState.glShown = false;
  filmState.plazaAt = -1;
  filmState.onScroll = true;
  Object.assign(filmState.opening, { open: 0, load: 0, paintedAt: -1, way: '', sway: 0 });
  Object.assign(filmState.inkCheck, { clouds: true, gates: true, time: -1 });
  Object.assign(filmState.pond, { open: false, t: 0, clock: 0, impact: false, under: 0, impactT: -9, pts: [], school: { feeding: 0, x: 0, z: 0, fish: [] }, bubbles: { burst: 0, drops: 0 }, ripple: 0 });
  filmState.hub.target.x = filmState.hub.target.z = 0;
  filmState.hub.pan.x = filmState.hub.pan.z = 0;
  filmState.hub.dragging = false;
  filmState.hub.fling = null;
  filmState.hub.hover = -1;
  filmState.hub.lit = -1;
  filmState.hub.glow = 0;
  filmState.hub.draw = 0;
  filmState.hub.focus = -1;
  filmState.hub.pond = false;
  filmState.hub.pondFocus = false;
  for (const q of filmState.hub.quads) q.depth = -1;
  filmState.hub.idleAt = 0;
  filmState.hub.panned = false;
  filmState.hub.playing = false;
  filmState.hub.hinted = false;
  filmState.hub.peek = 0;
  filmState.hub.peekMax = 0;
  Object.assign(filmState.shop, { slug: null, target: 0, q: 0, snap: false, fly: null, flying: false, flyMs: 0, returning: false, held: false });
  filmState.eye[0] = filmState.eye[1] = filmState.eye[2] = 0;
  filmState.away = false;
  filmState.active = true;
  filmState.pointer.active = false;
  filmState.hold = false;
  filmState.disarm = 0;
  filmState.hudAnchors.fill(Number.NaN);
  filmState.chrome.hud = null;
  filmState.chrome.name = null;
  filmState.chrome.cue = null;
  filmState.chrome.pill = null;
  filmState.chrome.explore = new Map();
  filmState.chrome.hub = null;
  filmState.chrome.bar = null;
  filmState.hover = false;
  filmState.pageRect.width = 0;
  filmState.pageRect.height = 0;
  frameAt(0, filmState.layout, filmState.frame);
}

declare global {
  interface Window {
    __film?: FilmState;
    __filmHoldTier?: boolean;
    __filmNoRescue?: boolean;
    /** E2E only: the next frame throws (the scene's failure path). */
    __filmThrow?: boolean;
    /** E2E only: the loader's limit (s) before the calm page, instead of LOADER_MAX_S. */
    __filmLoaderMax?: number;
    /** E2E only: the scene's clock runs in fixed steps of this many seconds a frame (deterministic under load). */
    __filmStep?: number;
    /** E2E only: the ink trail's clock held at this time (s, performance.now's), so its ink stops drying. */
    __inkNow?: number;
    /** E2E only: mounts the film's 3D scene anew (its old one unmounted first). */
    __filmRemount?: () => void;
    /** E2E only: draws issued on a torn-down renderer (FilmScene.tsx). */
    __filmDeadDraws?: number;
  }
}

/**
 * E2E-only: exposes the state as `window.__film`. The deploy build never sets
 * NEXT_PUBLIC_E2E, so Next inlines the condition as false and drops this.
 */
export function exposeFilmDebug(): void {
  if (process.env.NEXT_PUBLIC_E2E !== '1') return;
  window.__film = filmState;
  filmState.holdTier = window.__filmHoldTier === true;
  filmState.noRescue = window.__filmNoRescue === true;
}

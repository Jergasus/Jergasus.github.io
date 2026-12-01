import type { Tier } from '@/features/stage/tier';
import type { PointerKind } from './lens';
import { HUD_COUNT, createFrame, frameAt, type FilmFrame, type Layout } from './timeline';

/** How many recent finger positions the blueprint lens trails (lens.ts). */
export const TRAIL = 4;

/**
 * Transient values shared between the page (Film.tsx) and the 3D scene. A
 * plain mutable object, read and written every frame: never React state.
 */
export const filmState = {
  /** Picked once on mount (stage/tier.ts); a sustained low frame rate turns `full` into `lite`. */
  tier: 'static' as Tier,
  /** True once the runtime monitor asked for fewer effects (or the tier started as lite). */
  lite: false,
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
  /** True while the 3D canvas is mounted. */
  canvas: false,
  /** Counts the frame loop's resumes (tab shown, film back in view): the perf monitor warms up again on each. */
  resumes: 0,
  /** True once the scene drew its first frame. */
  ready: false,
  /** False while the tab is hidden. */
  active: true,
  /** The built page's rectangle on screen (CSS px, from the scene's camera): where the live site opens on a desktop. Width 0 when unknown. */
  pageRect: { x: 0, y: 0, width: 0, height: 0 },
  /** A mouse is over the explorable page (beat 4): its outline brightens. Ambient, not story state. */
  hover: false,
  /** The case whose real site is open over the film (liveStore.ts), or null. */
  live: null as string | null,
  /** The finger or cursor, in NDC (-1..1, y up), once there has been one: its kind, when (performance.now), and a finger's recent trail (ring buffer). */
  pointer: {
    x: 0,
    y: 0,
    active: false,
    kind: 'mouse' as PointerKind,
    at: 0,
    trail: Array.from({ length: TRAIL }, () => ({ x: 0, y: 0, at: -1e9 })),
    trailHead: 0,
  },
  /** Beat 1's blueprint lens as drawn: its focus (NDC), radius (CSS px) and strength. Ambient, written by the scene. */
  lens: { x: 0, y: 0, radius: 0, on: 0 },
  /** Beat 4: a finger has rested on the explorable page (explore.ts HOLD_MS). Interaction state. */
  hold: false,
  /** Beat 4's disarm as drawn, 0..1: damped toward disarmTarget by the scene. Interaction state, never story state. */
  disarm: 0,
  /** Beat 3's HUD anchors on screen (CSS px), written by the scene: x, y per label, and the size label's two ends. NaN when off. */
  hudAnchors: new Float32Array(2 * (HUD_COUNT + 1)),
  /** The chrome that follows the frame (chrome.ts): the tiny name, the scroll cue, the WhatsApp pill's dock, beat 4's explore cue. */
  chrome: {
    name: null as HTMLElement | null,
    cue: null as HTMLElement | null,
    pill: null as HTMLElement | null,
    explore: null as HTMLElement | null,
    /** Beat 3's blueprint HUD (BuildHud.tsx). */
    hud: null as HTMLElement | null,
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
  filmState.canvas = false;
  filmState.ready = false;
  filmState.active = true;
  filmState.pointer.active = false;
  filmState.lens.on = 0;
  filmState.hold = false;
  filmState.disarm = 0;
  filmState.hudAnchors.fill(Number.NaN);
  filmState.chrome.hud = null;
  filmState.chrome.name = null;
  filmState.chrome.cue = null;
  filmState.chrome.pill = null;
  filmState.chrome.explore = null;
  filmState.hover = false;
  filmState.pageRect.width = 0;
  filmState.pageRect.height = 0;
  frameAt(0, filmState.layout, filmState.frame);
}

declare global {
  interface Window {
    __film?: FilmState;
  }
}

/**
 * E2E-only: exposes the state as `window.__film`. The deploy build never sets
 * NEXT_PUBLIC_E2E, so Next inlines the condition as false and drops this.
 */
export function exposeFilmDebug(): void {
  if (process.env.NEXT_PUBLIC_E2E !== '1') return;
  window.__film = filmState;
}

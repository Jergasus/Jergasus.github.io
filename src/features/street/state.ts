import { stalls, type StallId } from '@/content/stalls';
import type { ScreenPoint } from './projection';
import type { Tier } from './tier';

/**
 * Transient values shared between the DOM gate and the 3D street. A plain
 * mutable object, read and written every frame: never React state.
 */
export const streetState = {
  /** Picked once on mount (tier.ts). */
  tier: 'static' as Tier,
  /** True once the street rendered its first frame with the kit loaded. */
  ready: false,
  /** False while the tab is hidden: the canvas stops rendering. */
  active: true,
  /** Rail position over STOP_ORDER (rail.ts), from the scroll. */
  t: 0,
  /** Normalised pointer, -1..1 on both axes (fine pointers only). */
  pointer: { x: 0, y: 0 },
  /** The stall whose stop is nearest, or null at the entrance and the shrine. */
  nearStall: null as StallId | null,
  /**
   * Every stall whose clip was loaded (got a `src`) this session. Kept on purpose
   * after you walk away: a paused clip is cheap and coming back is instant (Task 8).
   */
  screensLoaded: [] as StallId[],
  /** Stalls whose clip cannot play (autoplay refused, unsupported, errored): they show their poster. */
  screensFailed: [] as StallId[],
  /** Seconds the street has been running since ready (paused tabs do not count). */
  time: 0,
  /** Draw calls of the last rendered frame (`gl.info.render.calls`). */
  drawCalls: 0,
  /** Festival-goers on the street (Task 10). */
  crowd: 0,
  /** The life layer's clock (wind, people, stall life): `time`, or `still` when set. */
  lifeTime: 0,
  /** E2E only: `?still=<seconds>` freezes the life clock there, for deterministic captures. */
  still: null as number | null,
  /**
   * The sight line kept clear of people (scene/life/sightline.ts): the stall
   * whose screen it ends at (null: off), how many walkers stand in it, and how
   * many of those are not fully dissolved (always 0 when it works).
   */
  sight: { stall: null as StallId | null, inCorridor: 0, opaque: 0 },
  /** 0..1: how much of the kit is in (written by loadKit). The lantern loader draws itself with it. */
  loadProgress: 0,
  /** Each stall's label anchor on screen, projected every frame by the scene (LabelAnchors). */
  labels: Object.fromEntries(stalls.map((s) => [s.id, { x: 0, y: 0, visible: false }])) as Record<StallId, ScreenPoint>,
  /** The look-around the camera applies to its target, radians (0 when the pointer is centred or absent). */
  look: { yaw: 0, pitch: 0 },
  /** Where the camera is, written in place every frame (the e2e tests check the rig with it). */
  camera: { x: 0, y: 0, z: 0 },
  /** The stall under a fine pointer (spec §8.3b), or null. Only set over page background. */
  hovered: null as StallId | null,
  /** The stall being inspected (its dialog is open or the camera is flying to it), or null. */
  inspect: null as StallId | null,
  /** Each stall's screen centre on screen, projected every frame by the scene (scene/StallHits.tsx), E2E build only. */
  screenSpots: Object.fromEntries(stalls.map((s) => [s.id, { x: 0, y: 0, visible: false }])) as Record<StallId, ScreenPoint>,
};

/** Back to the state before any street mounted, so a remount snaps again (Review Focus 1). */
export function resetStreetState(): void {
  streetState.ready = false;
  streetState.t = 0;
  streetState.nearStall = null;
  streetState.screensLoaded.length = 0;
  streetState.screensFailed.length = 0;
  streetState.time = 0;
  streetState.drawCalls = 0;
  streetState.crowd = 0;
  streetState.lifeTime = 0;
  streetState.still = null;
  streetState.sight.stall = null;
  streetState.sight.inCorridor = 0;
  streetState.sight.opaque = 0;
  streetState.loadProgress = 0;
  streetState.pointer.x = 0;
  streetState.pointer.y = 0;
  streetState.look.yaw = 0;
  streetState.look.pitch = 0;
  for (const id in streetState.labels) streetState.labels[id as StallId].visible = false;
  for (const id in streetState.screenSpots) streetState.screenSpots[id as StallId].visible = false;
  streetState.hovered = null;
  streetState.inspect = null;
}

export type StreetState = typeof streetState;

declare global {
  interface Window {
    __street?: StreetState;
  }
}

/**
 * E2E-only: exposes the state as `window.__street`, and reads `?still=` (the
 * frozen life clock for captures). The deploy build never sets
 * NEXT_PUBLIC_E2E, so Next inlines the condition as false and drops this.
 */
export function exposeDebug(): void {
  if (process.env.NEXT_PUBLIC_E2E !== '1') return;
  window.__street = streetState;
  const still = new URLSearchParams(window.location.search).get('still');
  streetState.still = still !== null && still.trim() !== '' && Number.isFinite(Number(still)) ? Number(still) : null;
}

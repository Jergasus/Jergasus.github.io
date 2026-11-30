import type { StallId } from '@/content/stalls';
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
  /** Where the camera is, written in place every frame (the e2e tests check the rig with it). */
  camera: { x: 0, y: 0, z: 0 },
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
}

export type StreetState = typeof streetState;

declare global {
  interface Window {
    __street?: StreetState;
  }
}

/**
 * E2E-only: exposes the state as `window.__street`. The deploy build never
 * sets NEXT_PUBLIC_E2E, so Next inlines the condition as false and drops this.
 */
export function exposeDebug(): void {
  if (process.env.NEXT_PUBLIC_E2E === '1') window.__street = streetState;
}

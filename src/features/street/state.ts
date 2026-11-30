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
  /** Stalls whose screen video has a `src` (Task 8). */
  screensLoaded: [] as StallId[],
  /** Seconds the street has been running since ready (paused tabs do not count). */
  time: 0,
  /** Draw calls of the last rendered frame (`gl.info.render.calls`). */
  drawCalls: 0,
  /** Festival-goers on the street (Task 10). */
  crowd: 0,
};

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

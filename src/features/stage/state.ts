import type { CaseSlug } from '@/content/showcase';
import type { ProjectSlug } from '@/content/projects';
import { frameAt, type StageFrame } from './director';
import type { Tier } from './tier';

/**
 * Transient values shared between the DOM gate and the 3D stage. A plain
 * mutable object, read and written every frame: never React state.
 */
export const stageState = {
  /** Picked once on mount (tier.ts). */
  tier: 'static' as Tier,
  /** True once the stage rendered its first frame with the shop loaded. */
  ready: false,
  /** False while the tab is hidden: the canvas stops rendering. */
  active: true,
  /** Damped rail position over SECTION_ORDER (section index + progress), from the scroll. */
  t: 0,
  /** The shop's pose and state on screen (the director's frame at `t`), written in place every frame. */
  frame: frameAt(0, 0, 'desktop') as StageFrame,
  /**
   * Normalised pointer, -1..1 on both axes, fed on fine pointers only. `active`
   * is true while that pointer is over the page; otherwise the cursor light drifts.
   */
  pointer: { x: 0, y: 0, active: false },
  /**
   * Every screen whose clip was loaded (got a `src`) this session. Kept on purpose
   * after you scroll away: a paused clip is cheap and coming back is instant.
   */
  screensLoaded: [] as ProjectSlug[],
  /** Screens whose clip cannot play (autoplay refused, unsupported, errored): they show their poster. */
  screensFailed: [] as ProjectSlug[],
  /** Seconds the stage has been running since ready (paused tabs do not count). */
  time: 0,
  /** Draw calls of the last rendered frame (`gl.info.render.calls`). */
  drawCalls: 0,
  /** 0..1: how much of the shop is in (written by the loader). The sign loader draws itself with it. */
  loadProgress: 0,
  /** Where the camera is, written in place every frame (the e2e tests check the rig with it). */
  camera: { x: 0, y: 0, z: 0 },
  /** The case being inspected (its dialog is open or the camera is flying to it), or null. */
  inspect: null as CaseSlug | null,
  /** The case whose window is under a fine pointer (the cursor turns into a pointer), or null. */
  hovered: null as CaseSlug | null,
  /** E2E build only: where the window's centre is on screen, in CSS px, projected every frame. */
  windowSpot: { x: 0, y: 0, visible: false },
};

/** Back to the state before any stage mounted, so a remount snaps again. */
export function resetStageState(): void {
  stageState.ready = false;
  stageState.active = true;
  stageState.t = 0;
  stageState.screensLoaded.length = 0;
  stageState.screensFailed.length = 0;
  stageState.time = 0;
  stageState.drawCalls = 0;
  stageState.loadProgress = 0;
  stageState.pointer.x = 0;
  stageState.pointer.y = 0;
  stageState.pointer.active = false;
  frameAt(0, 0, 'desktop', stageState.frame);
  stageState.inspect = null;
  stageState.hovered = null;
  stageState.windowSpot.visible = false;
}

export type StageState = typeof stageState;

declare global {
  interface Window {
    __stage?: StageState;
  }
}

/**
 * E2E-only: exposes the state as `window.__stage`. The deploy build never
 * sets NEXT_PUBLIC_E2E, so Next inlines the condition as false and drops this.
 */
export function exposeDebug(): void {
  if (process.env.NEXT_PUBLIC_E2E !== '1') return;
  window.__stage = stageState;
}

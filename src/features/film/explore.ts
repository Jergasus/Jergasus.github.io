import type { Box } from './livePlacement';

/*
 * Beat 4's explorable page (owner, 2026-12-01): once the site is built, a
 * click or a tap on the page itself opens the real site (LiveSite). The
 * scroll must stay continuous, so a press only counts as a tap when it was
 * short, barely moved and scrolled nothing; and it must land on the page as
 * drawn, while the page is explorable.
 */

/** A press shorter than `ms` that moved less than `distance` CSS px. */
export const EXPLORE_TAP = { distance: 10, ms: 500 } as const;

/**
 * A short press that barely moved and scrolled nothing. A press that was held
 * long enough to disarm the page (`held`) is never a tap: lifting it re-arms
 * the page and opens nothing.
 */
export function isExploreTap({ dx, dy, ms, scrolled, held = false }: { dx: number; dy: number; ms: number; scrolled: number; held?: boolean }): boolean {
  return !held && Math.hypot(dx, dy) < EXPLORE_TAP.distance && ms < EXPLORE_TAP.ms && Math.abs(scrolled) < 1;
}

/** The page is explorable from half its fade-in on. */
const ON = 0.5;

/** True when a point (CSS px) is on the drawn page while it is explorable. */
export function exploreHit(point: { x: number; y: number }, page: Box, explore: number): boolean {
  if (explore < ON || !(page.width > 0 && page.height > 0)) return false;
  return point.x >= page.x && point.x <= page.x + page.width && point.y >= page.y && point.y <= page.y + page.height;
}

/** Page UI a press over it is meant for, never the page drawn behind it. */
const UI = 'a,button,input,label,select,textarea,form,dialog,nav,header,footer,[role=dialog],[data-dock],[data-ui]';

/** True when a pointer event on `el` may go to the drawn page (it is page background, not UI). */
export function isPageTarget(el: Element | null): boolean {
  if (!el || typeof el.closest !== 'function') return false;
  return el.closest(UI) === null;
}

/*
 * The disarm (spec §8e, item 4): while the page is explorable, a mouse over it
 * (or a finger pressed and held on it, HOLD_MS) separates it into its layers:
 * the wireframe frame, the pieces at slightly different depths, a faint HUD.
 * It re-arms on leave or release. Interaction state, never story state: the
 * scene damps it toward its target with its own clock.
 */

/** How long a finger must rest on the page (ms) to disarm it. */
export const HOLD_MS = 250;
export const DISARM = { rate: 7 } as const;

/**
 * Whether a press was a hold: the hold timer may not have fired yet when the
 * finger lifts (a busy main thread), so the press's own length decides too.
 * A mouse never holds (it disarms by hovering).
 */
export function wasHeld({ holding, pointerType, ms }: { holding: boolean; pointerType: string; ms: number }): boolean {
  return holding || (pointerType !== 'mouse' && ms >= HOLD_MS);
}

export function disarmTarget({ hover, held, explore }: { hover: boolean; held: boolean; explore: number }): number {
  return explore >= ON && (hover || held) ? 1 : 0;
}

/**
 * How much of the disarm shows at an explore level (Task 6c, motion audit 9): none below 0.3, all from 0.6, eased in
 * between. Scrolling back into the build the parted layers and the lean ease back as the page stops being
 * explorable, instead of snapping together in one frame at 0.5; stored values reset only below 0.3, unseen.
 */
export const DISARM_GATE = [0.3, 0.6] as const;
export function disarmShown(explore: number): number {
  const t = Math.min(1, Math.max(0, (explore - DISARM_GATE[0]) / (DISARM_GATE[1] - DISARM_GATE[0])));
  return t * t * (3 - 2 * t);
}

/** One frame-rate independent step toward the target; it lands exactly on it. */
export function dampDisarm(value: number, target: number, dt: number): number {
  const next = value + (target - value) * (1 - Math.exp(-DISARM.rate * Math.max(dt, 0)));
  return Math.abs(next - target) < 1e-4 ? target : next;
}

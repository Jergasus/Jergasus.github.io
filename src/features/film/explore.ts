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

export function isExploreTap({ dx, dy, ms, scrolled }: { dx: number; dy: number; ms: number; scrolled: number }): boolean {
  return Math.hypot(dx, dy) < EXPLORE_TAP.distance && ms < EXPLORE_TAP.ms && Math.abs(scrolled) < 1;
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

/*
 * Where the real site opens (spec §8d, "Entrar y probarla"). On a phone it
 * takes the whole screen. On a wider view it sits exactly on the built page's
 * rectangle on screen, the site laid out at its own captured size (1440 x 900,
 * or 390 x 844 for a phone-shaped page) and scaled to fit, so the clip turns
 * into the live site without moving. With no page on screen (the static tier,
 * or the page is off the view) it is a fitted frame in the middle.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type LiveMode = 'full' | 'aligned' | 'centred';

export interface Placement extends Box {
  mode: LiveMode;
  /** The site's own size (CSS px) times this is its size on screen. */
  scale: number;
}

/** Narrower than this (CSS px) is a phone: the site opens full screen. */
export const PHONE_MAX_WIDTH = 768;
/** Room kept for the bar (Volver, the name) in the centred frame. */
const BAR = 56;

/** True when at least half the page is on the view. */
function onView(view: { width: number; height: number }, page: Box): boolean {
  if (!(page.width > 0 && page.height > 0)) return false;
  const w = Math.min(page.x + page.width, view.width) - Math.max(page.x, 0);
  const h = Math.min(page.y + page.height, view.height) - Math.max(page.y, 0);
  return w > 0 && h > 0 && w * h >= 0.5 * page.width * page.height;
}

export function livePlacement(
  view: { width: number; height: number },
  page: Box | null,
  native: { width: number; height: number },
): Placement {
  if (view.width < PHONE_MAX_WIDTH) return { mode: 'full', x: 0, y: 0, width: view.width, height: view.height, scale: 1 };
  if (page && onView(view, page)) return { mode: 'aligned', ...page, scale: page.width / native.width };
  const scale = Math.min((0.9 * view.width) / native.width, (0.9 * view.height - BAR) / native.height);
  const width = native.width * scale;
  const height = native.height * scale;
  return { mode: 'centred', x: (view.width - width) / 2, y: (view.height - height + BAR) / 2, width, height, scale };
}

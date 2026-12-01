/*
 * Where the real site opens (spec §8d, "Entrar y probarla"). On a phone it
 * takes the whole screen. On a wider view it sits exactly on the built page's
 * rectangle on screen, the site laid out at its own captured size (1440 x 900,
 * or 390 x 844 for a phone-shaped page) and scaled to fit, so the clip turns
 * into the live site without moving (a page too close to the top for Volver
 * above it opens full screen). With no page on screen (the static tier,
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
  /** The size (CSS px) the site lays out at: its captured width, and the height that fills the box. */
  layout: { width: number; height: number };
  /** `layout` times this is the box on screen. */
  scale: number;
  /** The bar's span, relative to the box: kept on the view (BAR_MARGIN from its edges). */
  bar: { x: number; width: number };
}

/** The close bar never comes closer than this to the view's sides (CSS px). */
export const BAR_MARGIN = 8;

/** The bar over a box: its full width, clamped to the view. */
function barFor(view: { width: number }, box: Box): { x: number; width: number } {
  const left = Math.max(box.x, BAR_MARGIN);
  const right = Math.min(box.x + box.width, view.width - BAR_MARGIN);
  if (box.x >= 0 && box.x + box.width <= view.width) return { x: 0, width: box.width };
  return { x: left - box.x, width: Math.max(right - left, 0) };
}

/** Narrower than this (CSS px) is a phone: the site opens full screen. */
export const PHONE_MAX_WIDTH = 768;
/** Room kept for the bar (Volver, the name) in the centred frame. */
const BAR = 56;
/** Volver sits just above an aligned page: a page whose top is higher than this opens full screen instead. */
export const VOLVER_ROOM = 60;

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
  const full: Placement = { mode: 'full', x: 0, y: 0, width: view.width, height: view.height, layout: { ...view }, scale: 1, bar: { x: 0, width: view.width } };
  if (view.width < PHONE_MAX_WIDTH) return full;
  if (page && onView(view, page)) {
    if (page.y < VOLVER_ROOM) return full;
    // Laid out at its captured width, scaled to the page's width; its height is whatever covers the page as drawn.
    const scale = page.width / native.width;
    return { mode: 'aligned', ...page, layout: { width: native.width, height: page.height / scale }, scale, bar: barFor(view, page) };
  }
  const scale = Math.min((0.9 * view.width) / native.width, (0.9 * view.height - BAR) / native.height);
  const width = native.width * scale;
  const height = native.height * scale;
  const x = (view.width - width) / 2;
  const y = (view.height - height + BAR) / 2;
  return { mode: 'centred', x, y, width, height, layout: { ...native }, scale, bar: { x: 0, width } };
}

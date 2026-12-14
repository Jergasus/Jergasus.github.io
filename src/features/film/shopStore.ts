import { applyChrome } from './chrome';
import { applyHubOverlay } from './hubOverlay';
import { scrollForProgress } from './progress';
import { shopFrameAt, storyOf } from './shopTimeline';
import { filmState } from './state';
import { frameAt } from './timeline';
import { viewH } from './viewH';

/*
 * Shop mode (spec §8f/§8g): a tap on a lit stall (or the plaza's keyboard
 * list) steps into its story. No three.js: it lives in the initial bundle.
 *
 * Enter: the plaza's place is kept (the film's progress, the scroll, the
 * pan), a history entry `?tienda=<slug>` is pushed (Back returns, a link opens
 * the story), the scene is asked to fly the camera to face the stall, and the
 * scroll swaps: the film's wrapper steps out and the story's takes the
 * document (`html[data-shop]`), so the page now scrolls the stall's story
 * (shopTimeline.ts `shopFrameAt`).
 *
 * Return: scrolling past the story's end (the scene asks), "← plaza", Esc or
 * the phone's Back. The way back is ONE traversal to the plaza's own entry
 * (`navigation.traverseTo(plazaKey)`, as liveStore.ts does: a real site opened
 * inside the story may have added entries, and WebKit's `history.state` can be
 * stale), its popstate finishing the return; without the Navigation API, one
 * Back. Whether an entry is ours is read from the URL (`?tienda=`), never from
 * `history.state`. The film comes back at the same place, the camera flies back
 * over the plaza, and the pan is where it was.
 */

/** How long the traversal back may take before the return finishes without its popstate. */
const TRAVERSE_TIMEOUT = 2000;
/** Long enough for the browser's deferred scroll restore of the Back traversal to have passed. */
const RESTORATION_HOLD = 1000;
export const SHOP_PARAM = 'tienda';

interface Saved {
  p: number;
  y: number;
  /** The view and the film's wrapper as they were: unchanged, the plaza comes back on the very pixel it left. */
  view: { w: number; h: number; film: number };
  pan: { x: number; z: number };
}

let saved: Saved = { p: 1, y: 0, view: { w: 0, h: 0, film: 0 }, pan: { x: 0, z: 0 } };
/** The Navigation API key of the plaza's entry, just under ours (null without the API). */
let plazaKey: string | null = null;
let opener: HTMLElement | null = null;
let backTimer = 0;
let restoration: ScrollRestoration | null = null;
let restorationTimer = 0;

interface NavigationLike {
  currentEntry: { key: string; index: number } | null;
  entries?(): { key: string; url: string | null; index: number }[];
  traverseTo(key: string): { committed: Promise<unknown>; finished: Promise<unknown> };
}
const navigationApi = (): NavigationLike | null => (window as unknown as { navigation?: NavigationLike }).navigation ?? null;

const paramOf = (href = window.location.href) => new URL(href).searchParams.get(SHOP_PARAM);
/** The current entry is our story's: read from the URL (WebKit's `history.state` can be stale). */
const ours = (slug: string | null) => slug !== null && paramOf() === slug;

/** The URL without `?tienda=` (path, the rest of the query, the hash). */
function urlWithout(): string {
  const url = new URL(window.location.href);
  url.searchParams.delete(SHOP_PARAM);
  return url.pathname + url.search + url.hash;
}

function stateWithout(): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...(window.history.state as Record<string, unknown> | null) };
  delete rest[SHOP_PARAM];
  return rest;
}

const storyWrapper = () => document.querySelector<HTMLElement>('[data-shop-story]');
const filmWrapper = () => document.querySelector<HTMLElement>('[data-film]');

/** Shows one story's section (or none), and the wrapper with it. */
function showStory(slug: string | null): void {
  const wrapper = storyWrapper();
  if (wrapper) wrapper.hidden = slug === null;
  for (const el of document.querySelectorAll<HTMLElement>('[data-story]')) el.hidden = el.dataset.story !== slug;
  if (slug) document.documentElement.dataset.shop = slug;
  else delete document.documentElement.dataset.shop;
}

/** The chrome follows the mode at once (the hub's overlay and bar step aside; the pill hides). */
function refreshChrome(): void {
  applyChrome(filmState.frame);
  applyHubOverlay(filmState.frame.hub);
}

function holdRestoration(): void {
  window.clearTimeout(restorationTimer);
  restoration ??= window.history.scrollRestoration;
  window.history.scrollRestoration = 'manual';
}

function releaseRestoration(force = false): void {
  window.clearTimeout(restorationTimer);
  if (restoration && (force || !filmState.shop.slug)) {
    window.history.scrollRestoration = restoration;
    restoration = null;
  }
}

/** Pushes our story's entry over the current one (the plaza's: its key kept), keeping the path, the other params and the hash. */
function pushStory(slug: string): void {
  plazaKey = navigationApi()?.currentEntry?.key ?? null;
  const url = new URL(window.location.href);
  url.searchParams.set(SHOP_PARAM, slug);
  window.history.pushState({ ...(window.history.state as Record<string, unknown> | null), [SHOP_PARAM]: slug }, '', url.pathname + url.search + url.hash);
}

/**
 * Steps into a stall's story. `from` gets the focus back on return (the
 * keyboard's list); `deep` opens it straight (a link to `?tienda=`: no fly,
 * its history entry already in place). False when there is no such story.
 */
export function enterShop(slug: string, { from = null, deep = false }: { from?: HTMLElement | null; deep?: boolean } = {}): boolean {
  const shop = filmState.shop;
  if (!storyOf(slug) || shop.slug || filmState.live) return false;
  const hub = filmState.hub;
  saved = {
    p: filmState.target,
    y: window.scrollY,
    view: { w: window.innerWidth, h: window.innerHeight, film: filmWrapper()?.getBoundingClientRect().height ?? 0 },
    pan: { x: hub.target.x, z: hub.target.z },
  };
  opener = from;
  holdRestoration();
  if (!deep) pushStory(slug);
  shop.slug = slug;
  shop.target = shop.q = 0;
  shop.snap = true;
  shop.returning = false;
  // The scene flies the camera from the plaza to the stall (only once it draws: before, there is nothing to fly from).
  shop.fly = deep || !filmState.ready ? null : 'in';
  hub.hover = -1;
  delete document.documentElement.dataset.hubHover;
  showStory(slug);
  const wrapper = storyWrapper();
  const top = wrapper ? wrapper.getBoundingClientRect().top + window.scrollY : 0;
  window.scrollTo({ top, behavior: 'instant' });
  shopFrameAt(slug, 0, filmState.layout, filmState.frame);
  refreshChrome();
  // Screen readers hear where they are; the keyboard's next Tab starts in the story.
  document.querySelector<HTMLElement>(`[data-story="${slug}"] h2`)?.focus({ preventScroll: true });
  return true;
}

/** Leaves the story from the UI (← plaza, Esc, the end of its scroll): back to the plaza's own entry. Idempotent. */
export function requestReturn(): void {
  const shop = filmState.shop;
  if (!shop.slug || shop.returning || filmState.live) return;
  shop.returning = true;
  if (!ours(shop.slug)) {
    finishReturn();
    return;
  }
  backTimer = window.setTimeout(finishReturn, TRAVERSE_TIMEOUT);
  const navigation = navigationApi();
  if (navigation && plazaKey) {
    try {
      const { committed, finished } = navigation.traverseTo(plazaKey);
      // A traversal that cannot happen (the entry is gone) returns without it.
      committed.catch(() => finishReturn());
      finished.catch(() => undefined);
    } catch {
      finishReturn();
    }
    return;
  }
  window.history.back();
}

/** Back on the plaza: the film where it was, the camera flying back over it, the pan as it was left. */
export function finishReturn(): void {
  window.clearTimeout(backTimer);
  const shop = filmState.shop;
  plazaKey = null;
  if (!shop.slug) return;
  if (paramOf() !== null) window.history.replaceState(stateWithout(), '', urlWithout());
  shop.slug = null;
  shop.returning = false;
  shop.fly = filmState.ready ? 'out' : null;
  showStory(null);
  const film = filmWrapper();
  // The view may have changed size meanwhile (a rotated phone): the same progress, not the same pixel. Unchanged,
  // the very pixel it left (WebKit truncates a fractional scroll offset, so a recomputed one could land 1 px off).
  let y = saved.y;
  if (film) {
    const rect = film.getBoundingClientRect();
    const v = saved.view;
    // (a phone's URL bar is not a resize: the width and the film's own height, Task 6d fix round 1, I1)
    if (v.w !== window.innerWidth || v.film !== rect.height) y = scrollForProgress(saved.p, rect.top + window.scrollY, rect.height, viewH());
  }
  window.scrollTo({ top: y, behavior: 'instant' });
  filmState.target = filmState.p = saved.p;
  filmState.snap = true;
  const hub = filmState.hub;
  hub.target.x = hub.pan.x = saved.pan.x;
  hub.target.z = hub.pan.z = saved.pan.z;
  // The arrival's peek is for the first arrival only.
  hub.hinted = true;
  hub.idleAt = performance.now();
  frameAt(saved.p, filmState.layout, filmState.frame);
  refreshChrome();
  restorationTimer = window.setTimeout(releaseRestoration, RESTORATION_HOLD);
  const el = opener;
  opener = null;
  const active = document.activeElement;
  if (el?.isConnected) window.setTimeout(() => el.focus({ preventScroll: true }), 0);
  else if (active instanceof HTMLElement && active.closest('[data-shop-story]')) active.blur();
}

/**
 * The story a link asks for (`?tienda=<slug>`): its slug when it has one,
 * null when the parameter names none (a product, an unknown slug), undefined
 * without the parameter.
 */
export function linkedShop(): string | null | undefined {
  const slug = paramOf();
  if (slug === null) return undefined;
  return storyOf(slug) ? slug : null;
}

/**
 * A link straight to a story: the entry under it becomes the plaza (so Back
 * returns there and never leaves the site), the story's entry is pushed over
 * it, and the story opens with no fly. Call once the film has landed on the
 * plaza (its saved place).
 */
export function openLinkedShop(slug: string): void {
  // The entry just under this one is already the plaza's clean page (a reload on a story, a link from the
  // plaza): it is the way back, as it is. No new entries, so Back never meets the plaza twice.
  const navigation = navigationApi();
  const index = navigation?.currentEntry?.index ?? -1;
  const below = index > 0 ? navigation?.entries?.()[index - 1] : undefined;
  if (below?.url && below.url === new URL(urlWithout(), window.location.href).href) plazaKey = below.key;
  else {
    window.history.replaceState(stateWithout(), '', urlWithout());
    pushStory(slug);
  }
  enterShop(slug, { deep: true });
}

/** Drops `?tienda=` from the current entry (an unknown slug, the calm page). */
export function cleanShopUrl(): void {
  if (paramOf() !== null) window.history.replaceState(stateWithout(), '', urlWithout());
}

function onPopState(): void {
  const slug = filmState.shop.slug;
  if (slug) {
    // Off our entry (Back, or our own traversal): the plaza. Still on it (a real site's entry undone): nothing.
    if (!ours(slug)) finishReturn();
    return;
  }
  // Forward onto an old story entry: nothing opens, the parameter goes.
  if (paramOf() !== null) cleanShopUrl();
}

function onKey(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !filmState.shop.slug || filmState.live || event.defaultPrevented) return;
  requestReturn();
}

function onClick(event: MouseEvent): void {
  if (!(event.target instanceof Element) || !event.target.closest('[data-shop-back]')) return;
  event.preventDefault();
  requestReturn();
}

/** Where the plaza was left, for a Back that reloads the page (no back/forward cache): kept for the tab. */
const PLACE_KEY = 'film:plaza';

/**
 * Leaving the page from the plaza or a story (a case page, "Leer el caso"): the plaza's place is kept for
 * the tab, so a Back that loads the page again lands there (takePlazaPlace), never mid-film; from a story,
 * the entry left behind is the plaza's, clean.
 */
function onPageHide(): void {
  const shop = filmState.shop;
  const onPlaza = shop.slug !== null || filmState.frame.hub >= 0.5;
  try {
    if (onPlaza) window.sessionStorage.setItem(PLACE_KEY, JSON.stringify({ path: window.location.pathname, pan: shop.slug ? saved.pan : { ...filmState.hub.target } }));
    else window.sessionStorage.removeItem(PLACE_KEY);
  } catch {
    // Storage blocked (a private window): the browser's own restoration stands.
  }
  if (!shop.slug) return;
  cleanShopUrl();
  // Kept manual for this entry: the story's scroll must not be restored onto the film when it loads again.
}

/** Back from the back/forward cache: the page is as it was left, the kept place is stale. */
function onPageShow(event: PageTransitionEvent): void {
  if (!event.persisted) return;
  try {
    window.sessionStorage.removeItem(PLACE_KEY);
  } catch {
    // Nothing kept.
  }
}

/**
 * The plaza's place kept when this page was left, once (it is dropped as it is read): only on a Back or a
 * Forward that loads the page again, and only for this page's path.
 */
export function takePlazaPlace(): { pan: { x: number; z: number } } | null {
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(PLACE_KEY);
    window.sessionStorage.removeItem(PLACE_KEY);
  } catch {
    return null;
  }
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (!raw || nav?.type !== 'back_forward') return null;
  try {
    const place = JSON.parse(raw) as { path?: unknown; pan?: { x?: unknown; z?: unknown } };
    const { x, z } = place.pan ?? {};
    if (place.path !== window.location.pathname || typeof x !== 'number' || typeof z !== 'number') return null;
    return { pan: { x, z } };
  } catch {
    return null;
  }
}

/** Whether a plaza place is waiting to be taken (Back onto the page from a case page): the scene is needed at once. */
export function hasPlazaPlace(): boolean {
  try {
    const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
    return nav?.type === 'back_forward' && window.sessionStorage.getItem(PLACE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Mounted with the film (not on the calm page): history, Esc, "← plaza". */
export function connectShop(): () => void {
  window.addEventListener('popstate', onPopState);
  window.addEventListener('keydown', onKey);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  document.addEventListener('click', onClick);
  return () => {
    window.removeEventListener('popstate', onPopState);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
    document.removeEventListener('click', onClick);
    window.clearTimeout(backTimer);
    if (filmState.shop.slug) {
      showStory(null);
      filmState.shop.slug = null;
    }
    plazaKey = null;
    opener = null;
    releaseRestoration(true);
  };
}

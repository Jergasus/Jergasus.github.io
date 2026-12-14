import type { ProjectSlug } from '@/content/projects';
import { scrollForProgress } from './progress';
import { filmState } from './state';
import { viewH } from './viewH';

/*
 * The live site (spec §8d, "Entrar y probarla"): the REAL client site in an
 * iframe over the film. Ported from the escaparate's inspect store
 * (git show 25c3fbb:src/features/stage/inspectStore.ts), keeping its fixes.
 * No three.js: it lives in the initial bundle.
 *
 * Open: `filmState.live = slug`, a history entry (`?live=<slug>`), the scroll
 * locked (the film cannot fight the iframe; its position is kept exactly).
 * Close (Volver, Esc): ONE traversal straight back to the home's own entry,
 * `navigation.traverseTo(homeKey)` (the key read just before our entry was
 * pushed), and `popstate` finishes the close. The phone's Back closes the
 * same way once it pops our entry.
 *
 * Why one traversal: the client sites are Next.js apps, and every navigation
 * inside the iframe adds an entry to the joint session history, under ours.
 * Stepping Back one entry at a time walked visibly back through the site,
 * and on WebKit `history.state` stays stale after an iframe traversal, so a
 * loop that checked it went Back once too often and LEFT THE PORTFOLIO.
 * `traverseTo(homeKey)` can never pass the home entry, so it is idempotent:
 * a double close, or the visitor's own Back racing it, cannot leave the site.
 * Whether an entry is ours is read from the URL (`?live=`), never from
 * `history.state`. Without the Navigation API, a Back loop that checks the URL
 * stands in for it: one Back at a time, the next only once the last one has
 * landed (a popstate, the iframe's load) or after a cap, so a slow traversal
 * still pending is never doubled.
 */

/**
 * `closing`: Cerrar or Esc started a close. The site leaves the screen at once
 * (its short blur-out, LiveSite.tsx), the scroll stays locked, and the history
 * unwinds behind it; `closed` once it has (finishClose unlocks and restores).
 */
export type LivePhase = 'closed' | 'open' | 'closing';

export interface LiveSnapshot {
  slug: ProjectSlug | null;
  phase: LivePhase;
}

const CLOSED: LiveSnapshot = { slug: null, phase: 'closed' };
/** Without the Navigation API: the longest wait for one Back to land before the next one. */
const BACK_CAP = 1500;
/** Without the Navigation API: once a Back has landed inside the site (its load), the next follows after this. */
const BACK_SETTLE = 120;
/** Without the Navigation API: the most Back steps a close takes before it closes regardless. */
const MAX_STEPS = 24;
/** How long the traversal home may take before the close finishes without its popstate. */
const TRAVERSE_TIMEOUT = 2000;
/** Long enough for the browser's deferred scroll restore of the Back traversal to have passed. */
const RESTORATION_HOLD = 1000;

let snapshot: LiveSnapshot = CLOSED;
const listeners = new Set<() => void>();
let opener: HTMLElement | null = null;
/** Where the visitor tapped to open it (CSS px): the film zooms toward it (LiveSite.tsx). */
let origin: { x: number; y: number } | null = null;
let backTimer = 0;
let steps = 0;
/** Without the Navigation API: a Back has been sent and has not landed yet. */
let awaiting = false;
/** The Navigation API key of the home's entry, just under ours (null without the API). */
let homeKey: string | null = null;
/** Set once a close is under way (Back sent, popstate pending): a second Esc, click or tap must not go Back again. */
let closing = false;
/** The scroll lock: where the page was, the progress of what the scroll plays (a story's or the film's) and the view's size then (a resize while open). */
let locked: { y: number; ios: boolean; gutter: string; p: number; story: boolean; width: number; height: number } | null = null;
/** The page's own history scroll restoration, put back a while after a close. */
let restoration: ScrollRestoration | null = null;
let restorationTimer = 0;

function set(next: LiveSnapshot): void {
  snapshot = next;
  filmState.live = next.slug;
  listeners.forEach((notify) => notify());
}

export function subscribeLive(notify: () => void): () => void {
  listeners.add(notify);
  return () => listeners.delete(notify);
}
export const liveSnapshot = (): LiveSnapshot => snapshot;
export const closedLiveSnapshot = (): LiveSnapshot => CLOSED;

/** iOS ignores `overflow: hidden` on the root for touch scrolling: it needs the fixed-body lock. */
function isIOS(): boolean {
  const { platform, maxTouchPoints } = navigator;
  return /iP(hone|ad|od)/.test(platform) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

function lockScroll(): void {
  if (locked) return;
  const html = document.documentElement;
  const body = document.body;
  const y = window.scrollY;
  const ios = isIOS();
  // The progress of what the scroll plays: a stall's story (its own scroll), or the film.
  const story = filmState.shop.slug !== null;
  locked = { y, ios, gutter: html.style.scrollbarGutter, p: story ? filmState.shop.target : filmState.target, story, width: window.innerWidth, height: document.querySelector('[data-film]')?.getBoundingClientRect().height ?? 0 };
  html.dataset.live = '';
  // A classic scrollbar would vanish with overflow hidden and shift the page: keep its gutter.
  if (window.innerWidth - html.clientWidth > 0) html.style.scrollbarGutter = 'stable';
  html.style.overflow = 'hidden';
  if (ios) {
    body.style.position = 'fixed';
    body.style.top = `${-y}px`;
    body.style.left = '0';
    body.style.right = '0';
  }
}

/** The film ended while the site was open: its close lands where `then` says, not at the film-era scroll. */
let forgotten: (() => void) | null = null;
/**
 * The film failed with the live site open (Task 6d, item 15): its close does not put the film's scroll back (the
 * calm page lies under it now), it runs `then` instead (the calm page's landing). Whether the site was open.
 */
export function forgetLiveScroll(then: () => void): boolean {
  if (!locked) return false;
  forgotten = then;
  return true;
}

function unlockScroll(): void {
  if (!locked) return;
  const locked0 = locked;
  const { y, ios, gutter } = locked;
  locked = null;
  const html = document.documentElement;
  const body = document.body;
  delete html.dataset.live;
  html.style.overflow = '';
  html.style.scrollbarGutter = gutter;
  if (ios) {
    body.style.position = '';
    body.style.top = '';
    body.style.left = '';
    body.style.right = '';
  }
  // The view changed size while it was open (a rotated phone, a resized window): the same scroll is no
  // longer the same frame, so go back to the same progress (the story's, or the film's) instead.
  let top = y;
  const film = document.querySelector<HTMLElement>(locked0.story ? '[data-shop-story]' : '[data-film]');
  // (the film's own height, not innerHeight: a phone's URL bar is not a resize, Task 6d fix round 1, I1)
  if (film && (window.innerWidth !== locked0.width || (document.querySelector('[data-film]')?.getBoundingClientRect().height ?? 0) !== locked0.height)) {
    const rect = film.getBoundingClientRect();
    top = scrollForProgress(locked0.p, rect.top + window.scrollY, rect.height, viewH());
  }
  if (forgotten) {
    const then = forgotten;
    forgotten = null;
    then();
    return;
  }
  if (window.scrollY !== top) window.scrollTo({ top, behavior: 'instant' });
}

/** The current entry is ours: read from the URL, which WebKit keeps right (its `history.state` can be stale). */
const ours = (slug: ProjectSlug | null) => slug !== null && new URL(window.location.href).searchParams.get('live') === slug;

interface NavigationLike {
  currentEntry: { key: string } | null;
  traverseTo(key: string): { committed: Promise<unknown>; finished: Promise<unknown> };
}
const navigationApi = (): NavigationLike | null => (window as unknown as { navigation?: NavigationLike }).navigation ?? null;

/** The URL without `?live=`, keeping the path and the hash. */
function cleanUrl(): string {
  const url = new URL(window.location.href);
  url.searchParams.delete('live');
  return url.pathname + url.search + url.hash;
}

/** Opens a case's real site. `from` gets the focus back on close; `at` is where it was tapped (CSS px). */
export function openLive(slug: ProjectSlug, from: HTMLElement | null = null, at: { x: number; y: number } | null = null): void {
  if (snapshot.slug) return;
  opener = from;
  origin = at;
  // Back would otherwise restore a stale scroll position for the entry under ours; the lock restores it exactly.
  window.clearTimeout(restorationTimer);
  restoration ??= window.history.scrollRestoration;
  window.history.scrollRestoration = 'manual';
  homeKey = navigationApi()?.currentEntry?.key ?? null;
  // Over whatever the entry already says (a stall's story keeps its `?tienda=`, shopStore.ts).
  const url = new URL(window.location.href);
  url.searchParams.set('live', slug);
  window.history.pushState({ ...(window.history.state as Record<string, unknown> | null), live: slug }, '', url.pathname + url.search + url.hash);
  lockScroll();
  set({ slug, phase: 'open' });
}

/**
 * Without the Navigation API: one Back, and another while the URL is still
 * ours (an iframe entry was undone). Never while one is pending: the next
 * waits for the last to land (popstate, the iframe's load) or BACK_CAP.
 */
function stepBack(): void {
  window.clearTimeout(backTimer);
  awaiting = false;
  if (!snapshot.slug) return;
  if (!ours(snapshot.slug) || steps >= MAX_STEPS) {
    finishClose();
    return;
  }
  steps++;
  awaiting = true;
  backTimer = window.setTimeout(stepBack, BACK_CAP);
  window.history.back();
}

/** The site's iframe loaded a page: a pending Back has landed inside it (LiveSite.tsx). */
export function liveFrameLoaded(): void {
  if (!awaiting) return;
  window.clearTimeout(backTimer);
  backTimer = window.setTimeout(stepBack, BACK_SETTLE);
}

/** Takes where the site was tapped open, once. */
export function takeOrigin(): { x: number; y: number } | null {
  const at = origin;
  origin = null;
  return at;
}

/**
 * Closes from the UI: back to the home's own entry, so ours (and any the
 * site added inside the iframe) are left behind. Idempotent: only the first
 * call starts it, and the traversal itself can never pass the home entry.
 */
export function requestClose(): void {
  if (!snapshot.slug || closing) return;
  if (!ours(snapshot.slug)) {
    finishClose();
    return;
  }
  closing = true;
  // Off the screen now; the history (one traversal, or Back steps without the API) unwinds behind it.
  set({ slug: snapshot.slug, phase: 'closing' });
  const navigation = navigationApi();
  if (navigation && homeKey) {
    backTimer = window.setTimeout(finishClose, TRAVERSE_TIMEOUT);
    try {
      const { committed, finished } = navigation.traverseTo(homeKey);
      // A traversal that cannot happen (the entry is gone) closes without it.
      committed.catch(() => finishClose());
      finished.catch(() => undefined);
    } catch {
      finishClose();
    }
    return;
  }
  steps = 0;
  stepBack();
}

/** Takes the element that should get the focus back, once. */
export function takeOpener(): HTMLElement | null {
  const el = opener;
  opener = null;
  return el;
}

function finishClose(): void {
  window.clearTimeout(backTimer);
  awaiting = false;
  closing = false;
  steps = 0;
  homeKey = null;
  if (!snapshot.slug) return;
  if (new URL(window.location.href).searchParams.has('live')) {
    window.history.replaceState(stateWithoutLive(), '', cleanUrl());
  }
  unlockScroll();
  restorationTimer = window.setTimeout(releaseRestoration, RESTORATION_HOLD);
  set(CLOSED);
}

function releaseRestoration(force = false): void {
  window.clearTimeout(restorationTimer);
  if (restoration && (force || !snapshot.slug)) {
    window.history.scrollRestoration = restoration;
    restoration = null;
  }
}

/** The history state without our `live` key (Next's own keys stay). */
function stateWithoutLive(): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...(window.history.state as Record<string, unknown> | null) };
  delete rest.live;
  return rest;
}

/**
 * Leaving the page with the site open (a link, any unload): undo the
 * page-level changes synchronously, so the entry left behind is the clean
 * page at its scroll position with the browser's own scroll restoration, and
 * Back lands there instead of at the top. A page restored from the
 * back/forward cache closes it on `pageshow`.
 */
export function leaveLive(): void {
  if (!snapshot.slug) return;
  window.history.replaceState(stateWithoutLive(), '', cleanUrl());
  unlockScroll();
  releaseRestoration(true);
}

function onPageShow(event: PageTransitionEvent): void {
  if (!event.persisted || !snapshot.slug) return;
  window.clearTimeout(backTimer);
  awaiting = false;
  closing = false;
  homeKey = null;
  opener = null;
  unlockScroll();
  set(CLOSED);
}

function onPopState(): void {
  if (snapshot.slug) {
    if (!ours(snapshot.slug)) finishClose();
    // Our own Back landed on an entry that is still ours: the next one.
    else if (awaiting) stepBack();
    return;
  }
  // Forward onto an old live entry: nothing opens, the parameter goes.
  if (new URL(window.location.href).searchParams.has('live')) window.history.replaceState(stateWithoutLive(), '', cleanUrl());
}

/**
 * Mounted with the live site: a direct load (or a reload) with `?live=`
 * opens nothing and just loses the parameter; Back closes. Unmounting
 * (leaving the home) releases the scroll lock.
 */
export function connectLive(): () => void {
  if (new URL(window.location.href).searchParams.has('live')) {
    window.history.replaceState(stateWithoutLive(), '', cleanUrl());
  }
  window.addEventListener('popstate', onPopState);
  window.addEventListener('pagehide', leaveLive);
  window.addEventListener('pageshow', onPageShow);
  return () => {
    window.removeEventListener('popstate', onPopState);
    window.removeEventListener('pagehide', leaveLive);
    window.removeEventListener('pageshow', onPageShow);
    window.clearTimeout(backTimer);
    opener = null;
    origin = null;
    awaiting = false;
    closing = false;
    homeKey = null;
    if (snapshot.slug) {
      unlockScroll();
      snapshot = CLOSED;
      filmState.live = null;
    }
    releaseRestoration(true);
  };
}

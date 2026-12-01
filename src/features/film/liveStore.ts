import type { ProjectSlug } from '@/content/projects';
import { filmState } from './state';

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
 * stands in for it.
 */

export type LivePhase = 'closed' | 'open';
export interface LiveSnapshot {
  slug: ProjectSlug | null;
  phase: LivePhase;
}

const CLOSED: LiveSnapshot = { slug: null, phase: 'closed' };
/** Without the Navigation API: how long one Back may take to show as a URL change before the next one. */
const BACK_STEP = 500;
/** Without the Navigation API: the most Back steps a close takes before it closes regardless. */
const MAX_STEPS = 24;
/** How long the traversal home may take before the close finishes without its popstate. */
const TRAVERSE_TIMEOUT = 2000;
/** Long enough for the browser's deferred scroll restore of the Back traversal to have passed. */
const RESTORATION_HOLD = 1000;

let snapshot: LiveSnapshot = CLOSED;
const listeners = new Set<() => void>();
let opener: HTMLElement | null = null;
let backTimer = 0;
let steps = 0;
/** The Navigation API key of the home's entry, just under ours (null without the API). */
let homeKey: string | null = null;
/** Set once a close is under way (Back sent, popstate pending): a second Esc, click or tap must not go Back again. */
let closing = false;
let locked: { y: number; ios: boolean; gutter: string } | null = null;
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
  locked = { y, ios, gutter: html.style.scrollbarGutter };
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

function unlockScroll(): void {
  if (!locked) return;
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
  if (window.scrollY !== y) window.scrollTo({ top: y, behavior: 'instant' });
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

/** Opens a case's real site. `from` gets the focus back on close. */
export function openLive(slug: ProjectSlug, from: HTMLElement | null = null): void {
  if (snapshot.slug) return;
  opener = from;
  // Back would otherwise restore a stale scroll position for the entry under ours; the lock restores it exactly.
  window.clearTimeout(restorationTimer);
  restoration ??= window.history.scrollRestoration;
  window.history.scrollRestoration = 'manual';
  homeKey = navigationApi()?.currentEntry?.key ?? null;
  window.history.pushState({ ...(window.history.state as Record<string, unknown> | null), live: slug }, '', `?live=${slug}${window.location.hash}`);
  lockScroll();
  set({ slug, phase: 'open' });
}

/** Without the Navigation API: one Back, and another while the URL is still ours (an iframe entry was undone). */
function stepBack(): void {
  window.clearTimeout(backTimer);
  if (!snapshot.slug) return;
  if (!ours(snapshot.slug) || steps >= MAX_STEPS) {
    finishClose();
    return;
  }
  steps++;
  backTimer = window.setTimeout(stepBack, BACK_STEP);
  window.history.back();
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
  closing = false;
  homeKey = null;
  opener = null;
  unlockScroll();
  set(CLOSED);
}

function onPopState(): void {
  if (snapshot.slug) {
    if (!ours(snapshot.slug)) finishClose();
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

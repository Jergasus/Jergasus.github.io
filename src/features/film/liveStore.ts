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
 * Close (Volver, Esc, the phone's Back): `history.back()` while the current
 * entry is ours, and `popstate` finishes the close. Idempotent: a second Esc
 * or tap during a close never goes Back again (it would leave the site).
 *
 * A site navigated inside the iframe adds its own entries to the joint
 * session history, under ours. Back then steps the iframe back first (no
 * popstate reaches this page), so a close keeps going Back, one step at a
 * time, while the top entry is still ours: each step can only undo an
 * iframe navigation or pop our own entry, never go past it.
 */

export type LivePhase = 'closed' | 'open';
export interface LiveSnapshot {
  slug: ProjectSlug | null;
  phase: LivePhase;
}

const CLOSED: LiveSnapshot = { slug: null, phase: 'closed' };
/** How long one Back may take to show up as a popstate before the next step (or the close without it). */
const BACK_STEP = 500;
/** The most Back steps a close takes (the iframe's own entries, then ours) before it closes regardless. */
const MAX_STEPS = 24;
/** Long enough for the browser's deferred scroll restore of the Back traversal to have passed. */
const RESTORATION_HOLD = 1000;

let snapshot: LiveSnapshot = CLOSED;
const listeners = new Set<() => void>();
let opener: HTMLElement | null = null;
let backTimer = 0;
let steps = 0;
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

const ours = (slug: ProjectSlug | null) => {
  const state = window.history.state as { live?: unknown } | null;
  return slug !== null && state?.live === slug;
};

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
  window.history.pushState({ ...(window.history.state as Record<string, unknown> | null), live: slug }, '', `?live=${slug}${window.location.hash}`);
  lockScroll();
  set({ slug, phase: 'open' });
}

/** One Back step of a close; the next one follows if the top entry is still ours (an iframe entry was undone). */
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
 * Closes from the UI: through Back while the history entry is ours, so the
 * entry goes away. Idempotent: only the first call starts going Back, or a
 * quick second Esc would leave the site.
 */
export function requestClose(): void {
  if (!snapshot.slug || closing) return;
  if (ours(snapshot.slug)) {
    closing = true;
    steps = 0;
    stepBack();
  } else {
    finishClose();
  }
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
  const state = window.history.state as { live?: unknown } | null;
  if (state?.live !== undefined || new URL(window.location.href).searchParams.has('live')) {
    window.history.replaceState(stateWithoutLive(), '', cleanUrl());
  }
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
    if (snapshot.slug) {
      unlockScroll();
      snapshot = CLOSED;
      filmState.live = null;
    }
    releaseRestoration(true);
  };
}

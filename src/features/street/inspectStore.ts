import type { StallId } from '@/content/stalls';
import { inspectable } from './inspect';
import { streetState } from './state';

/*
 * The inspect flow (spec §8.3b), shared by the card buttons, the dialog and
 * the 3D street (which only calls `openInspect` and `arrived`). No three.js:
 * it lives in the initial bundle.
 *
 * Open: `streetState.inspect = id`, a history entry (`?inspect=<id>`), scroll
 * locked. On the live street the camera flies in first and calls `arrived()`;
 * the static tier and reduced motion open the dialog at once.
 * Close (Esc, Volver, the backdrop): `history.back()` when the current entry
 * is ours, and `popstate` finishes the close; Back on a phone does the same.
 */

export type InspectPhase = 'closed' | 'flying' | 'open';
export interface InspectSnapshot {
  id: StallId | null;
  phase: InspectPhase;
}

const CLOSED: InspectSnapshot = { id: null, phase: 'closed' };
/** Longest a flight may take before the dialog opens anyway (hidden tab, a stalled frame loop). */
const ARRIVE_TIMEOUT = 2000;
/** How long Back may take to come back as a popstate before the close happens without it. */
const BACK_TIMEOUT = 600;

let snapshot: InspectSnapshot = CLOSED;
const listeners = new Set<() => void>();
let opener: HTMLElement | null = null;
let arriveTimer = 0;
let backTimer = 0;
/** Set once a close is under way (Back sent, popstate pending): a second Esc, click or tap must not go Back again. */
let closing = false;
let locked: { y: number; ios: boolean; gutter: string } | null = null;
/** The page's own history scroll restoration, put back a while after a close. */
let restoration: ScrollRestoration | null = null;
let restorationTimer = 0;
/** Long enough for the browser's deferred scroll restore of the Back traversal to have passed. */
const RESTORATION_HOLD = 1000;

function set(next: InspectSnapshot): void {
  snapshot = next;
  // While the camera flies the dialog is not up yet: the page must not take clicks or focus meanwhile.
  setPageInert(next.phase === 'flying');
  listeners.forEach((notify) => notify());
}

function setPageInert(on: boolean): void {
  document.querySelectorAll<HTMLElement>('main, header, [data-dock]').forEach((el) => {
    el.inert = on;
  });
}

export function subscribeInspect(notify: () => void): () => void {
  listeners.add(notify);
  return () => listeners.delete(notify);
}
export const inspectSnapshot = (): InspectSnapshot => snapshot;
export const closedSnapshot = (): InspectSnapshot => CLOSED;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  // The page UI (cards, dock) fades out behind the veil (globals.css).
  html.dataset.inspect = '';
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
  delete html.dataset.inspect;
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

const ours = (id: StallId | null) => {
  const state = window.history.state as { inspect?: unknown } | null;
  return id !== null && state?.inspect === id;
};

/** The URL without `?inspect=`, keeping the path and the hash. */
function cleanUrl(): string {
  const url = new URL(window.location.href);
  url.searchParams.delete('inspect');
  return url.pathname + url.search + url.hash;
}

function onKey(event: KeyboardEvent): void {
  // While the camera flies the dialog is not up yet: Esc still cancels.
  if (event.key === 'Escape' && snapshot.phase === 'flying') requestClose();
}

/**
 * Opens a stall: its dialog for a stall with a screen, its section for one
 * without. `from` gets the focus back on close (the card's button); null for
 * a click in the street.
 */
export function openInspect(id: StallId, from: HTMLElement | null = null): void {
  if (snapshot.id) return;
  if (inspectable(id) === 'section') {
    document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion() ? 'instant' : 'smooth', block: 'center' });
    return;
  }
  opener = from;
  streetState.inspect = id;
  streetState.hovered = null;
  // Back would otherwise restore a stale scroll position for the entry under ours; the lock restores it exactly.
  window.clearTimeout(restorationTimer);
  restoration ??= window.history.scrollRestoration;
  window.history.scrollRestoration = 'manual';
  window.history.pushState({ inspect: id }, '', `?inspect=${id}${window.location.hash}`);
  lockScroll();
  const fly = streetState.ready && streetState.active && streetState.tier !== 'static' && !reducedMotion();
  if (fly) {
    window.addEventListener('keydown', onKey);
    arriveTimer = window.setTimeout(arrived, ARRIVE_TIMEOUT);
    set({ id, phase: 'flying' });
  } else {
    set({ id, phase: 'open' });
  }
}

/** The camera reached the screen (scene/CameraRig.tsx): the dialog opens. */
export function arrived(): void {
  window.clearTimeout(arriveTimer);
  window.removeEventListener('keydown', onKey);
  if (snapshot.phase === 'flying') set({ id: snapshot.id, phase: 'open' });
}

/**
 * Closes from the UI: through Back when the history entry is ours, so the
 * entry goes away. Idempotent: only the first call goes Back, or a quick
 * second Esc would leave the site.
 */
export function requestClose(): void {
  if (!snapshot.id || closing) return;
  if (ours(snapshot.id)) {
    closing = true;
    window.clearTimeout(backTimer);
    backTimer = window.setTimeout(finishClose, BACK_TIMEOUT);
    window.history.back();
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
  window.clearTimeout(arriveTimer);
  window.removeEventListener('keydown', onKey);
  closing = false;
  if (!snapshot.id) return;
  streetState.inspect = null;
  if (new URL(window.location.href).searchParams.has('inspect')) {
    window.history.replaceState(window.history.state, '', cleanUrl());
  }
  unlockScroll();
  restorationTimer = window.setTimeout(releaseRestoration, RESTORATION_HOLD);
  set(CLOSED);
}

function releaseRestoration(force = false): void {
  window.clearTimeout(restorationTimer);
  if (restoration && (force || !snapshot.id)) {
    window.history.scrollRestoration = restoration;
    restoration = null;
  }
}

/** The history state without our `inspect` key (Next's own keys stay). */
function stateWithoutInspect(): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...(window.history.state as Record<string, unknown> | null) };
  delete rest.inspect;
  return rest;
}

/**
 * Leaving the page from an open inspect ("Leer el caso", or any unload): undo
 * the page-level changes synchronously, so the entry left behind is the clean
 * page at its scroll position with the browser's own scroll restoration, and
 * Back lands there instead of at the top. The dialog itself stays up (a link
 * removed during its own click would not navigate); a page restored from the
 * back/forward cache closes it on `pageshow`.
 */
export function leaveInspect(): void {
  if (!snapshot.id) return;
  window.history.replaceState(stateWithoutInspect(), '', cleanUrl());
  unlockScroll();
  releaseRestoration(true);
}

function onPageShow(event: PageTransitionEvent): void {
  if (!event.persisted || !snapshot.id) return;
  window.clearTimeout(backTimer);
  window.clearTimeout(arriveTimer);
  window.removeEventListener('keydown', onKey);
  closing = false;
  opener = null;
  streetState.inspect = null;
  unlockScroll();
  set(CLOSED);
}

function onPopState(): void {
  if (snapshot.id) {
    if (!ours(snapshot.id)) finishClose();
    return;
  }
  // Forward onto an old inspect entry: nothing opens, the parameter goes.
  const state = window.history.state as { inspect?: unknown } | null;
  if (state?.inspect !== undefined) window.history.replaceState(stateWithoutInspect(), '', cleanUrl());
}

/**
 * Mounted with the dialog: a direct load (or a reload) with `?inspect=`
 * opens nothing and just loses the parameter; Back closes. Unmounting
 * (leaving the home) releases the scroll lock.
 */
export function connectInspect(): () => void {
  if (new URL(window.location.href).searchParams.has('inspect')) {
    window.history.replaceState(window.history.state, '', cleanUrl());
  }
  window.addEventListener('popstate', onPopState);
  window.addEventListener('pagehide', leaveInspect);
  window.addEventListener('pageshow', onPageShow);
  return () => {
    window.removeEventListener('popstate', onPopState);
    window.removeEventListener('pagehide', leaveInspect);
    window.removeEventListener('pageshow', onPageShow);
    opener = null;
    closing = false;
    streetState.inspect = null;
    if (snapshot.id) {
      window.clearTimeout(backTimer);
      window.clearTimeout(arriveTimer);
      window.removeEventListener('keydown', onKey);
      setPageInert(false);
      unlockScroll();
      snapshot = CLOSED;
    }
    releaseRestoration(true);
  };
}

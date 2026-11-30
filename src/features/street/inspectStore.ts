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
let locked: { y: number; ios: boolean; gutter: string } | null = null;
/** The page's own history scroll restoration, put back a while after a close. */
let restoration: ScrollRestoration | null = null;
let restorationTimer = 0;
/** Long enough for the browser's deferred scroll restore of the Back traversal to have passed. */
const RESTORATION_HOLD = 1000;

function set(next: InspectSnapshot): void {
  snapshot = next;
  listeners.forEach((notify) => notify());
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

/** Closes from the UI: through Back when the history entry is ours, so the entry goes away. */
export function requestClose(): void {
  if (!snapshot.id) return;
  if (ours(snapshot.id)) {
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
  if (!snapshot.id) return;
  streetState.inspect = null;
  if (new URL(window.location.href).searchParams.has('inspect')) {
    window.history.replaceState(window.history.state, '', cleanUrl());
  }
  unlockScroll();
  restorationTimer = window.setTimeout(releaseRestoration, RESTORATION_HOLD);
  set(CLOSED);
}

function releaseRestoration(): void {
  if (restoration && !snapshot.id) {
    window.history.scrollRestoration = restoration;
    restoration = null;
  }
}

function onPopState(): void {
  if (snapshot.id && !ours(snapshot.id)) finishClose();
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
  return () => {
    window.removeEventListener('popstate', onPopState);
    opener = null;
    if (snapshot.id) {
      window.clearTimeout(backTimer);
      window.clearTimeout(arriveTimer);
      window.removeEventListener('keydown', onKey);
      unlockScroll();
      snapshot = CLOSED;
    }
    window.clearTimeout(restorationTimer);
    releaseRestoration();
  };
}

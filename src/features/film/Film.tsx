'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { FILM_HEIGHT_VH, FIRST_CASE, beatByAnchor, beatMid, type Beat } from '@/content/story';
import type { ProjectSlug } from '@/content/projects';
import type { Locale } from '@/i18n/routing';
import { detectTier } from '@/features/stage/detectTier';
import { ErrorBoundary } from '@/features/stage/ErrorBoundary';
import { resetStageState } from '@/features/stage/state';
import type { LiveTier } from '@/features/stage/tier';
import { BuildHud, type HudStrings } from './BuildHud';
import { FILM_CUE, applyChrome, resetChrome } from './chrome';
import { EXPLORE_TAP, HOLD_MS, exploreHit, isExploreTap, isPageTarget, wasHeld } from './explore';
import { HUB, clampPan, hubPanBounds, metresPerPx, panDrag, pickSlot } from './hub';
import { chooseSlot, enhanceHubLinks } from './hubHooks';
import { applyHubOverlay, bindHubOverlay } from './hubOverlay';
import { bindHud } from './hud';
import { JOURNEY_READY } from './events';
import { JourneyPlayer } from './JourneyPlayer';
import { closedLiveSnapshot, liveSnapshot, openLive, subscribeLive } from './liveStore';
import { filmProgress, scrollForProgress } from './progress';
import { cleanShopUrl, connectShop, finishReturn, hasPlazaPlace, linkedShop, openLinkedShop, takePlazaPlace } from './shopStore';
import { JOURNEY_BASE, POSTER } from './sequence';
import { SHOP_STORY, shopFrameAt } from './shopTimeline';
import { exposeFilmDebug, filmState, resetFilmState } from './state';
import { frameAt, layoutFor } from './timeline';
import { ToriiLoader } from './ToriiLoader';

const FilmScene = dynamic(() => import('./scene/FilmScene'), { ssr: false });

/** The calm page (static tier, a failed scene) shows the stall stories as sections; returns the way back. */
function showStoriesCalm(on: boolean): () => void {
  const els = Array.from(document.querySelectorAll<HTMLElement>('[data-shop-story], [data-shop-story] [data-story]'));
  for (const el of els) el.hidden = !on;
  return () => {
    for (const el of els) el.hidden = true;
  };
}

type Status = 'off' | 'loading' | 'ready' | 'failed';

const INTENT = ['pointerdown', 'touchstart', 'scroll', 'keydown', 'wheel'] as const;

/** Visible unless the page is known to be hidden (the server never is). */
const pageVisible = () => typeof document === 'undefined' || !document.hidden;

/**
 * The film (spec §6, §8g): a tall wrapper whose scroll drives the journey (a
 * frame sequence on a canvas over its poster, JourneyPlayer.tsx) and, at its
 * end, the real-time plaza (one 3D scene fixed over it). The beat sections
 * inside it carry the story's text for screen readers, search and the static
 * tier (spec §8d). On mount it picks the tier: `static` (reduced motion, no
 * WebGL) marks `<html data-stage="static">` and the sections become a calm
 * vertical page. Otherwise `pending`: the torii loader draws itself over the
 * poster until the opening's frames are in, the journey plays, and the
 * scene's chunk loads once they are (or straight away for a link that lands
 * on the plaza). The scene's first frame sets `ready`; an error sets `failed`
 * (back to the calm page). Scroll sets the film's exact progress
 * (`filmState.target`); the scene damps toward it. A deep link to a beat
 * (`/#subida`) lands on that beat and snaps there, with no damping.
 */

export function Film({ hud, stories, children }: { locale: Locale; hud: HudStrings; stories?: ReactNode; children: ReactNode }) {
  const [stage, setStage] = useState<{ status: Status; tier: LiveTier }>({ status: 'off', tier: 'full' });
  const [active, setActive] = useState(pageVisible);
  const wrapper = useRef<HTMLDivElement>(null);
  const cue = useRef<HTMLDivElement>(null);
  const storyRef = useRef<HTMLDivElement>(null);
  /** False once unmounted: a late ready or error from the scene must not touch the page. */
  const live = useRef(false);

  // Tier, gate and the scene's start.
  useEffect(() => {
    live.current = true;
    const tier = detectTier();
    filmState.tier = tier;
    filmState.lite = tier === 'lite';
    filmState.active = pageVisible();
    exposeFilmDebug();
    const html = document.documentElement;
    filmState.chrome.name = wrapper.current?.querySelector<HTMLElement>('[data-film-name]') ?? null;
    filmState.chrome.cue = cue.current;
    filmState.chrome.pill = document.querySelector<HTMLElement>('[data-dock]');
    // The explore cues: the film's (beat 4) and each stall story's, by their key (chrome.ts).
    const cues = Array.from(document.querySelectorAll<HTMLElement>('[data-film-explore]'));
    filmState.chrome.explore = new Map(cues.map((cue) => [cue.dataset.filmExplore ?? FILM_CUE, cue]));
    filmState.chrome.hud = document.querySelector<HTMLElement>('[data-film-hud]');
    bindHud(filmState.chrome.hud);
    filmState.chrome.hub = document.querySelector<HTMLElement>('[data-hub-overlay]');
    filmState.chrome.bar = document.querySelector<HTMLElement>('[data-hub-bar]');
    bindHubOverlay(filmState.chrome.hub);
    const teardown = () => {
      live.current = false;
      bindHud(null);
      bindHubOverlay(null);
      enhanceHubLinks(false);
      resetChrome();
      resetFilmState();
      resetStageState();
      delete html.dataset.stage;
    };
    if (tier === 'static') {
      html.dataset.stage = 'static';
      resetChrome();
      // The calm page has no stories: a link to one lands on the page as it is, and each story's text and its
      // way into the real site read as calm sections after the plaza's.
      cleanShopUrl();
      const calm = showStoriesCalm(true);
      return () => {
        calm();
        teardown();
      };
    }
    html.dataset.stage = 'pending';
    // Shop mode (shopStore.ts): its history entry, Esc and "← plaza".
    const disconnectShop = connectShop();
    // While the film plays, the plaza's links (the calm page's way) act as buttons that call its hooks.
    enhanceHubLinks(true);
    let pendingStart: { kind: 'idle' | 'timeout'; handle: number } | null = null;
    const start = () => {
      INTENT.forEach((type) => window.removeEventListener(type, start));
      if (live.current) setStage((s) => (s.status === 'off' ? { status: 'loading', tier } : s));
    };
    // The journey's frames come first (they are the opening): the scene's chunk and the plaza's first load
    // start once the opening's frames are in, on the next intent or as soon as the page is idle.
    const whenIdle = () => {
      pendingStart =
        typeof window.requestIdleCallback === 'function'
          ? { kind: 'idle', handle: window.requestIdleCallback(start, { timeout: 1200 }) }
          : { kind: 'timeout', handle: window.setTimeout(start, 300) };
    };
    const onJourneyReady = () => {
      INTENT.forEach((type) => window.addEventListener(type, start, { passive: true }));
      if (document.readyState === 'complete') whenIdle();
      else window.addEventListener('load', whenIdle, { once: true });
    };
    // A link that lands on the plaza (or a story) needs the scene now.
    const atPlaza = linkedShop() !== undefined || location.hash === '#plaza' || location.hash === '#contacto' || hasPlazaPlace();
    if (atPlaza) start();
    else if (filmState.journey.readyAt >= 0) onJourneyReady();
    else window.addEventListener(JOURNEY_READY, onJourneyReady, { once: true });
    return () => {
      window.removeEventListener(JOURNEY_READY, onJourneyReady);
      window.removeEventListener('load', whenIdle);
      INTENT.forEach((type) => window.removeEventListener(type, start));
      if (pendingStart?.kind === 'idle') window.cancelIdleCallback(pendingStart.handle);
      else if (pendingStart?.kind === 'timeout') window.clearTimeout(pendingStart.handle);
      disconnectShop();
      teardown();
    };
  }, []);

  // Scroll → the film's exact progress; deep links land on their beat and snap.
  useEffect(() => {
    const film = wrapper.current;
    if (!film) return;
    const read = () => {
      const vh = window.innerHeight;
      filmState.layout = layoutFor(window.innerWidth / Math.max(vh, 1));
      // In a stall's story the document scrolls the story's wrapper, not the film's (the film keeps its place).
      const shop = filmState.shop;
      if (shop.slug) {
        const story = storyRef.current;
        if (story) shop.target = filmProgress(story.getBoundingClientRect(), vh);
        if (!filmState.ready) {
          shop.q = shop.target;
          shopFrameAt(shop.slug, shop.q, filmState.layout, filmState.frame);
          if (document.documentElement.dataset.stage === 'pending') applyChrome(filmState.frame);
        }
        return;
      }
      filmState.target = filmProgress(film.getBoundingClientRect(), vh);
      // Before the scene runs there is nothing to damp: the frame follows the scroll.
      if (!filmState.ready) {
        filmState.p = filmState.target;
        frameAt(filmState.p, filmState.layout, filmState.frame);
        if (document.documentElement.dataset.stage === 'pending') applyChrome(filmState.frame);
      }
    };
    /** Jumps the film to the middle of a beat and snaps there (no damping). */
    const jump = (beat: Beat) => {
      const rect = film.getBoundingClientRect();
      const top = scrollForProgress(beatMid(beat), rect.top + window.scrollY, rect.height, window.innerHeight);
      window.scrollTo({ top, behavior: 'instant' });
      read();
      filmState.target = beatMid(beat);
      filmState.p = filmState.target;
      filmState.snap = true;
      // A jump lands on the plaza's arrival frame, never where an earlier pan left it.
      const hub = filmState.hub;
      hub.target.x = hub.target.z = hub.pan.x = hub.pan.z = 0;
      frameAt(filmState.p, filmState.layout, filmState.frame);
      applyChrome(filmState.frame);
    };
    const land = (hash: string) => {
      const beat = beatByAnchor(decodeURIComponent(hash.replace(/^#/, '')));
      if (!beat) return false;
      // Focus follows the jump to the beat's heading, so a keyboard visitor's next Tab continues there.
      film.querySelector<HTMLElement>(`#${beat.anchor} :is(h1, h2)`)?.focus({ preventScroll: true });
      if (document.documentElement.dataset.stage === 'static') return false;
      jump(beat);
      return true;
    };
    const onHash = () => land(location.hash);
    // A keyboard visitor tabbing onto an explore button (anywhere in the film) is taken to its beat (4);
    // onto the plaza's list of stalls, to the plaza.
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (target instanceof Element && target.closest('[data-hub-list]')) {
        const stage = document.documentElement.dataset.stage;
        const hub = beatByAnchor('plaza');
        if (hub && stage !== 'static' && stage !== 'failed' && filmState.frame.hub < 0.5) jump(hub);
        return;
      }
      const cue = [...filmState.chrome.explore.values()].find((c) => c.contains(target));
      if (!cue) return;
      const stage = document.documentElement.dataset.stage;
      if (stage === 'static' || stage === 'failed' || cue.hasAttribute('data-shown')) return;
      const beat = beatByAnchor(cue.closest('section')?.id ?? '');
      if (beat) jump(beat);
    };
    film.addEventListener('focusin', onFocusIn);
    // A story's explore keys (visually hidden until focused) take the story to its hold, as beat 4's do.
    const story = storyRef.current;
    const onStoryFocus = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('[data-film-explore]') || !filmState.shop.slug) return;
      if (target.closest('[data-film-explore]')?.hasAttribute('data-shown') || !story) return;
      const rect = story.getBoundingClientRect();
      const q = (SHOP_STORY.hold[0] + SHOP_STORY.hold[1]) / 2;
      window.scrollTo({ top: scrollForProgress(q, rect.top + window.scrollY, rect.height, window.innerHeight), behavior: 'instant' });
      filmState.shop.target = filmState.shop.q = q;
      filmState.shop.snap = true;
      shopFrameAt(filmState.shop.slug, q, filmState.layout, filmState.frame);
      applyChrome(filmState.frame);
    };
    story?.addEventListener('focusin', onStoryFocus);
    read();
    // A link to a stall's story (`?tienda=`): the plaza under it, then the story. One that names none lands on the plaza.
    // Back onto this page from one it left from the plaza (a case page), with no back/forward cache: the plaza, where it was.
    const linked = linkedShop();
    const plaza = beatByAnchor('plaza');
    const playing = document.documentElement.dataset.stage !== 'static';
    const place = takePlazaPlace();
    if (linked !== undefined && playing && plaza) {
      if (linked === null) cleanShopUrl();
      jump(plaza);
      if (linked) openLinkedShop(linked);
    } else if (place && playing && plaza) {
      jump(plaza);
      const hub = filmState.hub;
      hub.target.x = hub.pan.x = place.pan.x;
      hub.target.z = hub.pan.z = place.pan.z;
      hub.hinted = true;
    } else land(location.hash);
    window.addEventListener('scroll', read, { passive: true });
    window.addEventListener('resize', read);
    window.addEventListener('hashchange', onHash);
    return () => {
      film.removeEventListener('focusin', onFocusIn);
      story?.removeEventListener('focusin', onStoryFocus);
      window.removeEventListener('scroll', read);
      window.removeEventListener('resize', read);
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  // Past the film (the contact block and the footer cover the view), the scene stops drawing. A stall's
  // story takes the film's place in the document: in view while either is.
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const film = wrapper.current;
    if (!film || typeof IntersectionObserver !== 'function') return;
    const seen = new Map<Element, boolean>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) seen.set(entry.target, entry.isIntersecting);
      const any = [...seen.values()].some(Boolean);
      setInView(() => any);
    });
    observer.observe(film);
    if (storyRef.current) observer.observe(storyRef.current);
    return () => observer.disconnect();
  }, []);

  // Pause rendering while the tab is hidden.
  useEffect(() => {
    const onVisibility = () => {
      const visible = pageVisible();
      filmState.active = visible;
      setActive(() => visible);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // The warm light follows the finger or the cursor (spec §6 beat 1).
  useEffect(() => {
    const pointer = filmState.pointer;
    const set = (x: number, y: number) => {
      pointer.x = (x / window.innerWidth) * 2 - 1;
      pointer.y = -(y / window.innerHeight) * 2 + 1;
      pointer.active = true;
    };
    const onPointer = (e: PointerEvent) => set(e.clientX, e.clientY);
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) set(t.clientX, t.clientY);
    };
    const opts = { passive: true } as const;
    window.addEventListener('pointermove', onPointer, opts);
    window.addEventListener('pointerdown', onPointer, opts);
    window.addEventListener('touchstart', onTouch, opts);
    window.addEventListener('touchmove', onTouch, opts);
    return () => {
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('touchstart', onTouch);
      window.removeEventListener('touchmove', onTouch);
    };
  }, []);

  // Beats 4 and 5 (owner, 2026-12-01): a click or a tap on the built page opens the real site. Only a
  // real tap counts (short, still, no scroll), so the scroll stays continuous; a mouse over the
  // page brightens its outline, disarms it into its layers (spec §8e item 4) and shows the pointer
  // cursor. A finger resting on the page (HOLD_MS) disarms it too; lifting it re-arms the page and
  // opens nothing.
  useEffect(() => {
    const html = document.documentElement;
    let press: { id: number; x: number; y: number; t: number; scroll: number } | null = null;
    let holdTimer = 0;
    const setHold = (on: boolean) => {
      window.clearTimeout(holdTimer);
      filmState.hold = on;
    };
    const explorable = (x: number, y: number, target: EventTarget | null) =>
      html.dataset.stage === 'ready' &&
      filmState.live === null &&
      isPageTarget(target instanceof Element ? target : null) &&
      exploreHit({ x, y }, filmState.pageRect, filmState.frame.explore);
    const setHover = (on: boolean) => {
      if (filmState.hover === on) return;
      filmState.hover = on;
      if (on) html.dataset.explore = '';
      else delete html.dataset.explore;
    };
    const onDown = (e: PointerEvent) => {
      press = e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, scroll: window.scrollY } : null;
      setHold(false);
      // A finger resting on the explorable page disarms it.
      if (press && e.pointerType !== 'mouse' && explorable(e.clientX, e.clientY, e.target)) {
        holdTimer = window.setTimeout(() => {
          if (press && window.scrollY === press.scroll) filmState.hold = true;
        }, HOLD_MS);
      }
    };
    const onUp = (e: PointerEvent) => {
      const p = press;
      const holding = filmState.hold;
      press = null;
      setHold(false);
      if (!p || p.id !== e.pointerId) return;
      // A finger that rested HOLD_MS was a hold even if its timer has not run yet (a busy page).
      const held = wasHeld({ holding, pointerType: e.pointerType, ms: e.timeStamp - p.t });
      const tap = isExploreTap({ dx: e.clientX - p.x, dy: e.clientY - p.y, ms: e.timeStamp - p.t, scrolled: window.scrollY - p.scroll, held });
      if (!tap || !explorable(e.clientX, e.clientY, e.target)) return;
      // The explorable page's own case: the story's stall, or the film's first case (beat 4).
      const slug = (filmState.shop.slug ?? FIRST_CASE) as ProjectSlug;
      setHover(false);
      openLive(slug, null, { x: e.clientX, y: e.clientY });
      // A finger's tap still has its compatibility mouse events and click to come (after touchend), and they
      // would land on the site that just opened under it, taking the focus from Cerrar: cancel them.
      openedByTouch = e.pointerType === 'touch';
    };
    let openedByTouch = false;
    const onTouchEnd = (e: TouchEvent) => {
      if (!openedByTouch) return;
      openedByTouch = false;
      if (e.cancelable) e.preventDefault();
    };
    const onCancel = () => {
      press = null;
      setHold(false);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') {
        // A finger that moves is scrolling, not resting.
        if (press && press.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= EXPLORE_TAP.distance) setHold(false);
        return;
      }
      setHover(explorable(e.clientX, e.clientY, e.target));
    };
    // A held finger must not also bring up the long-press menu.
    const onContextMenu = (e: Event) => {
      if (filmState.hold) e.preventDefault();
    };
    const onScroll = () => {
      if (filmState.hover && filmState.frame.explore < 0.5) setHover(false);
      if (press && window.scrollY !== press.scroll) setHold(false);
    };
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onCancel, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('touchend', onTouchEnd, { passive: false });
    return () => {
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('touchend', onTouchEnd);
      setHold(false);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
      setHover(false);
    };
  }, []);

  // The plaza (spec §8f/§8g): every gesture pans it (owner): a drag (mouse, or one finger: the page hands it
  // drags, globals.css), a wheel or a trackpad's two-finger scroll, either axis, damped and clamped (the scene
  // damps it); none scrolls the page. The way back into the film is the bar's "↑" (and the keyboard's Home).
  // A tap (short, still) chooses the stall under it; a pan never does. A mouse over a stall lights it and shows
  // its name. The keyboard's list calls the same hooks.
  useEffect(() => {
    const html = document.documentElement;
    const hub = filmState.hub;
    const onPlaza = () => html.dataset.stage === 'ready' && html.dataset.hub !== undefined && filmState.live === null;
    const view = () => ({ w: window.innerWidth, h: window.innerHeight });
    const bounds = () => hubPanBounds(HUB, view());
    const k = () => metresPerPx(filmState.layout, view());
    /** A drag step: grab the world, free in 2D, a rubber band past the edges (`raw` carries the drag's own position). */
    const drag = (raw: { x: number; z: number }, dx: number, dy: number) => {
      hub.panned = true;
      const r = panDrag(raw, dx, dy, k(), bounds());
      hub.target.x = r.pan.x;
      hub.target.z = r.pan.z;
      return r.raw;
    };
    /** Back inside the bounds (the scene's damping springs the plaza back). */
    const settle = () => {
      const c = clampPan(hub.target, bounds());
      hub.target.x = c.x;
      hub.target.z = c.z;
    };
    const setHover = (i: number) => {
      if (hub.hover === i) return;
      hub.hover = i;
      if (i >= 0) html.dataset.hubHover = '';
      else delete html.dataset.hubHover;
    };
    const awake = () => {
      hub.idleAt = performance.now();
    };
    awake();
    let press: { id: number; x: number; y: number; lastX: number; lastY: number; t: number; scroll: number; dragging: boolean; raw: { x: number; z: number } } | null = null;
    const onDown = (e: PointerEvent) => {
      awake();
      press =
        onPlaza() && e.isPrimary && e.button === 0 && isPageTarget(e.target instanceof Element ? e.target : null)
          ? { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, t: e.timeStamp, scroll: window.scrollY, dragging: false, raw: { ...hub.target } }
          : null;
    };
    const onMove = (e: PointerEvent) => {
      awake();
      if (press && press.id === e.pointerId) {
        if (!press.dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= EXPLORE_TAP.distance) {
          press.dragging = true;
          html.dataset.hubDrag = '';
          setHover(-1);
        }
        // Always a free 2D pan (owner, round 2): it never scrolls the page.
        if (press.dragging) press.raw = drag(press.raw, e.clientX - press.lastX, e.clientY - press.lastY);
        press.lastX = e.clientX;
        press.lastY = e.clientY;
        return;
      }
      if (e.pointerType !== 'mouse') return;
      setHover(onPlaza() && isPageTarget(e.target instanceof Element ? e.target : null) ? pickSlot({ x: e.clientX, y: e.clientY }, hub.quads) : -1);
    };
    const onUp = (e: PointerEvent) => {
      const p = press;
      press = null;
      delete html.dataset.hubDrag;
      if (p?.dragging) settle();
      if (!p || p.id !== e.pointerId || p.dragging || !onPlaza()) return;
      const tap = isExploreTap({ dx: e.clientX - p.x, dy: e.clientY - p.y, ms: e.timeStamp - p.t, scrolled: window.scrollY - p.scroll });
      if (!tap) return;
      const i = pickSlot({ x: e.clientX, y: e.clientY }, hub.quads);
      if (i >= 0) chooseSlot(i);
    };
    const onCancel = () => {
      if (press?.dragging) settle();
      press = null;
      delete html.dataset.hubDrag;
    };
    const LINE = 16;
    const onWheel = (e: WheelEvent) => {
      awake();
      // A pinch on a trackpad arrives as ctrl+wheel: it zooms the page, never the plaza.
      if (!onPlaza() || e.ctrlKey) return;
      const unit = e.deltaMode === 1 ? LINE : e.deltaMode === 2 ? window.innerHeight : 1;
      // Shift turns a plain wheel sideways (as a page does).
      const sideways = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
      const along = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
      // Owner: every gesture pans the plaza, either axis, the content moving with the fingers as a drag does.
      // It is always the plaza's, even at its edge: never the page's scroll, never the browser's back or
      // forward (with html[data-hub] { overscroll-behavior-x: none }).
      e.preventDefault();
      drag(hub.target, -sideways * unit, -along * unit);
      settle();
    };
    const onScroll = () => {
      awake();
      if (!onPlaza()) setHover(-1);
    };
    // The keyboard's list: links on the calm page, buttons (role) while the film plays that call the same hooks a tap does.
    const filmPlays = () => html.dataset.stage === 'pending' || html.dataset.stage === 'ready';
    const slotOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>('[data-hub-slot][role="button"]') : null);
    /** Back to the start of the film, smoothly (at once with reduced motion), the focus on its first heading. */
    const toStart = () => {
      const film = document.querySelector<HTMLElement>('[data-film]');
      const y = film ? film.getBoundingClientRect().top + window.scrollY : 0;
      const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: y, behavior: calm ? 'instant' : 'smooth' });
      // The focus goes with it, never lost on the body, so the next Tab starts there.
      film?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    };
    const onClick = (e: MouseEvent) => {
      // The plaza's "↑".
      const top = e.target instanceof Element ? e.target.closest('[data-hub-top]') : null;
      if (top && filmPlays() && e.button === 0 && !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) {
        e.preventDefault();
        toStart();
        return;
      }
      const button = slotOf(e.target);
      // Only a plain primary click is the plaza's: ctrl, cmd, shift or alt keep the link's own (a new tab).
      if (!button || !filmPlays() || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      // A click from the keyboard (Enter: detail 0) gets the focus back on return; a mouse's does not need it.
      chooseSlot(Number(button.dataset.hubSlot), e.detail === 0 ? button : null);
    };
    const onKey = (e: KeyboardEvent) => {
      awake();
      // Home on the plaza is the plaza's own key, the same as "↑" (every wheel is the plaza's there, so the
      // browser's own keyboard scroll is not relied on: Chromium could drop it right after cancelled wheels).
      const typing = e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]');
      if (e.key === 'Home' && onPlaza() && !typing && !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) {
        e.preventDefault();
        toStart();
        return;
      }
      // A button answers Space too (a link would not).
      const button = e.key === ' ' ? slotOf(e.target) : null;
      if (!button || !filmPlays()) return;
      e.preventDefault();
      chooseSlot(Number(button.dataset.hubSlot), button);
    };
    // A resize changes the bounds: the asked pan comes back inside them.
    const onResize = () => {
      const c = clampPan(hub.target, hubPanBounds(HUB, view()));
      hub.target.x = c.x;
      hub.target.z = c.z;
    };
    // Keyboard focus in the contact block or the footer (shown when focused) takes the page off the plaza:
    // its overlay and bar step aside, so nothing covers the field being filled in.
    const away = () => {
      const off = filmPlays() && document.activeElement instanceof Element && document.activeElement.closest('.film-after, [data-site-footer]') !== null;
      if (filmState.away === off) return;
      filmState.away = off;
      applyChrome(filmState.frame);
      applyHubOverlay(filmState.frame.hub);
    };
    const onFocusOut = () => requestAnimationFrame(away);
    const opts = { passive: true } as const;
    window.addEventListener('pointerdown', onDown, opts);
    window.addEventListener('pointermove', onMove, opts);
    window.addEventListener('pointerup', onUp, opts);
    window.addEventListener('pointercancel', onCancel, opts);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('scroll', onScroll, opts);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize, opts);
    document.addEventListener('click', onClick);
    document.addEventListener('focusin', away);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('click', onClick);
      document.removeEventListener('focusin', away);
      document.removeEventListener('focusout', onFocusOut);
      setHover(-1);
      delete html.dataset.hubDrag;
    };
  }, []);

  const onReady = useCallback(() => {
    if (!live.current) return;
    filmState.ready = true;
    document.documentElement.dataset.stage = 'ready';
    setStage((s) => (s.status === 'loading' ? { ...s, status: 'ready' } : s));
  }, []);

  const onError = useCallback(() => {
    if (!live.current) return;
    // A story cannot play without the scene: back to the page, at the plaza's place.
    finishReturn();
    filmState.ready = false;
    filmState.canvas = false;
    document.documentElement.dataset.stage = 'failed';
    showStoriesCalm(true);
    enhanceHubLinks(false);
    resetChrome();
    setStage((s) => ({ ...s, status: 'failed' }));
  }, []);

  // The real site is open: the film rests until it closes (scroll locked, so its frame cannot
  // change). A resize meanwhile wakes it, so the page and its rectangle on screen follow the view.
  const liveSite = useSyncExternalStore(subscribeLive, liveSnapshot, closedLiveSnapshot);
  const liveOpen = liveSite.phase === 'open';
  const [resizedOpen, setResizedOpen] = useState(false);
  useEffect(() => {
    if (!liveOpen) return;
    const onResize = () => setResizedOpen(() => true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      setResizedOpen(() => false);
    };
  }, [liveOpen]);
  // From the tap on: the open zooms and blurs a frozen frame (LiveSite.tsx).
  const covered = liveOpen && !resizedOpen;

  const { status } = stage;
  const running = status === 'loading' || status === 'ready';

  return (
    <>
      <div
        ref={wrapper}
        data-film
        className="film"
        style={{ '--film-vh': FILM_HEIGHT_VH } as CSSProperties}
      >
        {children}
      </div>
      {/* A stall's story (shopStore.ts): its own scroll, taking the film's place in the document while it plays. */}
      <div ref={storyRef} data-shop-story className="shop-story" hidden>
        {stories}
      </div>
      {/* The journey: its first frame as the poster (the LCP, one per format), and the frames over it on a canvas. */}
      <div className="journey" aria-hidden="true">
        <picture className="journey__poster">
          <source media="(max-aspect-ratio: 999/1000)" srcSet={`${JOURNEY_BASE}/${POSTER.phone}`} type="image/avif" />
          <img src={`${JOURNEY_BASE}/${POSTER.desktop}`} alt="" fetchPriority="high" decoding="async" data-journey-poster />
        </picture>
        <JourneyPlayer />
      </div>
      {/* While the opening loads, a white torii draws itself over the poster's first torii. */}
      <ToriiLoader />
      <BuildHud strings={hud} />
      <div ref={cue} className="film-cue" aria-hidden="true">
        <span />
      </div>
      {/* `?fps`: the frame rate, draw calls and progress, for checking a phone (the scene fills it). */}
      <div data-film-fps className="film-fps" aria-hidden="true" />
      {running && (
        <div data-film-canvas aria-hidden="true" data-ready={status === 'ready'} className="film-canvas">
          <ErrorBoundary onError={onError}>
            <FilmScene tier={stage.tier} active={active && inView && !covered} onReady={onReady} onError={onError} />
          </ErrorBoundary>
        </div>
      )}
    </>
  );
}

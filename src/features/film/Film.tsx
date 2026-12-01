'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { FEATURED, FILM_HEIGHT_VH, beatByAnchor, beatMid, type Beat } from '@/content/story';
import type { Locale } from '@/i18n/routing';
import { detectTier } from '@/features/stage/detectTier';
import { ErrorBoundary } from '@/features/stage/ErrorBoundary';
import { resetStageState } from '@/features/stage/state';
import type { LiveTier } from '@/features/stage/tier';
import { BuildHud, type HudStrings } from './BuildHud';
import { applyChrome, resetChrome } from './chrome';
import { EXPLORE_TAP, HOLD_MS, exploreHit, isExploreTap, isPageTarget, wasHeld } from './explore';
import { HUB, clampPan, hubPanBounds, metresPerPx, panDrag, pickSlot } from './hub';
import { chooseSlot, enhanceHubLinks } from './hubHooks';
import { applyHubOverlay, bindHubOverlay } from './hubOverlay';
import { bindHud } from './hud';
import { closedLiveSnapshot, liveSnapshot, openLive, subscribeLive } from './liveStore';
import { filmProgress, scrollForProgress } from './progress';
import { ShopWire } from './ShopWire';
import { exposeFilmDebug, filmState, resetFilmState } from './state';
import { frameAt, layoutFor } from './timeline';

const FilmScene = dynamic(() => import('./scene/FilmScene'), { ssr: false });

type Status = 'off' | 'loading' | 'ready' | 'failed';

const INTENT = ['pointerdown', 'touchstart', 'scroll', 'keydown', 'wheel'] as const;

/** Visible unless the page is known to be hidden (the server never is). */
const pageVisible = () => typeof document === 'undefined' || !document.hidden;

/**
 * The film (spec §6): a tall wrapper whose scroll drives one 3D scene fixed
 * behind the page. The beat sections inside it carry the story's text for
 * screen readers, search and the static tier (spec §8d). On mount it picks
 * the tier: `static` (reduced motion, no WebGL) marks
 * `<html data-stage="static">` and the sections become a calm vertical page.
 * Otherwise `pending`: the shopfront draws itself as a wireframe (ShopWire), and the scene's chunk
 * loads on the first intent or once the page is idle after `load`. The
 * scene's first frame sets `ready`; an error sets `failed` (back to the calm
 * page). Scroll sets the film's exact progress (`filmState.target`); the
 * scene damps toward it. A deep link to a beat (`/#construccion`) lands on
 * the middle of that beat and snaps there, with no damping.
 */

export function Film({ locale, signText, hud, children }: { locale: Locale; signText: string; hud: HudStrings; children: ReactNode }) {
  const [stage, setStage] = useState<{ status: Status; tier: LiveTier }>({ status: 'off', tier: 'full' });
  const [active, setActive] = useState(pageVisible);
  const wrapper = useRef<HTMLDivElement>(null);
  const cue = useRef<HTMLDivElement>(null);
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
    // One explore cue per featured case in the film, by its index (0: beat 4, 1: beat 5).
    const cues = Array.from(wrapper.current?.querySelectorAll<HTMLElement>('[data-film-explore]') ?? []);
    filmState.chrome.explore = new Map(cues.map((cue) => [Number(cue.dataset.filmExplore), cue]));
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
      return teardown;
    }
    html.dataset.stage = 'pending';
    // While the film plays, the plaza's links (the calm page's way) act as buttons that call its hooks.
    enhanceHubLinks(true);
    let pendingStart: { kind: 'idle' | 'timeout'; handle: number } | null = null;
    const start = () => {
      INTENT.forEach((type) => window.removeEventListener(type, start));
      if (live.current) setStage((s) => (s.status === 'off' ? { status: 'loading', tier } : s));
    };
    INTENT.forEach((type) => window.addEventListener(type, start, { passive: true }));
    // The first screen is the film, so it starts as soon as the page is idle after `load`
    // (the HTML text stays the LCP; the chunk and the shader compile come after it).
    const onLoad = () => {
      pendingStart =
        typeof window.requestIdleCallback === 'function'
          ? { kind: 'idle', handle: window.requestIdleCallback(start, { timeout: 1200 }) }
          : { kind: 'timeout', handle: window.setTimeout(start, 300) };
    };
    if (document.readyState === 'complete') onLoad();
    else window.addEventListener('load', onLoad, { once: true });
    return () => {
      window.removeEventListener('load', onLoad);
      INTENT.forEach((type) => window.removeEventListener(type, start));
      if (pendingStart?.kind === 'idle') window.cancelIdleCallback(pendingStart.handle);
      else if (pendingStart?.kind === 'timeout') window.clearTimeout(pendingStart.handle);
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
    read();
    land(location.hash);
    window.addEventListener('scroll', read, { passive: true });
    window.addEventListener('resize', read);
    window.addEventListener('hashchange', onHash);
    return () => {
      film.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('scroll', read);
      window.removeEventListener('resize', read);
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  // Past the film (the contact block and the footer cover the view), the scene stops drawing.
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const film = wrapper.current;
    if (!film || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver(([entry]) => setInView(() => entry.isIntersecting));
    observer.observe(film);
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
      // The explorable page's own case: beat 4's or beat 5's (data, story.ts).
      const slug = FEATURED[filmState.frame.exploreCase];
      if (!slug) return;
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

  // The plaza (spec §8f/§8g): a drag (mouse, or one finger: the page hands it drags, globals.css), a
  // trackpad's two-finger scroll or a shift+wheel pans it in 2D, damped and clamped (the scene damps it).
  // What the pan cannot take along its length scrolls the page, so a swipe down or a scroll up from the
  // arrival frame always returns into the film. A tap (short, still) chooses the stall under it; a pan never
  // does. A mouse over a stall lights it and shows its name. The keyboard's list calls the same hooks.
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
      const sideways = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
      // Up and down the wheel (or two fingers on a trackpad) is the page's: it scrolls back into the film.
      if (!e.shiftKey && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) return;
      // Sideways (or shift+wheel) pans across, the content moving with the fingers as a drag does; it is
      // always the plaza's, even at its edge, so a trackpad swipe never becomes the browser's back or forward
      // (with html[data-hub] { overscroll-behavior-x: none }).
      e.preventDefault();
      drag(hub.target, -sideways * unit, 0);
      settle();
    };
    const onScroll = () => {
      awake();
      if (!onPlaza()) setHover(-1);
    };
    // The keyboard's list: links on the calm page, buttons (role) while the film plays that call the same hooks a tap does.
    const filmPlays = () => html.dataset.stage === 'pending' || html.dataset.stage === 'ready';
    const slotOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>('[data-hub-slot][role="button"]') : null);
    const onClick = (e: MouseEvent) => {
      // The plaza's "↑": back to the start of the film, smoothly (at once with reduced motion).
      const top = e.target instanceof Element ? e.target.closest('[data-hub-top]') : null;
      if (top && filmPlays() && e.button === 0 && !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) {
        e.preventDefault();
        const film = document.querySelector<HTMLElement>('[data-film]');
        const y = film ? film.getBoundingClientRect().top + window.scrollY : 0;
        const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: y, behavior: calm ? 'instant' : 'smooth' });
        return;
      }
      const button = slotOf(e.target);
      // Only a plain primary click is the plaza's: ctrl, cmd, shift or alt keep the link's own (a new tab).
      if (!button || !filmPlays() || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      chooseSlot(Number(button.dataset.hubSlot));
    };
    const onKey = (e: KeyboardEvent) => {
      awake();
      // A button answers Space too (a link would not).
      const button = e.key === ' ' ? slotOf(e.target) : null;
      if (!button || !filmPlays()) return;
      e.preventDefault();
      chooseSlot(Number(button.dataset.hubSlot));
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
    filmState.ready = false;
    filmState.canvas = false;
    document.documentElement.dataset.stage = 'failed';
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
      {/* The night's first screen while the 3D loads: the shopfront draws itself where the shop will light up. */}
      <div className="film-loader" aria-hidden="true">
        <ShopWire signText={signText} />
      </div>
      <BuildHud strings={hud} />
      <div ref={cue} className="film-cue" aria-hidden="true">
        <span />
      </div>
      {/* `?fps`: the frame rate, draw calls and progress, for checking a phone (the scene fills it). */}
      <div data-film-fps className="film-fps" aria-hidden="true" />
      {running && (
        <div data-film-canvas aria-hidden="true" data-ready={status === 'ready'} className="film-canvas">
          <ErrorBoundary onError={onError}>
            <FilmScene tier={stage.tier} locale={locale} active={active && inView && !covered} onReady={onReady} onError={onError} />
          </ErrorBoundary>
        </div>
      )}
    </>
  );
}

'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { FILM_HEIGHT_VH, FIRST_CASE, beatAt, beatByAnchor, beatMid, type Beat } from '@/content/story';
import type { ProjectSlug } from '@/content/projects';
import type { Locale } from '@/i18n/routing';
import { SETTLE, afterInput, scrollKey, settleEase, settleMs, wantsSettle, type SettleInput } from './arrival';
import { connectInkCursor } from './inkCursor';
import { connectInkWords } from './inkWords';

import { connectPlazaHint } from './plazaHint';
import { viewH } from './viewH';
import { POND_SURFACED, connectPond, dropPond, onPond, openPond } from './pond';
import { detectTier } from './detectTier';
import { ErrorBoundary } from './ErrorBoundary';
import type { LiveTier } from './tier';
import { BuildHud, type HudStrings } from './BuildHud';
import { FILM_CUE, applyChrome, clearFilmModes, resetChrome } from './chrome';
import { EXPLORE_TAP, HOLD_MS, exploreHit, isExploreTap, isPageTarget, wasHeld } from './explore';
import { FLING_WINDOW, HUB, clampPan, flingVelocity, hubPanBounds, metresPerPx, panDrag, pickSlot, releaseGlide, type DragSample } from './hub';
import { chooseSlot, enhanceHubLinks } from './hubHooks';
import { applyHubOverlay, bindHubOverlay } from './hubOverlay';
import { bindHud } from './hud';
import { closedLiveSnapshot, forgetLiveScroll, liveSnapshot, openLive, subscribeLive } from './liveStore';
import { filmProgress, scrollForProgress } from './progress';
import { SHOP_PARAM, cleanShopUrl, connectShop, finishReturn, linkedShop, openLinkedShop, takePlazaPlace } from './shopStore';
import { SHOP_STORY, shopFrameAt } from './shopTimeline';
import { exposeFilmDebug, filmState, resetFilmState } from './state';
import { frameAt, layoutFor } from './timeline';

/** The film's grounds behind words (sRGB): the opening's dark wall and the ink world's washi. */
const INK_WALL = [30, 24, 20];
const INK_PAPER = [242, 233, 213];

const FilmScene = dynamic(() => import('./scene/FilmScene'), { ssr: false });

/**
 * Where the calm page (the static tier, a failed scene) opens: the place the visitor asked for, kept across the
 * switch from the film's tall wrapper to the calm sections (spec §2: no scroll intent lost). A selector or an
 * element; nothing (the top of the page) when it names nothing on the page.
 */
/** A location hash as the anchor it names (an undecodable one names none). */
function hashAnchor(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return '';
  }
}

/** The calm page shows (the static tier, or a film that failed): its links are the page's, never the film's. */
/** The longest the loader may hold the page (s): past it, the calm page. */
export const LOADER_MAX_S = 25;

const calm = () => document.documentElement.dataset.stage === 'static' || document.documentElement.dataset.stage === 'failed';

function landCalm(target: string | Element | null): void {
  let el: Element | null = null;
  try {
    el = typeof target === 'string' ? (target ? document.querySelector(target) : null) : target;
  } catch {
    el = null;
  }
  // The plaza is its stalls on the calm page (right after the opening there: Task 6d, item 13).
  if (el?.matches('[data-beat="hub"]')) el = document.querySelector('[data-calm-stalls]') ?? el;
  // The opening is the top of the page.
  if (!el || el.id === 'inicio') {
    window.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }
  el.scrollIntoView({ block: 'start', behavior: 'instant' });
}

/** What the visitor was looking at while the film played: the pond, a stall's story, or the beat under the scroll. */
function filmPlace(): Element | null {
  if (filmState.pond.open) return document.getElementById('estanque');
  const slug = filmState.shop.slug;
  if (slug) return document.querySelector(`[data-calm-stall="${CSS.escape(slug)}"]`);
  return document.getElementById(beatAt(filmState.p).anchor);
}

type Status = 'off' | 'loading' | 'ready' | 'failed';


/** Visible unless the page is known to be hidden (the server never is). */
const pageVisible = () => typeof document === 'undefined' || !document.hidden;

/**
 * The film (spec §6, §8i): a tall wrapper whose scroll drives one real-time 3D
 * scene fixed behind the page, the ink world, from the hanging scroll to the
 * plaza. The beat sections inside it carry the story's text for screen
 * readers, search and the static tier (spec §8d). On mount it picks the tier:
 * `static` (reduced motion, no WebGL) marks `<html data-stage="static">` and
 * the sections become a calm vertical page. Otherwise `pending`: the scene's
 * chunk loads at once, and its first picture is the hanging scroll, which
 * unrolls while the ink world loads (the loader). The world in sets `ready`;
 * an error sets `failed` (back to the calm page). Scroll sets the film's exact progress
 * (`filmState.target`); the scene damps toward it. A deep link to a beat
 * (`/#subida`) lands on that beat and snaps there, with no damping.
 */

export function Film({ hud, stories, children }: { locale: Locale; hud: HudStrings; stories?: ReactNode; children: ReactNode }) {
  const [stage, setStage] = useState<{ status: Status; tier: LiveTier }>({ status: 'off', tier: 'full' });
  const [active, setActive] = useState(pageVisible);
  /** E2E only (`window.__filmRemount`): a new key mounts the 3D scene anew, so a test can check its unmount. */
  const [sceneKey, setSceneKey] = useState(0);
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_E2E !== '1') return;
    window.__filmRemount = () => setSceneKey((k) => k + 1);
    return () => {
      delete window.__filmRemount;
    };
  }, []);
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
      delete html.dataset.stage;
    };
    if (tier === 'static') {
      html.dataset.stage = 'static';
      resetChrome();
      // The calm page has no stories: a link to one lands on its stall, among the plaza's; a link to a beat, on
      // its section (the browser's own jump came before the calm layout, on the film's wrapper).
      const stall = new URL(window.location.href).searchParams.get(SHOP_PARAM);
      cleanShopUrl();
      const anchor = hashAnchor(location.hash);
      landCalm(stall ? `[data-calm-stall="${CSS.escape(stall)}"]` : anchor ? `#${CSS.escape(anchor)}` : null);
      return teardown;
    }
    html.dataset.stage = 'pending';
    // Shop mode (shopStore.ts): its history entry, Esc and "← plaza".
    const disconnectShop = connectShop();
    // While the film plays, the plaza's links (the calm page's way) act as buttons that call its hooks.
    enhanceHubLinks(true);
    const start = () => {
      if (live.current) setStage((s) => (s.status === 'off' ? { status: 'loading', tier } : s));
    };
    // The film is the scene from its first picture (the hanging scroll is the loader), but its chunk starts
    // after the page's first paint, when the main thread is idle (at most 300 ms on): the HTML text stays the
    // LCP and its first paint never waits on the 3D. Until then the wall behind the scroll is CSS (.film-canvas).
    const idle =
      typeof window.requestIdleCallback === 'function'
        ? { kind: 'idle' as const, handle: window.requestIdleCallback(start, { timeout: 300 }) }
        : { kind: 'timeout' as const, handle: window.setTimeout(start, 50) };
    return () => {
      if (idle.kind === 'idle') window.cancelIdleCallback(idle.handle);
      else window.clearTimeout(idle.handle);
      disconnectShop();
      teardown();
    };
  }, []);

  // Scroll → the film's exact progress; deep links land on their beat and snap.
  useEffect(() => {
    const film = wrapper.current;
    if (!film) return;
    /**
     * The view the film's progress was last read at (Task 6d, item 3, final review 1.3): a resize or a rotation keeps
     * the progress, not the pixel. The film is RUN_VH viewport heights tall, so the same scroll is another frame at
     * another height: a phone turned landscape → portrait on the plaza fell back to p ≈ 0.46, mid-climb (and a pond
     * open there surfaced). WebKit has no scroll anchoring to save it.
     */
    // (a resize is a change of width or of the film's own height: never the phone's URL bar sliding, which only
    // changes innerHeight: Task 6d fix round 1, I1)
    let kept = { w: window.innerWidth, film: film.getBoundingClientRect().height, target: filmState.target };
    const read = () => {
      const vh = viewH();
      filmState.layout = layoutFor(window.innerWidth / Math.max(vh, 1));
      const rect0 = film.getBoundingClientRect();
      const resized = window.innerWidth !== kept.w || rect0.height !== kept.film;
      if (resized && !filmState.shop.slug && document.documentElement.dataset.live === undefined && !calm()) {
        const at = kept.target;
        kept = { w: window.innerWidth, film: rect0.height, target: at };
        const top = scrollForProgress(at, rect0.top + window.scrollY, rect0.height, vh);
        if (Math.abs(window.scrollY - top) > 0.5) window.scrollTo({ top, behavior: 'instant' });
        filmState.target = at;
        if (!filmState.ready) {
          filmState.p = at;
          frameAt(at, filmState.layout, filmState.frame);
        }
        return;
      }
      if (resized) kept = { w: window.innerWidth, film: rect0.height, target: kept.target };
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
      kept.target = filmState.target;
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
      const top = scrollForProgress(beatMid(beat), rect.top + window.scrollY, rect.height, viewH());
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
      const beat = beatByAnchor(hashAnchor(hash));
      if (!beat) return false;
      // Focus follows the jump to the beat's heading, so a keyboard visitor's next Tab continues there.
      film.querySelector<HTMLElement>(`#${beat.anchor} :is(h1, h2)`)?.focus({ preventScroll: true });
      // On the calm page (static, or a film that failed) the link is the page's own: the browser's jump to the
      // section stands, and nothing of the film's chrome (the pill's fade, the plaza's) is touched.
      if (calm()) return false;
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
      window.scrollTo({ top: scrollForProgress(q, rect.top + window.scrollY, rect.height, viewH()), behavior: 'instant' });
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

  // The arrival's settle (arrival.ts, Task 8 point 5): a stop just short of the plaza's completed arrival is carried
  // to the end of the journey by the film itself, calmly, and never against the visitor.
  useEffect(() => {
    const film = wrapper.current;
    const hub = beatByAnchor('plaza');
    if (!film || !hub) return;
    let lastY = window.scrollY;
    let dir = 0;
    let finger = false;
    // (a stop is the visitor's only after their own input: a wheel, a touch, a key. A jump, a deep link or any other
    // scroll the page makes itself never settles)
    let settled = true;
    let timer = 0;
    let frame = 0;
    /**
     * An input, or a change the page makes (arrival.ts afterInput): any settle under way stops at once; only the
     * visitor's own scrolling lets the next stop have its own (a click, Tab or Esc cancels it for good, until they
     * scroll again; a resize, a rotation or a jump never starts one: review 8, 3a and 3b).
     */
    const onInput = (kind: SettleInput) => {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      settled = afterInput(kind).settled;
      window.clearTimeout(timer);
    };
    const onWheel = () => onInput('scroll');
    const onKey = (e: KeyboardEvent) => onInput(scrollKey(e.key) ? 'scroll' : 'other');
    const onPointer = () => onInput('other');
    const onJump = () => onInput('page');
    // (a resize is a change of width or of the film's own height, as the scroll's restore has it: never the phone's URL
    // bar sliding, which only changes innerHeight and moves no scroll)
    let size = { w: window.innerWidth, film: film.getBoundingClientRect().height };
    const onResize = () => {
      const now = { w: window.innerWidth, film: film.getBoundingClientRect().height };
      if (now.w !== size.w || now.film !== size.film) onInput('page');
      size = now;
    };
    const free = () =>
      document.documentElement.dataset.stage === 'ready' && filmState.ready && !filmState.shop.slug && filmState.live === null && !filmState.pond.open && !filmState.frame.plaza;
    const check = () => {
      timer = 0;
      if (frame || !wantsSettle({ target: filmState.target, from: hub.from, dir, finger, settled, free: free() })) return;
      settled = true;
      const rect = film.getBoundingClientRect();
      const y0 = window.scrollY;
      const y1 = scrollForProgress(1, rect.top + window.scrollY, rect.height, viewH());
      const ms = settleMs(y1 - y0);
      const t0 = performance.now();
      const step = (now: number) => {
        const k = settleEase((now - t0) / ms);
        window.scrollTo({ top: y0 + (y1 - y0) * k, behavior: 'instant' });
        lastY = window.scrollY;
        frame = k < 1 ? requestAnimationFrame(step) : 0;
      };
      frame = requestAnimationFrame(step);
    };
    const onScroll = () => {
      // (the settle's own steps are not the visitor's)
      if (frame) return;
      const y = window.scrollY;
      if (y !== lastY) {
        dir = Math.sign(y - lastY);
        moved = true;
      }
      lastY = y;
      window.clearTimeout(timer);
      timer = window.setTimeout(check, SETTLE.pauseMs);
    };
    /** Whether the page has scrolled since the finger came down (a finger that never moved it was a tap). */
    let moved = false;
    const onTouchStart = () => {
      finger = true;
      moved = false;
      onInput('scroll');
    };
    const onTouchEnd = (e: TouchEvent) => {
      finger = e.touches.length > 0;
      // a tap (no scroll under the finger) is not a scroll of the visitor's: it cancels the settle for good, as a click
      if (!finger && !moved) onInput('other');
      window.clearTimeout(timer);
      timer = window.setTimeout(check, SETTLE.pauseMs);
    };
    const opts = { passive: true } as const;
    window.addEventListener('scroll', onScroll, opts);
    window.addEventListener('wheel', onWheel, opts);
    window.addEventListener('keydown', onKey, opts);
    window.addEventListener('pointerdown', onPointer, opts);
    window.addEventListener('touchstart', onTouchStart, opts);
    window.addEventListener('touchend', onTouchEnd, opts);
    window.addEventListener('touchcancel', onTouchEnd, opts);
    window.addEventListener('resize', onResize);
    window.addEventListener('hashchange', onJump);
    return () => {
      window.clearTimeout(timer);
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('hashchange', onJump);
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

  // Headings and key words brighten like wet ink near the cursor or a finger (spec §8h, inkWords.ts).
  useEffect(
    () =>
      connectInkWords({
        // What the film draws behind a word with no ground of its own: the scroll's dark wall, else the washi.
        backdrop: () => (!filmState.canvas ? null : filmState.onScroll ? INK_WALL : INK_PAPER),
      }),
    [],
  );
  // The visible ink cursor: the brush tip and the drying trail (inkCursor.ts).
  useEffect(() => connectInkCursor(), []);
  // The koi pond dive's history, Esc and close (pond.ts).
  useEffect(() => connectPond(), []);
  // The plaza's one-time touch hint (plazaHint.ts).
  useEffect(() => connectPlazaHint(), []);

  // The warm light follows the finger or the cursor (spec §6 beat 1).
  useEffect(() => {
    const pointer = filmState.pointer;
    const set = (x: number, y: number) => {
      pointer.x = (x / window.innerWidth) * 2 - 1;
      pointer.y = -(y / window.innerHeight) * 2 + 1;
      pointer.active = true;
    };
    const onPointer = (e: PointerEvent) => set(e.clientX, e.clientY);
    // A lifted finger, or a cursor gone from the window, leaves no ink behind (the strokes, the words).
    const onLeave = (e: PointerEvent) => {
      if (e.type === 'pointerout' && e.relatedTarget) return;
      if (e.type !== 'pointerout' && e.pointerType === 'mouse') return;
      pointer.active = false;
    };
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) set(t.clientX, t.clientY);
    };
    const opts = { passive: true } as const;
    window.addEventListener('pointermove', onPointer, opts);
    window.addEventListener('pointerdown', onPointer, opts);
    window.addEventListener('touchstart', onTouch, opts);
    window.addEventListener('touchmove', onTouch, opts);
    window.addEventListener('pointerup', onLeave, opts);
    window.addEventListener('pointercancel', onLeave, opts);
    window.addEventListener('pointerout', onLeave, opts);
    return () => {
      window.removeEventListener('pointerup', onLeave);
      window.removeEventListener('pointercancel', onLeave);
      window.removeEventListener('pointerout', onLeave);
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
    const onPlaza = () => html.dataset.stage === 'ready' && html.dataset.hub !== undefined && filmState.live === null && !filmState.pond.open;
    const view = () => ({ w: window.innerWidth, h: window.innerHeight });
    const bounds = () => hubPanBounds(HUB, view());
    const k = () => metresPerPx(filmState.layout, view());
    /** A drag step: grab the world, free in 2D, a rubber band past the edges (`raw` carries the drag's own position). */
    const drag = (raw: { x: number; z: number }, dx: number, dy: number) => {
      hub.panned = true;
      hub.fling = null;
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
    /** The drag's recent moves (its release velocity: the plaza glides on from it). */
    const samples: DragSample[] = [];
    /** A drag lets go: the plaza glides on with the velocity it had (Task 6c), or springs back inside its bounds. */
    const release = (upAt: number) => {
      hub.dragging = false;
      const v = flingVelocity(samples, upAt, k());
      samples.length = 0;
      const r = releaseGlide(hub.target, v, bounds());
      hub.target.x = r.target.x;
      hub.target.z = r.target.z;
      hub.fling = r.glide ? v : null;
    };
    const onDown = (e: PointerEvent) => {
      awake();
      press =
        onPlaza() && e.isPrimary && e.button === 0 && isPageTarget(e.target instanceof Element ? e.target : null)
          ? { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, t: e.timeStamp, scroll: window.scrollY, dragging: false, raw: { ...hub.target } }
          : null;
      // The finger does what the cursor does (spec §8h): the stall under it lights while it rests there.
      if (press && e.pointerType !== 'mouse') setHover(pickSlot({ x: e.clientX, y: e.clientY }, hub.quads));
    };
    const onMove = (e: PointerEvent) => {
      awake();
      if (press && press.id === e.pointerId) {
        if (!press.dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= EXPLORE_TAP.distance) {
          // (the plaza is live only at rest, the arrival complete: a finger's move during the sink never gets here)
          press.dragging = true;
          hub.dragging = true;
          samples.length = 0;
          html.dataset.hubDrag = '';
          setHover(-1);
        }
        // Always a free 2D pan (owner, round 2): it never scrolls the page. 1:1 under the finger (the scene draws the
        // target as it is while dragging).
        if (press.dragging) {
          press.raw = drag(press.raw, e.clientX - press.lastX, e.clientY - press.lastY);
          samples.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
          while (samples.length > 2 && e.timeStamp - samples[0].t > FLING_WINDOW * 2) samples.shift();
        }
        press.lastX = e.clientX;
        press.lastY = e.clientY;
        return;
      }
      if (e.pointerType !== 'mouse') return;
      const over = onPlaza() && isPageTarget(e.target instanceof Element ? e.target : null);
      setHover(over ? pickSlot({ x: e.clientX, y: e.clientY }, hub.quads) : -1);
      // the pond answers a hover with the pointer too (a tap there dives)
      if (hub.hover < 0) {
        const pond = over && onPond(e.clientX, e.clientY);
        hub.pond = pond || hub.pondFocus;
        if (pond) html.dataset.hubHover = '';
        else delete html.dataset.hubHover;
      } else hub.pond = hub.pondFocus;
    };
    const onUp = (e: PointerEvent) => {
      const p = press;
      press = null;
      if (e.pointerType !== 'mouse') setHover(-1);
      delete html.dataset.hubDrag;
      if (p?.dragging) release(e.timeStamp);
      if (!p || p.id !== e.pointerId || p.dragging || !onPlaza()) return;
      const tap = isExploreTap({ dx: e.clientX - p.x, dy: e.clientY - p.y, ms: e.timeStamp - p.t, scrolled: window.scrollY - p.scroll });
      if (!tap) return;
      const i = pickSlot({ x: e.clientX, y: e.clientY }, hub.quads);
      if (i >= 0) chooseSlot(i);
      // the pond: a tap dives into it (Task 5b)
      else if (onPond(e.clientX, e.clientY)) openPond();
    };
    const onCancel = (e: Event) => {
      if (e instanceof PointerEvent && e.pointerType !== 'mouse') setHover(-1);
      if (press?.dragging) {
        // (a cancelled drag never flings)
        samples.length = 0;
        release(0);
      }
      press = null;
      delete html.dataset.hubDrag;
    };
    const LINE = 16;
    const onWheel = (e: WheelEvent) => {
      awake();
      // Under the pond only its panel scrolls: a wheel anywhere else is the page's, and the page stays put.
      if (filmState.pond.open) {
        if (!(e.target instanceof Element && e.target.closest('[data-pond-panel]'))) e.preventDefault();
        return;
      }
      // A pinch on a trackpad arrives as ctrl+wheel: it zooms the page, never the plaza. Before the plaza is live (the
      // arrival complete) the wheel is the page's: it drives the sink.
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
      // The page scrolled: the camera moved under a still pointer, so what it hovered has gone from under it (the
      // next move picks again: re-review 6a-2, R-A3).
      setHover(-1);
      if (hub.pond && !hub.pondFocus) {
        hub.pond = false;
        delete html.dataset.hubHover;
      }
    };
    // The keyboard's list: links on the calm page, buttons (role) while the film plays that call the same hooks a tap does.
    const filmPlays = () => html.dataset.stage === 'pending' || html.dataset.stage === 'ready';
    const slotOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>('[data-hub-slot][role="button"]') : null);
    /**
     * Back to the start of the film, the focus on its first heading. Not a rewind of the whole film at warp speed (a
     * smooth scroll of ~6000 px replayed the descent, the cut and the climb backwards in about a second: Task 6c,
     * motion audit 12): a quick veil in the scroll wall's colour (180 ms), the jump under it, then the veil lifts
     * (320 ms) on the hanging scroll. At once with reduced motion.
     */
    let rewinding = false;
    const toStart = () => {
      const film = document.querySelector<HTMLElement>('[data-film]');
      const y = film ? film.getBoundingClientRect().top + window.scrollY : 0;
      const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      const jumpTo = () => {
        window.scrollTo({ top: y, behavior: 'instant' });
        filmState.target = filmState.p = 0;
        filmState.snap = true;
        // The focus goes with it, never lost on the body, so the next Tab starts there.
        film?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
      };
      if (calm || typeof document.body.animate !== 'function') {
        jumpTo();
        return;
      }
      if (rewinding) return;
      rewinding = true;
      const veil = document.createElement('div');
      veil.className = 'film-rewind';
      veil.setAttribute('aria-hidden', 'true');
      veil.dataset.filmRewind = '';
      document.body.append(veil);
      const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
      const lift = () => {
        rewinding = false;
        veil.remove();
      };
      veil
        .animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: ease, fill: 'forwards' })
        .finished.then(() => {
          jumpTo();
          // (two frames: the scene has drawn the start under it)
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: ease, fill: 'forwards' }).finished.then(lift, lift);
            }),
          );
        }, lift);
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
    // Keyboard focus in the pond's bio, the contact block or the footer (shown when focused) takes the page off the plaza:
    // its overlay and bar step aside, so nothing covers the field being filled in.
    // (Not while the pond is open or still surfacing: its panel is the page then, and a focus there must not leave the
    // plaza's chrome stepped aside once it has surfaced: re-review 6a-2, I-1.)
    const away = () => {
      const pond = filmState.pond.open || html.dataset.pond !== undefined;
      const off = filmPlays() && !pond && document.activeElement instanceof Element && document.activeElement.closest('.film-after, .pond-about, [data-site-footer]') !== null;
      if (filmState.away === off) return;
      filmState.away = off;
      applyChrome(filmState.frame);
      applyHubOverlay(filmState.frame.hub);
    };
    const onFocusOut = () => requestAnimationFrame(away);
    // Task 5e: the keyboard's focus on a stall's key wakes that stall (and rings it); on the pond's, the pond
    const onKeyFocus = (e: FocusEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      const slot = el?.closest<HTMLElement>('[data-hub-slot]');
      hub.focus = slot ? Number(slot.dataset.hubSlot) : -1;
      hub.pondFocus = el?.closest('[data-pond-key]') !== null && el !== null;
      hub.pond = hub.pondFocus;
    };
    const onKeyBlur = (e: FocusEvent) => {
      const next = e.relatedTarget instanceof Element ? e.relatedTarget : null;
      if (!next?.closest('[data-hub-slot], [data-pond-key]')) {
        hub.focus = -1;
        hub.pondFocus = hub.pond = false;
      }
    };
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
    window.addEventListener(POND_SURFACED, away);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('focusin', onKeyFocus);
    document.addEventListener('focusout', onKeyBlur);
    return () => {
      document.removeEventListener('focusin', onKeyFocus);
      window.removeEventListener(POND_SURFACED, away);
      document.removeEventListener('focusout', onKeyBlur);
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
    // The display face sets nothing the first paint shows (globals.css): fetched now, the film in, before a dive or
    // the end of the page needs it.
    const display = getComputedStyle(document.documentElement).getPropertyValue('--ff-display').trim();
    if (display) document.fonts?.load(`800 1em ${display}`).catch(() => undefined);
    setStage((s) => (s.status === 'loading' ? { ...s, status: 'ready' } : s));
  }, []);

  const onError = useCallback(() => {
    if (!live.current || document.documentElement.dataset.stage === 'failed') return;
    // Where the visitor was (read before anything closes): the calm page opens there.
    const place = filmPlace();
    // Out of the pond at once (no Back to wait for: it could restore the film's scroll over the landing).
    dropPond();
    // A story cannot play without the scene: back to the page (the story closes, the plaza's place restored).
    finishReturn();
    filmState.ready = false;
    filmState.canvas = false;
    document.documentElement.dataset.stage = 'failed';
    enhanceHubLinks(false);
    resetChrome();
    // Every mode the film set on <html> ends with it (a pond still surfacing, a gesture under way: Task 6d, 1).
    clearFilmModes();
    setStage((s) => ({ ...s, status: 'failed' }));
    // Once the scene is gone (its canvas unmounted, a dive surfaced) and the calm sections laid out; with the live
    // site open over it, once that closes (its own scroll restore is the film's, stale now: Task 6d, 15).
    if (!forgetLiveScroll(() => requestAnimationFrame(() => landCalm(place)))) requestAnimationFrame(() => landCalm(place));
  }, []);

  // The loader holds the page at the top (Task 6d, item 14), but never for ever: a world that never arrives (a stalled
  // asset, a dead connection) falls to the calm page after LOADER_MAX_S (Task 6d fix round 1, M4).
  useEffect(() => {
    if (document.documentElement.dataset.stage !== 'pending') return;
    const max = process.env.NEXT_PUBLIC_E2E === '1' && window.__filmLoaderMax ? window.__filmLoaderMax : LOADER_MAX_S;
    const timer = window.setTimeout(() => {
      if (document.documentElement.dataset.stage === 'pending') onError();
    }, max * 1000);
    return () => window.clearTimeout(timer);
  }, [onError]);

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
      <BuildHud strings={hud} />
      {/* The scroll cue (Task 6d, item 6, the owner's call): a brushed downward stroke under the hanging scroll, no
          words, breathing gently; gone at the first scroll (chrome.ts, frame.cue). */}
      <div ref={cue} className="film-cue" aria-hidden="true">
        <svg viewBox="0 0 40 56" width="40" height="56" focusable="false">
          <path d="M20.6 3.2c-.9 7.4-.4 16.8.3 26.1.3 4.1-.5 7.6-1.4 10.4" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
          <path d="M7.4 33.8c4.3 4.9 8.4 9.8 12.2 16.3 3.6-6.8 7.9-12.4 13-17.4" fill="none" stroke="currentColor" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      {/* `?fps`: the frame rate, draw calls and progress, for checking a phone (the scene fills it). */}
      <div data-film-fps className="film-fps" aria-hidden="true" />
      {running && (
        <div data-film-canvas aria-hidden="true" data-ready={status === 'ready'} className="film-canvas">
          <ErrorBoundary onError={onError}>
            <FilmScene key={sceneKey} tier={stage.tier} active={active && inView && !covered} onReady={onReady} onError={onError} />
          </ErrorBoundary>
        </div>
      )}
    </>
  );
}

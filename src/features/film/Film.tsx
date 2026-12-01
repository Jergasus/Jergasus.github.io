'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { BEATS, FILM_HEIGHT_VH, beatByAnchor, beatMid, type Beat } from '@/content/story';
import type { Locale } from '@/i18n/routing';
import { detectTier } from '@/features/stage/detectTier';
import { ErrorBoundary } from '@/features/stage/ErrorBoundary';
import { SignLoader } from '@/features/stage/SignLoader';
import { resetStageState } from '@/features/stage/state';
import type { LiveTier } from '@/features/stage/tier';
import { applyChrome, resetChrome } from './chrome';
import { closedLiveSnapshot, liveSnapshot, subscribeLive } from './liveStore';
import { PHONE_MAX_WIDTH } from './livePlacement';
import { filmProgress, scrollForProgress } from './progress';
import { exposeFilmDebug, filmState, resetFilmState } from './state';
import { frameAt, layoutFor } from './timeline';

const FilmScene = dynamic(() => import('./scene/FilmScene'), { ssr: false });

type Status = 'off' | 'loading' | 'ready' | 'failed';

const INTENT = ['pointerdown', 'touchstart', 'scroll', 'keydown', 'wheel'] as const;

/** Visible unless the page is known to be hidden (the server never is). */
const pageVisible = () => typeof document === 'undefined' || !document.hidden;

const ALIVE = BEATS.find((b) => b.id === 'alive')!;
/** The live site covers the whole screen on a phone (livePlacement): nothing of the film shows. */
const coversFilm = () => typeof window !== 'undefined' && window.innerWidth < PHONE_MAX_WIDTH;

/**
 * The film (spec §6): a tall wrapper whose scroll drives one 3D scene fixed
 * behind the page. The beat sections inside it carry the story's text for
 * screen readers, search and the static tier (spec §8d). On mount it picks
 * the tier: `static` (reduced motion, no WebGL) marks
 * `<html data-stage="static">` and the sections become a calm vertical page.
 * Otherwise `pending`: the localized sign loader shows, and the scene's chunk
 * loads on the first intent or once the page is idle after `load`. The
 * scene's first frame sets `ready`; an error sets `failed` (back to the calm
 * page). Scroll sets the film's exact progress (`filmState.target`); the
 * scene damps toward it. A deep link to a beat (`/#construccion`) lands on
 * the middle of that beat and snaps there, with no damping.
 */
export function Film({ locale, signText, children }: { locale: Locale; signText: string; children: ReactNode }) {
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
    filmState.chrome.caption = wrapper.current?.querySelector<HTMLElement>('[data-film-caption]') ?? null;
    const teardown = () => {
      live.current = false;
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
    // A keyboard visitor tabbing onto beat 4's caption (hidden elsewhere in the film) is taken to beat 4.
    const onFocusIn = (event: FocusEvent) => {
      const caption = filmState.chrome.caption;
      if (!caption || !(event.target instanceof Node) || !caption.contains(event.target)) return;
      const stage = document.documentElement.dataset.stage;
      if (stage === 'static' || stage === 'failed' || caption.hasAttribute('data-shown')) return;
      jump(ALIVE);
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
    resetChrome();
    setStage((s) => ({ ...s, status: 'failed' }));
  }, []);

  // The real site open full screen (a phone): the film rests until it closes.
  const liveSite = useSyncExternalStore(subscribeLive, liveSnapshot, closedLiveSnapshot);
  const covered = liveSite.phase === 'open' && coversFilm();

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
      {/* The night's first screen while the 3D loads: the localized sign, its letters striking one by one. */}
      <div className="film-loader" aria-hidden="true">
        <SignLoader text={signText} />
      </div>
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

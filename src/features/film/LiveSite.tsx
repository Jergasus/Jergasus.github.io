'use client';

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import type { ProjectSlug } from '@/content/projects';
import {
  closedLiveSnapshot,
  connectLive,
  leaveLive,
  liveFrameLoaded,
  liveSnapshot,
  openLive,
  requestClose,
  subscribeLive,
  takeOpener,
  takeOrigin,
} from './liveStore';
import { livePlacement, type Box, type Placement } from './livePlacement';
import { CLOSE, OPEN, SITE_EASE, ZOOM_EASE, filmZoom, siteIn, siteOut, zoomOrigin } from './liveTransition';
import { filmState } from './state';

/** One case's real site, resolved on the server (localized, real data only). */
export interface LiveItem {
  slug: ProjectSlug;
  name: string;
  liveUrl: string;
  /** The iframe's accessible title. */
  title: string;
  /** The localized case study path, or null when there is none. */
  caseHref: string | null;
}

export interface LiveStrings {
  close: string;
  loading: string;
  readCase: string;
  openTab: string;
  newTab: string;
}

/** The size each layout's site was captured at (scripts/capture-shots.ts): the iframe lays out at it on a wide view. */
const NATIVE = { mobile: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } } as const;

const sameBox = (a: Placement | null, b: Placement) =>
  a !== null && a.mode === b.mode && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

/** Where the site opens now: full screen on a phone, on the built page's screen rectangle while the film draws it. */
function measure(): Placement {
  const native = NATIVE[filmState.layout];
  const view = { width: window.innerWidth, height: window.innerHeight };
  const rect = filmState.pageRect;
  const drawn = document.documentElement.dataset.stage === 'ready' && rect.width > 0;
  const page: Box | null = drawn ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
  // A wide view without the film (static tier) shows the desktop site.
  return livePlacement(view, page, page ? native : NATIVE.desktop);
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Room above an aligned frame that its bar takes: a click there is not a click outside. */
const BAR_ROOM = 64;

/** Where the zoom heads when no tap says: the drawn page's centre, else the view's. */
function defaultOrigin(): { x: number; y: number } {
  const rect = filmState.pageRect;
  if (document.documentElement.dataset.stage === 'ready' && rect.width > 0) return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

/** Opens the case's real site (the keyboard path to beat 4's explorable page); the focus comes back here on close. */
export function LiveSiteButton({ slug, label, className }: { slug: ProjectSlug; label: string; className?: string }) {
  return (
    <button type="button" className={className} data-live-open={slug} onClick={(event) => openLive(slug, event.currentTarget)}>
      {label}
    </button>
  );
}

/**
 * The live site (spec §8d): the REAL client site in an iframe, loaded only
 * on the tap. The film zooms toward the tap and blurs out, and the site
 * arrives out of that blur (liveTransition.ts); closing is the reverse. On a
 * phone it takes the whole screen; on a wider view it sits exactly on the
 * built page, the site laid out at its captured size and scaled to it, so the
 * clip simply turns into
 * the real thing. A native modal `<dialog>`: the page behind is inert, focus
 * starts on Cerrar, Esc cancels. Cerrar, Esc and Back close it through the
 * store (history, scroll lock, a close that never leaves the portfolio), and
 * the focus goes back to whatever opened it. Its bar also keeps the other
 * ways on: the case study, and the site in a new tab.
 */
export function LiveSite({ items, strings }: { items: readonly LiveItem[]; strings: LiveStrings }) {
  const { slug, phase } = useSyncExternalStore(subscribeLive, liveSnapshot, closedLiveSnapshot);
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [loaded, setLoaded] = useState(false);
  /** Where the zoom heads (CSS px): the tap, else the page's centre. */
  const origin = useRef<{ x: number; y: number } | null>(null);
  /** A press that started on the dialog's own box (outside the site): only its click closes. */
  const pressedOutside = useRef(false);
  /** The transition (liveTransition.ts): the film's zoom, the site's arrival (once per open), the site's exit. */
  const motion = useRef<{
    zoom: Animation | null;
    film: HTMLElement | null;
    arrived: boolean;
    leaving: Animation | null;
    arrival: Animation | null;
    /** The film's zoom that is rewinding after a close. */
    rewinding: Animation | null;
    /** Counts the opens: a close's cleanup that outlives a reopen is stale and does nothing. */
    openId: number;
  }>({
    zoom: null,
    film: null,
    arrived: false,
    leaving: null,
    arrival: null,
    rewinding: null,
    openId: 0,
  });
  /** The case on screen: it stays through the exit (the slug is already null once the close is done). */
  const [shown, setShown] = useState<ProjectSlug | null>(slug);
  if (slug && slug !== shown) setShown(slug);

  useEffect(() => connectLive(), []);

  // Open: place it, then follow the page while it stays open (a resize, a rotated phone). Its box stays
  // while it leaves (the exit plays on it), and goes once the dialog has closed.
  const open = phase === 'open';
  useLayoutEffect(() => {
    if (!open) return;
    const at = takeOrigin() ?? defaultOrigin();
    origin.current = { x: Math.round(at.x), y: Math.round(at.y) };
    dialog.current?.setAttribute('data-origin', `${origin.current.x} ${origin.current.y}`);
    let raf = 0;
    let last: Placement | null = null;
    const follow = () => {
      const next = measure();
      if (!sameBox(last, next)) {
        last = next;
        setPlacement(() => next);
      }
      raf = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(raf);
  }, [open, slug]);

  // The film zooms toward the tap point and blurs out (its scene rests: a frozen frame, Film.tsx).
  useLayoutEffect(() => {
    if (!open) return;
    const m = motion.current;
    m.leaving?.cancel();
    m.leaving = null;
    m.arrived = false;
    m.openId++;
    // A close's rewind still running: this open takes over the film.
    m.rewinding?.cancel();
    m.rewinding = null;
    const film = document.querySelector<HTMLElement>('[data-film-canvas]');
    if (!film || reducedMotion() || document.documentElement.dataset.stage !== 'ready') return;
    m.film = film;
    film.style.transformOrigin = zoomOrigin(origin.current, { width: window.innerWidth, height: window.innerHeight });
    film.style.willChange = 'transform, filter';
    m.zoom?.cancel();
    m.zoom = film.animate(filmZoom(), { duration: OPEN.total, easing: ZOOM_EASE, fill: 'forwards' });
  }, [open, slug]);

  const placed = placement !== null;
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const m = motion.current;
    if (open && slug) {
      if (!el.open) el.showModal();
      // Once placed (its first render has the bar): Cerrar takes the focus.
      if (placed) back.current?.focus();
      return;
    }
    // Closing (the history may still unwind behind it) or closed: the reverse, shorter. The site blurs
    // out while the film un-blurs and zooms back to exactly where it was.
    const focusOpener = () => {
      if (liveSnapshot().phase !== 'closed') return;
      // After the task: a Back traversal resets the focus once its popstate has run.
      const opener = takeOpener();
      if (opener) window.setTimeout(() => opener.focus({ preventScroll: true }), 0);
    };
    const done = () => {
      if (el.open) el.close();
      setPlacement(() => null);
      setLoaded(() => false);
      origin.current = null;
      el.removeAttribute('data-origin');
      focusOpener();
    };
    const zoom = m.zoom;
    if (zoom) {
      m.zoom = null;
      const film = m.film;
      const id = m.openId;
      const settle = () => {
        zoom.cancel();
        if (m.rewinding === zoom) m.rewinding = null;
        // A reopen since this close owns the film's origin and will-change now.
        if (id !== m.openId) return;
        if (film) {
          film.style.transformOrigin = '';
          film.style.willChange = '';
        }
      };
      if (reducedMotion()) settle();
      else {
        zoom.playbackRate = OPEN.total / CLOSE.total;
        zoom.reverse();
        m.rewinding = zoom;
        zoom.finished.then(settle, settle);
      }
    }
    if (!el.open) {
      focusOpener();
      return;
    }
    const box = frame.current;
    if (!box || reducedMotion() || m.leaving) {
      if (!m.leaving) done();
      return;
    }
    box.style.willChange = 'transform, filter, opacity';
    // From wherever the site is now: an Esc before its arrival has begun (or while it runs) never flashes it sharp.
    const now = getComputedStyle(box);
    const from = { opacity: now.opacity, filter: now.filter, transform: now.transform };
    m.arrival?.cancel();
    m.arrival = null;
    const leaving = box.animate(siteOut(from), { duration: CLOSE.site, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
    m.leaving = leaving;
    // On the clock, not on the animation's frames: a busy page never keeps the site on screen longer.
    window.setTimeout(() => {
      if (m.leaving !== leaving) return;
      m.leaving = null;
      box.style.willChange = '';
      done();
    }, CLOSE.site);
  }, [open, phase, slug, placed]);

  // The site arrives out of the film's blur, sharp at the end: once per open (never again on a resize).
  const mode = placement?.mode ?? null;
  useLayoutEffect(() => {
    const box = frame.current;
    const m = motion.current;
    if (!open || !mode || !box || m.arrived) return;
    m.arrived = true;
    if (reducedMotion()) return;
    box.style.willChange = 'transform, filter, opacity';
    const arrival = box.animate(siteIn(), { duration: OPEN.site, delay: OPEN.siteDelay, easing: SITE_EASE, fill: 'backwards' });
    m.arrival = arrival;
    arrival.finished.then(
      () => {
        box.style.willChange = '';
      },
      () => undefined,
    );
  }, [open, mode]);

  const item = items.find((i) => i.slug === (slug ?? shown)) ?? null;
  const style: CSSProperties | undefined =
    placement && placement.mode !== 'full'
      ? ({
          '--live-x': `${placement.x}px`,
          '--live-y': `${placement.y}px`,
          '--live-w': `${placement.width}px`,
          '--live-h': `${placement.height}px`,
          '--live-scale': placement.scale,
          '--live-native-w': `${placement.layout.width}px`,
          '--live-native-h': `${placement.layout.height}px`,
          '--bar-x': `${placement.bar.x}px`,
          '--bar-w': `${placement.bar.width}px`,
        } as CSSProperties)
      : undefined;

  return (
    <>
      <dialog
        ref={dialog}
        data-live-site
        data-mode={mode ?? undefined}
        className="live"
        aria-label={item?.name}
        onCancel={(event) => {
          event.preventDefault();
          requestClose();
        }}
        onClose={() => {
          // A second Esc can close the dialog natively (its cancel is no longer cancelable): same guarded path.
          requestClose();
        }}
        onPointerDown={(event) => {
          pressedOutside.current = event.target === event.currentTarget;
        }}
        onClick={(event) => {
          // The dialog box is the whole view: a click on it, not on the site or the bar, is a click outside.
          // Only when the press began there too (the tap that opened it can end with a click on the dialog),
          // and only outside the site's box and its bar.
          const outside = pressedOutside.current;
          pressedOutside.current = false;
          if (!outside || event.target !== event.currentTarget) return;
          const box = frame.current?.getBoundingClientRect();
          const inside = box && event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top - BAR_ROOM && event.clientY <= box.bottom;
          if (!inside) requestClose();
        }}
      >
        {item && placement && (
          <div ref={frame} className="live__frame" style={style}>
            <div className="live__bar">
              <button ref={back} type="button" className="live__close" data-brackets="" onClick={requestClose}>
                <span aria-hidden="true">✕</span> {strings.close}
              </button>
              <span className="live__name">{item.name}</span>
              <span className="live__loading" aria-live="polite">
                {loaded ? '' : strings.loading}
              </span>
              <span className="live__links">
                {item.caseHref && (
                  <a
                    className="live__link"
                    href={item.caseHref}
                    onClick={(event) => {
                      // Leaving for the case study (not a new tab): clean up synchronously first.
                      if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) leaveLive();
                    }}
                  >
                    {strings.readCase}
                    <span className="sr-only"> {item.name}</span>
                  </a>
                )}
                <a className="live__link" href={item.liveUrl} target="_blank" rel="noopener noreferrer">
                  <span aria-hidden="true">↗</span>
                  <span className="live__link-text">{strings.openTab}</span>
                  <span className="sr-only">
                    {' '}
                    {item.name}, {strings.newTab}
                  </span>
                </a>
              </span>
            </div>
            <div className="live__screen" data-loaded={loaded || undefined}>
              <iframe
                className="live__site"
                src={item.liveUrl}
                title={item.title}
                loading="lazy"
                referrerPolicy="no-referrer"
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
                onLoad={() => {
                  setLoaded(() => true);
                  liveFrameLoaded();
                }}
              />
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}

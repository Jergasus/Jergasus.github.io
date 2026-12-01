'use client';

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import type { ProjectSlug } from '@/content/projects';
import {
  closedLiveSnapshot,
  connectLive,
  liveFrameLoaded,
  liveSnapshot,
  openLive,
  requestClose,
  subscribeLive,
  takeOpener,
  takeOrigin,
} from './liveStore';
import { livePanel, panelOrigin, type Panel } from './livePlacement';
import { CLOSE, OPEN, SITE_EASE, ZOOM_EASE, filmZoom, siteIn, siteOut, zoomOrigin } from './liveTransition';
import { filmState } from './state';

/** One case's real site, resolved on the server (localized, real data only). */
export interface LiveItem {
  slug: ProjectSlug;
  name: string;
  liveUrl: string;
  /** The iframe's accessible title. */
  title: string;
}

export interface LiveStrings {
  close: string;
  loading: string;
  openTab: string;
}

const sameBox = (a: Panel | null, b: Panel) =>
  a !== null && a.mode === b.mode && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

/** Where the site opens now: the whole screen on a phone, a near full screen panel on a wider view. */
const measure = (): Panel => livePanel({ width: window.innerWidth, height: window.innerHeight });

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the zoom heads when no tap says: the drawn page's centre, else the view's. */
function defaultOrigin(): { x: number; y: number } {
  const rect = filmState.pageRect;
  if (document.documentElement.dataset.stage === 'ready' && rect.width > 0) return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

/** Opens the case's real site (the keyboard path to beat 4's explorable page); the focus comes back here on close. */
export function LiveSiteButton({ slug, label, className }: { slug: ProjectSlug; label: string; className?: string }) {
  return (
    <button
      type="button"
      className={className}
      data-live-open={slug}
      // A click (detail > 0) opens from its point, like a tap; Enter or Space (detail 0) is the keyboard's open.
      onClick={(event) => openLive(slug, event.currentTarget, event.detail > 0 ? { x: event.clientX, y: event.clientY } : null)}
    >
      {label}
    </button>
  );
}

/**
 * The live site (spec §8d; owner, 2026-12-01, Igloo style): the REAL client
 * site in an iframe, loaded only on the tap. The film zooms toward the tap and
 * blurs out, and the site's panel resolves out of that blur, growing from the
 * tap point to its full size (liveTransition.ts); closing is the reverse,
 * back onto the same p. On a phone it takes the whole screen (a compact bar
 * with Cerrar); on a wider view a near full screen panel (livePlacement.ts),
 * so the site lays out in its own responsive layout for that size. A native
 * modal `<dialog>`: the page behind is inert, focus starts on Cerrar, Esc
 * cancels. Cerrar, Esc and Back close it through the store (history, scroll
 * lock, a close that never leaves the portfolio), and the focus goes back to
 * whatever opened it. Its bar keeps one other way on, small: the site in a
 * new tab (no case study: the owner wants the work seen, not read about).
 */
export function LiveSite({ items, strings }: { items: readonly LiveItem[]; strings: LiveStrings }) {
  const { slug, phase } = useSyncExternalStore(subscribeLive, liveSnapshot, closedLiveSnapshot);
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [placement, setPlacement] = useState<Panel | null>(null);
  const [loaded, setLoaded] = useState(false);
  /** Where the zoom heads (CSS px): the tap, else the page's centre. */
  const origin = useRef<{ x: number; y: number } | null>(null);
  /** A press that started on the dialog's own box (outside the site): only its click closes. */
  const pressedOutside = useRef(false);
  /** Opened by a tap or a click: Cerrar takes the focus without a ring until a key is pressed. */
  const byPointer = useRef(false);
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
    const tapped = takeOrigin();
    byPointer.current = tapped !== null;
    const at = tapped ?? defaultOrigin();
    origin.current = { x: Math.round(at.x), y: Math.round(at.y) };
    dialog.current?.setAttribute('data-origin', `${origin.current.x} ${origin.current.y}`);
    dialog.current?.toggleAttribute('data-pointer', byPointer.current);
    let raf = 0;
    let last: Panel | null = null;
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
      // Once placed (its first render has the bar): Cerrar takes the focus. After a tap or a click its ring
      // stays off (it would otherwise follow the last input: an earlier Esc or arrow key showed it, a tap not);
      // the keyboard's open shows it.
      if (placed) back.current?.focus({ focusVisible: !byPointer.current } as FocusOptions);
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
    // The panel grows out of the tap point (and shrinks back into it on close).
    box.style.transformOrigin = panelOrigin(origin.current, measure());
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

  // A resize while open: the panel's rect moves, and the point it grows from (and shrinks back into) with it.
  useLayoutEffect(() => {
    const box = frame.current;
    if (!open || !placement || !box || !motion.current.arrived) return;
    box.style.transformOrigin = panelOrigin(origin.current, placement);
  }, [open, placement]);

  const item = items.find((i) => i.slug === (slug ?? shown)) ?? null;
  const style: CSSProperties | undefined =
    placement && placement.mode !== 'full'
      ? ({
          '--live-x': `${placement.x}px`,
          '--live-y': `${placement.y}px`,
          '--live-w': `${placement.width}px`,
          '--live-h': `${placement.height}px`,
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
        onClose={(event) => {
          // A second Esc can close the dialog natively (its cancel is no longer cancelable): same guarded path.
          // The event is queued: the close of a site the visitor already reopened (input runs first on a busy
          // page) finds the dialog open again, and must not close the new one.
          if (event.currentTarget.open) return;
          requestClose();
        }}
        onPointerDown={(event) => {
          pressedOutside.current = event.target === event.currentTarget;
        }}
        onKeyDown={(event) => {
          // A key pressed inside: the visitor is on the keyboard now, the focus ring may show.
          if (event.key !== 'Shift' && event.key !== 'Meta' && event.key !== 'Control' && event.key !== 'Alt') event.currentTarget.removeAttribute('data-pointer');
        }}
        onClick={(event) => {
          // The dialog box is the whole view: a click on it, not on the panel, is a click outside.
          // Only when the press began there too (the tap that opened it can end with a click on the dialog),
          // and only outside the panel.
          const outside = pressedOutside.current;
          pressedOutside.current = false;
          if (!outside || event.target !== event.currentTarget) return;
          const box = frame.current?.getBoundingClientRect();
          const inside = box && event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
          if (!inside) requestClose();
        }}
      >
        {item && placement && (
          <div ref={frame} className="live__frame" style={style}>
            <div className="live__bar">
              <span className="live__name">{item.name}</span>
              <span className="live__loading" aria-live="polite">
                {loaded ? '' : strings.loading}
              </span>
              {/* Icons only (owner, 2026-12-01): the same look in every state, the label for screen readers and the tooltip. */}
              <a className="live__icon live__icon--tab" href={item.liveUrl} target="_blank" rel="noopener noreferrer" aria-label={strings.openTab} title={strings.openTab}>
                <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M7 17 17 7M9 7h8v8" />
                </svg>
              </a>
              <button ref={back} type="button" className="live__icon live__close" aria-label={strings.close} title={strings.close} onClick={requestClose}>
                <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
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

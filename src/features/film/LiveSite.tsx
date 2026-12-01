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

/** The warm dissolve that opens the site (spec §8e, item 5), and the burst that closes it. */
const OPEN_MS = 720;
const BURST_MS = 320;
/** Room above an aligned frame that its bar takes (the dissolve must reach it too). */
const BAR_ROOM = 64;

/** Where the dissolve starts when no tap says: the drawn page's centre, else the view's. */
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
 * on the tap. On a phone it takes the whole screen (growing out of the built
 * page); on a wider view it sits exactly on the built page, the site laid
 * out at its captured size and scaled to it, so the clip simply turns into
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
  const burn = useRef<HTMLDivElement>(null);
  const burst = useRef<HTMLDivElement>(null);
  /** Where the dissolve grows from (CSS px): the tap, else the page's centre. */
  const origin = useRef<{ x: number; y: number } | null>(null);
  const [bursts, setBursts] = useState(0);
  /** The last box the site sat in: the close bursts from its centre. */
  const lastBox = useRef<Placement | null>(null);
  const wasOpen = useRef(false);
  /** A press that started on the dialog's own box (outside the site): only its click closes. */
  const pressedOutside = useRef(false);

  useEffect(() => connectLive(), []);

  // Open: place it, then follow the page while it stays open (a resize, a rotated phone).
  useLayoutEffect(() => {
    if (phase !== 'open') return;
    const at = takeOrigin() ?? defaultOrigin();
    origin.current = { x: Math.round(at.x), y: Math.round(at.y) };
    const host = dialog.current;
    host?.setAttribute('data-origin', `${origin.current.x} ${origin.current.y}`);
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
    return () => {
      cancelAnimationFrame(raf);
      setPlacement(() => null);
      setLoaded(() => false);
      origin.current = null;
      host?.removeAttribute('data-origin');
    };
  }, [phase, slug]);

  const placed = placement !== null;
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (phase === 'open' && slug) {
      if (!el.open) el.showModal();
      // Once placed (its first render has the bar): Cerrar takes the focus.
      if (placed) back.current?.focus();
    } else if (phase === 'closed') {
      if (el.open) el.close();
      // A short warm burst back into the film, from where the site was.
      const box = lastBox.current;
      const fx = burst.current;
      if (wasOpen.current && box && fx && !reducedMotion()) {
        setBursts((n) => n + 1);
        const size = Math.max(box.width, box.height);
        fx.style.left = `${box.x + box.width / 2}px`;
        fx.style.top = `${box.y + box.height / 2}px`;
        fx.style.width = fx.style.height = `${size}px`;
        fx.animate(
          [
            { opacity: 0, transform: 'translate(-50%, -50%) scale(0.55)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(0.95)', offset: 0.3 },
            { opacity: 0, transform: 'translate(-50%, -50%) scale(1.5)' },
          ],
          { duration: BURST_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
      wasOpen.current = false;
      // After the task: a Back traversal resets the focus once its popstate has run.
      const opener = takeOpener();
      if (opener) window.setTimeout(() => opener.focus({ preventScroll: true }), 0);
    }
  }, [phase, slug, placed]);

  useEffect(() => {
    if (placement) {
      lastBox.current = placement;
      wasOpen.current = true;
    }
  }, [placement]);

  // The open (spec §8e, item 5): a circle grows from the tap point over the site, its edge a ring of
  // warm, noisy light (.live__burn), the site warming in under it. Reduced motion: at once.
  const mode = placement?.mode ?? null;
  useLayoutEffect(() => {
    const el = frame.current;
    const ring = burn.current;
    const from = origin.current;
    if (!mode || !el || !from || reducedMotion()) return;
    const box = el.getBoundingClientRect();
    const ox = from.x - box.left;
    const oy = from.y - box.top;
    const top = mode === 'aligned' ? -BAR_ROOM : 0;
    let reach = 0;
    for (const [x, y] of [
      [0, top],
      [box.width, top],
      [0, box.height],
      [box.width, box.height],
    ])
      reach = Math.max(reach, Math.hypot(x - ox, y - oy));
    reach = Math.ceil(reach + 4);
    const at = `at ${ox}px ${oy}px`;
    const timing = { duration: OPEN_MS, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' } as const;
    const animations = [el.animate([{ clipPath: `circle(0px ${at})` }, { clipPath: `circle(${reach}px ${at})` }], timing)];
    if (ring) {
      // It grows in size (not scale), so its band and its noisy grain keep their width all the way out.
      ring.style.left = `${from.x}px`;
      ring.style.top = `${from.y}px`;
      const size = (r: number) => `${Math.round(2 * r)}px`;
      animations.push(
        ring.animate(
          [
            { width: '0px', height: '0px', opacity: 1 },
            { width: size(reach * 0.75), height: size(reach * 0.75), opacity: 1, offset: 0.75 },
            { width: size(reach), height: size(reach), opacity: 0 },
          ],
          timing,
        ),
      );
    }
    return () => animations.forEach((a) => a.cancel());
  }, [mode]);

  const item = items.find((i) => i.slug === slug) ?? null;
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
          // Only when the press began there too (the tap that opened it ends with a click on the dialog),
          // and only outside the site's box: while the dissolve grows, the clipped site lets clicks through.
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
        {item && placement && <div ref={burn} className="live__burn" aria-hidden="true" />}
      </dialog>
      {/* The close's warm burst back into the film (outside the dialog: it plays once the dialog has closed). */}
      <div ref={burst} data-live-burst data-bursts={bursts} className="live-burst" aria-hidden="true" />
    </>
  );
}

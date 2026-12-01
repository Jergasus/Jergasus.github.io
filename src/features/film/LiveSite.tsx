'use client';

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import type { ProjectSlug } from '@/content/projects';
import { closedLiveSnapshot, connectLive, liveSnapshot, openLive, requestClose, subscribeLive, takeOpener } from './liveStore';
import { livePlacement, type Box, type Placement } from './livePlacement';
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
  back: string;
  loading: string;
}

/** The size each layout's site was captured at (scripts/capture-shots.ts): the iframe lays out at it on a wide view. */
const NATIVE = { mobile: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } } as const;

const sameBox = (a: Placement | null, b: Placement) =>
  a !== null && a.mode === b.mode && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

/** Where the site opens now: full screen on a phone, on the built page's screen rectangle while the film draws it. */
function measure(): { placement: Placement; native: { width: number; height: number } } {
  const native = NATIVE[filmState.layout];
  const view = { width: window.innerWidth, height: window.innerHeight };
  const rect = filmState.pageRect;
  const drawn = document.documentElement.dataset.stage === 'ready' && rect.width > 0;
  const page: Box | null = drawn ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
  // A wide view without the film (static tier) shows the desktop site.
  const size = page ? native : NATIVE.desktop;
  return { placement: livePlacement(view, page, size), native: size };
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** "Entrar y probarla": opens the case's real site; the focus comes back here on close. */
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
 * starts on Volver, Esc cancels. Volver, Esc and Back close it through the
 * store (history, scroll lock, idempotent close), and the focus goes back to
 * the button that opened it.
 */
export function LiveSite({ items, strings }: { items: readonly LiveItem[]; strings: LiveStrings }) {
  const { slug, phase } = useSyncExternalStore(subscribeLive, liveSnapshot, closedLiveSnapshot);
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ placement: Placement; native: { width: number; height: number } } | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => connectLive(), []);

  // Open: place it, then follow the page while it stays open (a resize, a rotated phone).
  useLayoutEffect(() => {
    if (phase !== 'open') return;
    let raf = 0;
    let last: Placement | null = null;
    const follow = () => {
      const next = measure();
      if (!sameBox(last, next.placement)) {
        last = next.placement;
        setAt(() => next);
      }
      raf = requestAnimationFrame(follow);
    };
    follow();
    return () => {
      cancelAnimationFrame(raf);
      setAt(() => null);
      setLoaded(() => false);
    };
  }, [phase, slug]);

  const placed = at !== null;
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (phase === 'open' && slug) {
      if (!el.open) el.showModal();
      // Once placed (its first render has the bar): Volver takes the focus.
      if (placed) back.current?.focus();
    } else if (phase === 'closed') {
      if (el.open) el.close();
      // After the task: a Back traversal resets the focus once its popstate has run.
      const opener = takeOpener();
      if (opener) window.setTimeout(() => opener.focus({ preventScroll: true }), 0);
    }
  }, [phase, slug, placed]);

  // A phone: the site grows out of the built page to the whole screen.
  const mode = at?.placement.mode ?? null;
  useLayoutEffect(() => {
    const el = frame.current;
    const rect = filmState.pageRect;
    if (mode !== 'full' || !el || reducedMotion() || document.documentElement.dataset.stage !== 'ready' || rect.width <= 0) return;
    const { innerWidth: w, innerHeight: h } = window;
    const from = `inset(${Math.max(rect.y, 0)}px ${Math.max(w - rect.x - rect.width, 0)}px ${Math.max(h - rect.y - rect.height, 0)}px ${Math.max(rect.x, 0)}px round 14px)`;
    el.animate([{ clipPath: from }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }], { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }, [mode]);

  const item = items.find((i) => i.slug === slug) ?? null;
  const placement = at?.placement;
  const style: CSSProperties | undefined =
    placement && placement.mode !== 'full'
      ? ({
          '--live-x': `${placement.x}px`,
          '--live-y': `${placement.y}px`,
          '--live-w': `${placement.width}px`,
          '--live-h': `${placement.height}px`,
          '--live-scale': placement.scale,
          '--live-native-w': `${at.native.width}px`,
          '--live-native-h': `${at.native.height}px`,
        } as CSSProperties)
      : undefined;

  return (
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
      onClick={(event) => {
        // The dialog box is the whole view: a click on it, not on the site or the bar, is a click outside.
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      {item && placement && (
        <div ref={frame} className="live__frame" style={style}>
          <div className="live__bar">
            <button ref={back} type="button" className="live__back" onClick={requestClose}>
              <span aria-hidden="true">←</span> {strings.back}
            </button>
            <span className="live__name">{item.name}</span>
            <span className="live__loading" aria-live="polite">
              {loaded ? '' : strings.loading}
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
              onLoad={() => setLoaded(() => true)}
            />
          </div>
        </div>
      )}
    </dialog>
  );
}

'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { StallId } from '@/content/stalls';
import {
  closedSnapshot,
  connectInspect,
  inspectSnapshot,
  leaveInspect,
  requestClose,
  subscribeInspect,
  takeOpener,
} from './inspectStore';

/** One inspectable stall, resolved on the server (localized, real data only). */
export interface InspectItem {
  id: StallId;
  numeral: string;
  name: string;
  media: 'clip' | 'still';
  /** The live site, or null when the project is not online. */
  liveUrl: string | null;
  /** The localized case study path, or null when there is none. */
  caseHref: string | null;
  /** Describes the clip or still for assistive tech. */
  alt: string;
}

export interface InspectStrings {
  close: string;
  visit: string;
  readCase: string;
  newTab: string;
}

const media = (id: StallId, ext: 'mp4' | 'webp') => `/street/screens/${id}.${ext}`;

const subscribeReducedMotion = (notify: () => void) => {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};
const readReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const serverReducedMotion = () => true;

/** The stall's clip: muted, looping, inline. Reduced motion leaves it on its poster with controls. */
function Clip({ item, still }: { item: InspectItem; still: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (!el || still) return;
    // The attribute too: iOS only autoplays a video it can see is muted.
    el.muted = true;
    el.setAttribute('muted', '');
    el.play().catch(() => {
      // Refused (power saving, no H.264): the poster stays and the controls can start it.
      el.controls = true;
    });
    return () => el.pause();
  }, [still]);
  return (
    <video
      ref={video}
      className="inspect__media"
      src={media(item.id, 'mp4')}
      poster={media(item.id, 'webp')}
      aria-label={item.alt}
      muted
      loop
      playsInline
      preload={still ? 'none' : 'auto'}
      controls={still}
    />
  );
}

/**
 * The inspect overlay (spec §8.3b): the stall's site large, framed like its
 * counter screen, with Visitar la web (live projects), Leer el caso and
 * Volver. A native modal `<dialog>`: focus stays inside, the page behind is
 * inert, Esc cancels. It opens once the camera has flown in (inspectStore).
 */
export function InspectDialog({ items, strings }: { items: readonly InspectItem[]; strings: InspectStrings }) {
  const { id, phase } = useSyncExternalStore(subscribeInspect, inspectSnapshot, closedSnapshot);
  const still = useSyncExternalStore(subscribeReducedMotion, readReducedMotion, serverReducedMotion);
  const dialog = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLButtonElement>(null);

  useEffect(() => connectInspect(), []);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (phase === 'open' && id) {
      if (!el.open) el.showModal();
      back.current?.focus();
    } else if (phase === 'closed') {
      if (el.open) el.close();
      // After the task: a Back traversal resets the focus once its popstate has run.
      const opener = takeOpener();
      if (opener) window.setTimeout(() => opener.focus({ preventScroll: true }), 0);
    }
  }, [phase, id]);

  const item = items.find((i) => i.id === id) ?? null;

  return (
    <dialog
      ref={dialog}
      className="inspect"
      aria-labelledby="inspect-title"
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onClose={() => {
        // A second Esc can close the dialog natively (its cancel is no longer cancelable): same guarded path.
        requestClose();
      }}
      onClick={(event) => {
        // The dialog box is the whole view: a click on it, not on the panel, is a click on the backdrop.
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      {item && (
        <div className="inspect__panel" data-media={item.media}>
          <div className="inspect__screen">
            {item.media === 'clip' ? (
              <Clip key={item.id} item={item} still={still} />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- static export: no image optimizer
              <img className="inspect__media" src={media(item.id, 'webp')} alt={item.alt} decoding="async" />
            )}
          </div>
          <div className="inspect__meta">
            <h2 id="inspect-title" className="inspect__title">
              <span aria-hidden="true" className="inspect__numeral kanji">
                {item.numeral}
              </span>
              {item.name}
            </h2>
            <div className="inspect__actions">
              {item.liveUrl && (
                <a className="btn btn-torii" href={item.liveUrl} target="_blank" rel="noopener noreferrer">
                  {strings.visit}
                  <span className="sr-only">
                    {' '}
                    {item.name}, {strings.newTab}
                  </span>
                </a>
              )}
              {item.caseHref && (
                <a
                  className="btn btn-outline"
                  href={item.caseHref}
                  onClick={(event) => {
                    // Leaving for the case study (not a new tab): clean up synchronously first.
                    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) leaveInspect();
                  }}
                >
                  {strings.readCase}
                  <span className="sr-only"> {item.name}</span>
                </a>
              )}
              <button ref={back} type="button" className="btn btn-outline" onClick={requestClose}>
                {strings.close}
              </button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}

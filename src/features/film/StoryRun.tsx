'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { ProjectSlug } from '@/content/projects';
import { LiveSiteButton } from './LiveSite';
import { filmState } from './state';

/** One stall's story, its copy translated on the server. */
export interface StoryCopy {
  slug: ProjectSlug;
  /** "Le Tigre Cakes, por dentro". */
  title: string;
  /** What the story shows (its build). */
  body: string;
  /** The stall's name, tiny, top left while the built site holds. */
  name: string;
  /** "Toca para explorar" / "Clic para explorar". */
  tap: string;
  click: string;
  /** The keyboard's way into the real site, and the case page (when there is one). */
  explore: string;
  readCase: { label: string; href: string } | null;
}

const never = () => () => {};
const onClient = () => true;
const onServer = () => false;

/**
 * The stall stories' sections (spec §8f/§8g, shopStore.ts), drawn in the browser once the page has hydrated
 * (task 6a fix round 1, the LCP lever "defer the stories"): a story only ever opens from the film, with JavaScript,
 * and its sections stay hidden until then, so they are no part of the first paint, of the server HTML or of the
 * hydration. Each: its heading (it takes the focus as the story opens) and its line, visually hidden like the
 * film's beats, and its explore cue (chrome.ts places it): the stall's name, "Toca para explorar", and for the
 * keyboard and screen readers the real site's button and the case link, visually hidden until focused.
 */
export function StoryRun({ stories }: { stories: readonly StoryCopy[] }) {
  const drawn = useSyncExternalStore(never, onClient, onServer);
  const ref = useRef<HTMLDivElement>(null);
  // The film's chrome finds each cue by its key (Film.tsx collects the page's at mount; these come after it).
  useEffect(() => {
    if (!drawn || !ref.current) return;
    const cues = Array.from(ref.current.querySelectorAll<HTMLElement>('[data-film-explore]'));
    for (const cue of cues) filmState.chrome.explore.set(cue.dataset.filmExplore!, cue);
    // A story a link opened before these were drawn (?tienda=): its heading takes the focus now, as enterShop gives it
    // (screen readers hear where they are; the keyboard's next Tab starts in the story), unless the focus moved on.
    const slug = filmState.shop.slug;
    const lost = !document.activeElement || document.activeElement === document.body;
    if (slug && lost) ref.current.querySelector<HTMLElement>(`[data-story="${CSS.escape(slug)}"] h2`)?.focus({ preventScroll: true });
    return () => {
      for (const cue of cues) if (filmState.chrome.explore.get(cue.dataset.filmExplore!) === cue) filmState.chrome.explore.delete(cue.dataset.filmExplore!);
    };
  }, [drawn]);
  if (!drawn) return null;
  return (
    <div ref={ref} style={{ display: 'contents' }}>
      {stories.map((s) => {
        const heading = `tienda-${s.slug}-heading`;
        return (
          // Shown while its story plays (shopStore.ts toggles it): one opened before these were drawn (a link to it)
          // is shown as they are.
          <section key={s.slug} data-story={s.slug} aria-labelledby={heading} className="shop-story__section" hidden={filmState.shop.slug !== s.slug}>
            <h2 id={heading} tabIndex={-1} className="beat__title beat__sr">
              {s.title}
            </h2>
            <p className="beat__body beat__sr">{s.body}</p>
            <div data-film-explore={s.slug} className="film-explore">
              {/* The section's h2 already says this to screen readers. */}
              <span className="film-explore__name" aria-hidden="true">
                {s.name}
              </span>
              <span className="film-explore__label" aria-hidden="true">
                <span className="film-explore__touch">{s.tap}</span>
                <span className="film-explore__mouse">{s.click}</span>
              </span>
              <div className="film-explore__keys">
                <LiveSiteButton slug={s.slug} label={s.explore} className="film-explore__key" />
                {s.readCase && (
                  <a className="film-explore__key" href={s.readCase.href}>
                    {s.readCase.label}
                    <span className="sr-only"> {s.name}</span>
                  </a>
                )}
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}

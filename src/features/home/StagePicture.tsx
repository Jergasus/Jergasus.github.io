'use client';

import { useSyncExternalStore } from 'react';
import type { SectionId } from '@/content/showcase';
import type { Locale } from '@/i18n/routing';

/** Beats whose neutral sign reads in the visitor's language, so the render exists per locale. */
const BY_LOCALE: ReadonlySet<SectionId> = new Set(['hero', 'opening', 'process', 'contact']);
/** The stills that also come in a portrait crop for phones. */
const PORTRAIT: ReadonlySet<SectionId> = new Set(['hero', 'le-tigre-cakes', 'contact']);
/** The files (scripts/render-stills.ts): the bare name is the large one, `-600` the small one. */
const LANDSCAPE_WIDTHS = [600, 1200] as const;
const PORTRAIT_WIDTHS = [600, 900] as const;

const subscribe = (notify: () => void) => {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-stage'] });
  return () => observer.disconnect();
};
const stageNow = () => document.documentElement.dataset.stage ?? '';
const stageOnServer = () => '';

function srcSet(base: string, ext: 'avif' | 'webp', widths: readonly [number, number]): string {
  const [small, large] = widths;
  return `${base}-600.${ext} ${small}w, ${base}.${ext} ${large}w`;
}

/**
 * The stage's still, drawn only when the page is known to need it: the stage
 * is `static` (reduced motion, no WebGL) or `failed`. The live tier never
 * mounts the `<picture>`, so it never downloads a byte of it (no LCP cost).
 * It is not in the server HTML: the tier is only known in the browser, and a
 * hidden `<img>` still downloads when eager.
 */
export function StagePicture({ id, alt, locale, priority }: { id: SectionId; alt: string; locale: Locale; priority: boolean }) {
  const stage = useSyncExternalStore(subscribe, stageNow, stageOnServer);
  if (stage !== 'static' && stage !== 'failed') return null;

  const name = BY_LOCALE.has(id) ? `${id}.${locale}` : id;
  const base = `/stage/stills/${name}`;
  const phone = `/stage/stills/${name}-m`;
  // Only the hero's still is the first thing a static visitor sees: eager and high priority there, and
  // only on the static tier (a failed stage came after the page had painted).
  const eager = priority && stage === 'static';
  return (
    <picture data-stage-still={id} className="stage-still">
      {PORTRAIT.has(id) && (
        <>
          <source type="image/avif" media="(max-width: 47.99rem)" srcSet={srcSet(phone, 'avif', PORTRAIT_WIDTHS)} sizes="100vw" />
          <source type="image/webp" media="(max-width: 47.99rem)" srcSet={srcSet(phone, 'webp', PORTRAIT_WIDTHS)} sizes="100vw" />
        </>
      )}
      <source type="image/avif" srcSet={srcSet(base, 'avif', LANDSCAPE_WIDTHS)} sizes="100vw" />
      <source type="image/webp" srcSet={srcSet(base, 'webp', LANDSCAPE_WIDTHS)} sizes="100vw" />
      <img
        src={`${base}.webp`}
        alt={alt}
        width={1600}
        height={1000}
        decoding="async"
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : 'auto'}
      />
    </picture>
  );
}

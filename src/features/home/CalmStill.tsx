'use client';

import { useSyncExternalStore } from 'react';
import { STILL_CROPS, STILLS_BASE, stillFile, stillSrcSet, type Still } from './stills';

const subscribe = (notify: () => void) => {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-stage'] });
  return () => observer.disconnect();
};
const stageNow = () => document.documentElement.dataset.stage ?? '';
const stageOnServer = () => '';

/**
 * Where a phone's crop takes over: a beat's, on a phone's width (its 3:5 crop in the page's column); the
 * opening's, on a view as tall as a phone's (the 6:13 crop fills it; a wider one gets the 16:10 crop, cropped).
 */
const PHONE = { beat: '(max-width: 47.99rem)', cover: '(max-aspect-ratio: 3/5)' } as const;

/**
 * One beat's still on the calm page (spec §2, §8i): drawn only when the page is the calm one, the stage
 * `static` (reduced motion, no WebGL) or `failed`. The film never mounts the `<picture>`, so it never
 * downloads a byte of it. Its box (`.calm-still`, globals.css) is in the server HTML with its aspect ratio
 * set, so the picture arriving shifts nothing.
 *
 * The opening (`cover`) fills the whole first screen, the scroll's wall behind the name: an image that covers
 * the viewport is never the page's largest paint, so the LCP stays the HTML text. It is the only eager one.
 */
export function CalmStill({ still, alt, sizes, cover = false }: { still: Still; alt: string; sizes: string; cover?: boolean }) {
  const stage = useSyncExternalStore(subscribe, stageNow, stageOnServer);
  if (stage !== 'static' && stage !== 'failed') return null;
  const { id, phone } = still;
  const tall = STILL_CROPS[phone].viewport;
  const wide = STILL_CROPS.wide.viewport;
  const phoneSizes = cover ? '100vw' : 'calc(100vw - 2.5rem)';
  const media = cover ? PHONE.cover : PHONE.beat;
  return (
    <picture data-calm-still={id}>
      <source type="image/avif" media={media} srcSet={stillSrcSet(id, phone, 'avif')} sizes={phoneSizes} width={tall.width} height={tall.height} />
      <source type="image/webp" media={media} srcSet={stillSrcSet(id, phone, 'webp')} sizes={phoneSizes} width={tall.width} height={tall.height} />
      <source type="image/avif" srcSet={stillSrcSet(id, 'wide', 'avif')} sizes={sizes} />
      <source type="image/webp" srcSet={stillSrcSet(id, 'wide', 'webp')} sizes={sizes} />
      <img
        src={`${STILLS_BASE}/${stillFile(id, 'wide', 1600, 'webp')}`}
        alt={alt}
        width={wide.width}
        height={wide.height}
        decoding="async"
        loading={cover ? 'eager' : 'lazy'}
      />
    </picture>
  );
}

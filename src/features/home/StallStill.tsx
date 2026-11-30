import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { StopId } from '@/content/stalls';

const stillPath = (stop: StopId, ext: 'avif' | 'webp') => `/street/stills/${stop}.${ext}`;

const hasStill = (stop: StopId) =>
  (['avif', 'webp'] as const).every((ext) =>
    existsSync(join(process.cwd(), 'public', stillPath(stop, ext))),
  );

/**
 * The illustrated still of a stop, for the static tier (spec §8.6). CSS shows
 * it only under html[data-street="static"|"failed"]. The stills arrive with
 * Task 11; until a stop has both files this renders nothing, so no page ever
 * points at a missing image. Checked at build time (server component).
 */
export function StallStill({ stop }: { stop: StopId }) {
  if (!hasStill(stop)) return null;
  return (
    <picture data-street-still className="pointer-events-none absolute inset-0 -z-10">
      <source type="image/avif" srcSet={stillPath(stop, 'avif')} />
      <img
        src={stillPath(stop, 'webp')}
        alt=""
        loading="lazy"
        decoding="async"
        className="h-full w-full object-cover"
      />
    </picture>
  );
}

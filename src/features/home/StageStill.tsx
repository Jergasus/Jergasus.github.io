import type { SectionId } from '@/content/showcase';

/** The stills that also come in a portrait crop for phones. */
const PORTRAIT: ReadonlySet<SectionId> = new Set(['hero', 'le-tigre-cakes', 'contact']);

/**
 * The shop as a still: an approved render standing in for the 3D stage while
 * it is not running (`html[data-stage="static"|"failed"]`; globals.css shows
 * it only then). It sits where the shop will stand and melts into the
 * section's colour at the edges. Decorative: every fact it shows is also in
 * the section's text. Task 8 swaps the files for the final per-beat renders.
 */
export function StageStill({ id, priority = false }: { id: SectionId; priority?: boolean }) {
  const base = `/stage/stills/${id}`;
  return (
    <picture data-stage-still={id} className="stage-still">
      {PORTRAIT.has(id) && <source media="(max-width: 47.99rem)" srcSet={`${base}-m.webp`} width={900} height={1600} />}
      <img
        src={`${base}.webp`}
        alt=""
        width={1600}
        height={1000}
        decoding="async"
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
      />
    </picture>
  );
}

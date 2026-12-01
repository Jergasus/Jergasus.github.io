import type { ProjectSlug } from '@/content/projects';
import { FEATURED } from '@/content/story';

/*
 * The night street of beat 5 (spec §6): the camera comes out of the first
 * featured shop's window, glides past a few anonymous shops and dives into
 * the second featured shop's. The featured shops are the shop kit
 * (public/shop), dressed from their project data; the others are the street
 * kit's variants (public/street, art/blender/build_street.py), closed for the
 * night, their signs blank (no client, no copy). Pure numbers: the timeline
 * frames the camera with them, the scene places the meshes.
 */

export type StreetVariant = 'a' | 'b' | 'c' | 'd';

/** Each variant's frontage (m): build_street.py VARIANTS (the GLB's extras.width, checked by assets.test.ts). */
export const VARIANT_WIDTH: Record<StreetVariant, number> = { a: 3.6, b: 4.8, c: 3.6, d: 2.4 };
/** The street kit's pavement tile (m). */
export const TILE = 1.2;
/** The shop kit's plinth runs 5.12 m wide (SHOP_CONTRACT.md). */
export const SHOP_HALF = 2.56;

export type StreetSlot =
  | { kind: 'featured'; slug: ProjectSlug; x: number; width: number }
  | { kind: 'variant'; variant: StreetVariant; x: number; width: number };

/** Left to right: two shops, the first featured case, two more, the second featured case, two more. */
const ROW: readonly (StreetVariant | 0 | 1)[] = ['d', 'c', 0, 'a', 'b', 1, 'c', 'a'];

/** The segment for an order of featured cases: the first stands at x = 0 (the night shop's place). */
export function streetSegment(featured: readonly ProjectSlug[]): StreetSlot[] {
  const widths = ROW.map((v) => (typeof v === 'number' ? 2 * SHOP_HALF : VARIANT_WIDTH[v]));
  const first = ROW.indexOf(0);
  // The first featured shop's left edge sits at -SHOP_HALF; everything else follows edge to edge.
  let left = -SHOP_HALF - widths.slice(0, first).reduce((a, b) => a + b, 0);
  return ROW.map((v, i) => {
    const width = widths[i];
    const x = left + width / 2;
    left += width;
    return typeof v === 'number' ? { kind: 'featured', slug: featured[v], x, width } : { kind: 'variant', variant: v, x, width };
  });
}

export const STREET: readonly StreetSlot[] = streetSegment(FEATURED);

/** Where the second featured shop stands (its kit origin): beat 5 dives into its window. */
export const NEXT_SHOP_X: number = STREET.filter((s) => s.kind === 'featured')[1].x;

/** The pavement tiles' centres: under every anonymous shop (a featured one stands on its own plinth). */
export function pavementTiles(slots: readonly StreetSlot[]): number[] {
  const out: number[] = [];
  for (const s of slots) {
    if (s.kind !== 'variant') continue;
    const n = Math.round(s.width / TILE);
    for (let i = 0; i < n; i++) out.push(s.x - s.width / 2 + (i + 0.5) * TILE);
  }
  return out;
}

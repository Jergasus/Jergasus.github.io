/*
 * The ink world's files and their sizes as shipped (decoded bytes; written by scripts/ink-assets.mjs, checked
 * against public/film/ink by sizes.test.ts): the loader's progress is the share of these bytes in.
 */
export const INK_FILES = ['data.json', 'world.pk.glb', 'torii.pk.glb', 'noren.webp'] as const;
export type InkFile = (typeof INK_FILES)[number];

export const INK_SIZES: Record<InkFile, number> = {
  'data.json': 84044,
  'world.pk.glb': 633648,
  'torii.pk.glb': 24320,
  'noren.webp': 35562
};

const TOTAL = INK_FILES.reduce((sum, f) => sum + INK_SIZES[f], 0);

/** The share of the ink world's bytes in (0..1), from the bytes in per file (each counted up to its size). Pure. */
export function loadShare(loaded: Partial<Record<InkFile, number>>): number {
  let sum = 0;
  for (const f of INK_FILES) sum += Math.min(Math.max(loaded[f] ?? 0, 0), INK_SIZES[f]);
  return sum / TOTAL;
}

import type { Layout } from './timeline';

/*
 * What the real-time plaza loads, and when (spec §8g, Task 4c): first only
 * what the hand-off frame needs (the backdrop plate over its depth proxy, the
 * stalls, their baked maps and the pond's reflection, ≤ 1.5 MB on a phone);
 * the pan environment (the ground, the far views, the trees, the enclosure,
 * the props and the pond's basin) once the plaza has taken over. Files in
 * public/film/plaza (scripts/plaza-assets.mjs), per tier: the phone's maps
 * at half resolution.
 */

export const PLAZA_BASE = '/film/plaza';
/** The Basis transcoder, self-hosted (KTX2Loader's transcoder path). */
export const BASIS_PATH = `${PLAZA_BASE}/basis/`;

export type PlazaTier = 'phone' | 'desktop';
export const tierOf = (layout: Layout): PlazaTier => (layout === 'mobile' ? 'phone' : 'desktop');

/** What the hand-off frame needs, in load order. */
export function initialFiles(layout: Layout): string[] {
  const t = tierOf(layout);
  return ['plaza.json', `plate.${layout}.avif`, `depth.${layout}.bin`, 'stalls.glb', `atlas.${t}.ktx2`, `sheet.${t}.ktx2`, `pondenv.${t}.avif`];
}

/** The pan environment, given env.json's far views and impostor types. */
export function envFiles(layout: Layout, env: { far: { views: { k: number }[] }; impostors: { types: unknown[] } }): string[] {
  const t = tierOf(layout);
  const out = ['env.json', `ground.plaza.${t}.avif`, `ground.ring.${t}.avif`, 'ground.ring.bin', 'ring.glb', `ring.${t}.ktx2`, 'props.glb', `props.${t}.ktx2`, 'pond.glb', `pond.${t}.ktx2`];
  for (const v of env.far.views) out.push(`far.${v.k}.${t}.avif`, `far.${v.k}${t === 'phone' ? '.phone' : ''}.bin`);
  env.impostors.types.forEach((_, i) => out.push(`imp.${i}.${t}.ktx2`));
  return out;
}

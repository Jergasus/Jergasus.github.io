import { BufferAttribute, BufferGeometry, type Mesh } from 'three';
import type { V3 } from './path';

/**
 * A world-space float copy of a (possibly quantised) glTF mesh geometry, moved by `shift` (the plaza's coordinates).
 * world.ts builds the world with it; the tests read the shipped ground through it too.
 */
export function flat(mesh: Mesh, shift: V3 = [0, 0, 0]) {
  mesh.updateWorldMatrix(true, false);
  const g = new BufferGeometry();
  const src = mesh.geometry;
  for (const name of ['position', 'normal', 'uv']) {
    const a = src.attributes[name];
    if (!a) continue;
    const arr = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new BufferAttribute(arr, a.itemSize));
  }
  if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>));
  g.applyMatrix4(mesh.matrixWorld);
  g.translate(...shift);
  return g;
}

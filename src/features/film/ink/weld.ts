import { BufferAttribute, BufferGeometry } from 'three';

/**
 * A geometry's positions welded within `tolerance` (corners that round to the same grid cell become one,
 * as three's mergeVertices on the position alone rounds them), indexed, with smooth vertex normals: the
 * hulls' one skin with no gaps at hard edges. The same result as mergeVertices + computeVertexNormals, keyed
 * by numbers instead of a string per vertex (review 4d, I1: the world's slowest build step on a phone).
 */
export function weld(g: BufferGeometry, tolerance = 1e-4): BufferGeometry {
  const pos = g.attributes.position;
  const src = g.index;
  const count = src ? src.count : pos.count;
  const mult = 10 ** Math.log10(1 / tolerance);
  const add = tolerance * 0.5 * mult;
  const q = (v: number) => ~~(v * mult + add);
  // cell (x, y) → (z → the welded vertex)
  const cells = new Map<number, Map<number, number>>();
  const remap = new Int32Array(pos.count).fill(-1);
  const out: number[] = [];
  const index = new Uint32Array(count);
  for (let k = 0; k < count; k++) {
    const i = src ? src.getX(k) : k;
    let w = remap[i];
    if (w < 0) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const xy = q(x) * 4194304 + q(y);
      let col = cells.get(xy);
      if (!col) cells.set(xy, (col = new Map()));
      const qz = q(z);
      const found = col.get(qz);
      if (found === undefined) {
        w = out.length / 3;
        out.push(x, y, z);
        col.set(qz, w);
      } else w = found;
      remap[i] = w;
    }
    index[k] = w;
  }
  const h = new BufferGeometry();
  h.setAttribute('position', new BufferAttribute(new Float32Array(out), 3));
  h.setIndex(new BufferAttribute(index, 1));
  h.computeVertexNormals();
  return h;
}

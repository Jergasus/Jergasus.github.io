import { BoxGeometry, BufferGeometry, Float32BufferAttribute, TorusKnotGeometry } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import { weld } from './weld';

// The hulls' welded skin (review 4d, I1): what mergeVertices(position only) + computeVertexNormals gave, without
// its string-keyed hashing of every vertex (the slowest part of building the world on a phone).
const positionOnly = (g: BufferGeometry) => {
  const h = new BufferGeometry();
  h.setAttribute('position', g.attributes.position);
  if (g.index) h.setIndex(g.index);
  return h;
};
const reference = (g: BufferGeometry) => {
  const m = mergeVertices(positionOnly(g), 1e-3);
  m.computeVertexNormals();
  return m;
};

describe('weld', () => {
  for (const [name, g] of [
    ['an indexed box (hard edges: 24 vertices on 8 corners)', new BoxGeometry(1.3, 0.7, 2.1)],
    ['a torus knot', new TorusKnotGeometry(1, 0.3, 64, 12)],
    ['a non-indexed box', new BoxGeometry(1, 1, 1).toNonIndexed()],
  ] as const) {
    it(`welds as mergeVertices does: ${name}`, () => {
      const want = reference(g);
      const got = weld(g, 1e-3);
      expect(got.attributes.position.count).toBe(want.attributes.position.count);
      expect(got.index!.count).toBe(want.index!.count);
      // the same skin: every triangle's corners and every corner's normal (up to vertex order)
      const key = (geo: BufferGeometry, i: number) => {
        const p = geo.attributes.position, n = geo.attributes.normal;
        return [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join(',') + '|' + [n.getX(i), n.getY(i), n.getZ(i)].map((v) => v.toFixed(3)).join(',');
      };
      const corners = (geo: BufferGeometry) => Array.from({ length: geo.index!.count }, (_, k) => key(geo, geo.index!.getX(k))).sort();
      expect(corners(got)).toEqual(corners(want));
    });
  }

  it('merges corners closer than the tolerance and keeps the ones further apart', () => {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0.0002, 0, 0, 1, 0, 0.5, 0, 1, 0.5], 3));
    expect(weld(g, 1e-3).attributes.position.count).toBe(5);
  });
});

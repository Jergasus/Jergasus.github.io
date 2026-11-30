import { BoxGeometry, BufferAttribute, BufferGeometry, InstancedMesh, Mesh, MeshToonMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { splitMotion } from './kit';
import { computeOutlineNormals, withOutline } from './outline';
import { toonMaterial } from './toon';

describe('computeOutlineNormals', () => {
  it('gives every copy of a corner the same pushed direction, so the hull never cracks', () => {
    const box = new BoxGeometry(1, 1, 1);
    const normals = computeOutlineNormals(box);
    const pos = box.getAttribute('position');
    const byCorner = new Map<string, string>();
    for (let i = 0; i < pos.count; i++) {
      const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].join(',');
      const dir = [normals.getX(i), normals.getY(i), normals.getZ(i)].map((v) => v.toFixed(4)).join(',');
      if (byCorner.has(key)) expect(dir).toBe(byCorner.get(key));
      byCorner.set(key, dir);
      // A corner of a box pushes out along its diagonal.
      expect(Math.abs(normals.getX(i))).toBeCloseTo(1 / Math.sqrt(3), 4);
      expect(Math.sign(normals.getX(i))).toBe(Math.sign(pos.getX(i)));
    }
    expect(byCorner.size).toBe(8);
  });

  it('keeps a vertex normal where the averaged ones cancel (both faces of a sheet)', () => {
    const sheet = new BufferGeometry();
    sheet.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0]), 3));
    sheet.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, -1]), 3));
    const normals = computeOutlineNormals(sheet);
    expect(normals.getZ(0)).toBeCloseTo(1);
    expect(normals.getZ(1)).toBeCloseTo(-1);
  });
});

describe('withOutline', () => {
  it('adds an ink back-face hull child that shares the geometry', () => {
    const mesh = new Mesh(new BoxGeometry(), toonMaterial());
    const hull = withOutline(mesh);
    expect(mesh.children).toContain(hull);
    expect(hull.geometry).toBe(mesh.geometry);
    expect(mesh.geometry.getAttribute('outlineNormal')).toBeDefined();
  });

  it('shares the instance matrices of an InstancedMesh', () => {
    const mesh = new InstancedMesh(new BoxGeometry(), toonMaterial(), 5);
    const hull = withOutline(mesh, 0.01) as InstancedMesh;
    expect(hull.instanceMatrix).toBe(mesh.instanceMatrix);
    expect(hull.count).toBe(5);
  });
});

describe('toonMaterial', () => {
  it('is a vertex-coloured toon material with a 3-step nearest ramp', () => {
    const material = toonMaterial();
    expect(material).toBeInstanceOf(MeshToonMaterial);
    expect(material.vertexColors).toBe(true);
    expect((material.gradientMap?.image as { width: number }).width).toBe(3);
    expect(material.transparent).toBe(false);
  });
});

describe('splitMotion', () => {
  it('moves the vertex alpha (a motion weight) out of the colour, which becomes RGB', () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(6), 3));
    geometry.setAttribute(
      'color',
      new BufferAttribute(new Uint8Array([255, 128, 0, 0, 10, 20, 30, 255]), 4, true),
    );
    splitMotion(geometry);
    const color = geometry.getAttribute('color');
    const motion = geometry.getAttribute('motion');
    expect(color.itemSize).toBe(3);
    expect(color.getX(0)).toBeCloseTo(1);
    expect(color.getY(0)).toBeCloseTo(128 / 255);
    expect(color.getZ(1)).toBeCloseTo(30 / 255);
    expect(motion.itemSize).toBe(1);
    expect(motion.getX(0)).toBe(0);
    expect(motion.getX(1)).toBeCloseTo(1);
  });

  it('gives an RGB-only geometry a zero motion weight', () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(3), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array([1, 1, 1]), 3));
    splitMotion(geometry);
    expect(geometry.getAttribute('motion').getX(0)).toBe(0);
  });
});

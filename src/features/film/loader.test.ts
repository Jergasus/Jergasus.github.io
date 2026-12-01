import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { SHOP_BOX, ignite, nightShopBox } from './loader';
import { FACADE_Z, fitFov, frameAt, layoutFor } from './timeline';

/** The same box through a real three.js camera on the night's first frame. */
function threeBox(view: { width: number; height: number }) {
  const aspect = view.width / view.height;
  const layout = layoutFor(aspect);
  const f = frameAt(0, layout);
  const camera = new PerspectiveCamera(fitFov(f.camera.fov, layout, aspect), aspect, 0.03, 420);
  camera.position.set(...f.camera.position);
  camera.lookAt(...f.camera.target);
  camera.updateMatrixWorld();
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of [
    [SHOP_BOX.x0, SHOP_BOX.y0],
    [SHOP_BOX.x1, SHOP_BOX.y0],
    [SHOP_BOX.x0, SHOP_BOX.y1],
    [SHOP_BOX.x1, SHOP_BOX.y1],
  ]) {
    const v = new Vector3(x, y, FACADE_Z).project(camera);
    const sx = ((v.x + 1) / 2) * view.width;
    const sy = ((1 - v.y) / 2) * view.height;
    x0 = Math.min(x0, sx);
    x1 = Math.max(x1, sx);
    y0 = Math.min(y0, sy);
    y1 = Math.max(y1, sy);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

describe('nightShopBox (the wireframe loader sits exactly where the 3D shop appears)', () => {
  for (const view of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
    { width: 820, height: 1180 },
    { width: 1280, height: 600 },
  ]) {
    it(`matches the scene's projection at ${view.width}x${view.height}`, () => {
      const ours = nightShopBox(view);
      const theirs = threeBox(view);
      expect(Math.abs(ours.x - theirs.x)).toBeLessThan(0.5);
      expect(Math.abs(ours.y - theirs.y)).toBeLessThan(0.5);
      expect(Math.abs(ours.width - theirs.width)).toBeLessThan(0.5);
      expect(Math.abs(ours.height - theirs.height)).toBeLessThan(0.5);
    });
  }
});

describe('ignite (the shop lights up as the wireframe hands over)', () => {
  it('runs from dark to lit in about a second, flickering like neon on the way', () => {
    expect(ignite(0)).toBe(0);
    expect(ignite(1.2)).toBe(1);
    expect(ignite(30)).toBe(1);
    let dips = 0;
    let prev = 0;
    for (let t = 0; t <= 1.2; t += 0.01) {
      const v = ignite(t);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      if (v < prev - 0.05) dips++;
      prev = v;
    }
    expect(dips).toBeGreaterThan(0);
  });
});

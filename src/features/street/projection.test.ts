import { Matrix4, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { projectToScreen, type ScreenPoint } from './projection';

/** A known camera: at the origin, looking down -z, 90 degree vertical field, square 200 x 200 view. */
function viewProjection(): ArrayLike<number> {
  const camera = new PerspectiveCamera(90, 1, 0.1, 100);
  camera.updateMatrixWorld();
  return new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
}

const fresh = (): ScreenPoint => ({ x: 0, y: 0, visible: false });

describe('projectToScreen', () => {
  const m = viewProjection();

  it('puts a point straight ahead at the centre of the view', () => {
    const p = projectToScreen(fresh(), 0, 0, -10, m, 200, 200);
    expect(p.visible).toBe(true);
    expect(p.x).toBeCloseTo(100, 4);
    expect(p.y).toBeCloseTo(100, 4);
  });

  it('maps +x to the right and +y up (screen y grows downwards)', () => {
    // At a 90 degree field, half the view height at distance 10 is 10 m.
    const p = projectToScreen(fresh(), 5, 5, -10, m, 200, 200);
    expect(p.x).toBeCloseTo(150, 4);
    expect(p.y).toBeCloseTo(50, 4);
  });

  it('hides a point behind the camera', () => {
    expect(projectToScreen(fresh(), 0, 0, 10, m, 200, 200).visible).toBe(false);
  });

  it('hides a point in front but off-screen', () => {
    expect(projectToScreen(fresh(), 30, 0, -10, m, 200, 200).visible).toBe(false);
    expect(projectToScreen(fresh(), 0, -30, -10, m, 200, 200).visible).toBe(false);
  });

  it('writes into the object it is given and returns it (no allocation per frame)', () => {
    const out = fresh();
    expect(projectToScreen(out, 0, 0, -10, m, 200, 200)).toBe(out);
  });
});

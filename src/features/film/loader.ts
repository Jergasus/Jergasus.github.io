import { FACADE_Z, fitFov, frameAt, layoutFor } from './timeline';

/*
 * The loader is the story (spec §8e, item 2): while the 3D loads, the
 * shopfront draws itself as a wireframe exactly where the shop will appear,
 * then the lit shop takes over. No three.js here: this is in the first bundle.
 */

/** The drawing's extent in the shop's own metres (art/blender/SHOP_CONTRACT.md): the plinth's width, the cornice's top. */
export const SHOP_BOX = { x0: -2.56, x1: 2.56, y0: 0, y1: 3.46 } as const;

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * Where SHOP_BOX (on the facade's plane) lands on a view of this size on the
 * night's first frame (CSS px): the same camera the scene uses at p = 0
 * (frameAt + fitFov, no roll), projected by hand.
 */
export function nightShopBox(view: { width: number; height: number }): { x: number; y: number; width: number; height: number } {
  const aspect = view.width / Math.max(view.height, 1);
  const layout = layoutFor(aspect);
  const { camera } = frameAt(0, layout);
  const eye = camera.position as V3;
  const forward = norm(sub(camera.target as V3, eye));
  const right = norm(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const tanV = Math.tan(((fitFov(camera.fov, layout, aspect) / 2) * Math.PI) / 180);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const x of [SHOP_BOX.x0, SHOP_BOX.x1]) {
    for (const y of [SHOP_BOX.y0, SHOP_BOX.y1]) {
      const d = sub([x, y, FACADE_Z], eye);
      const z = dot(d, forward);
      const sx = ((dot(d, right) / (z * tanV * aspect) + 1) / 2) * view.width;
      const sy = ((1 - dot(d, up) / (z * tanV)) / 2) * view.height;
      x0 = Math.min(x0, sx);
      x1 = Math.max(x1, sx);
      y0 = Math.min(y0, sy);
      y1 = Math.max(y1, sy);
    }
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The levels a neon tube steps through as it strikes, with when (s): never a smooth fade. */
const STRIKE: readonly [number, number][] = [
  [0, 0],
  [0.08, 0.55],
  [0.14, 0.12],
  [0.26, 0.8],
  [0.34, 0.35],
  [0.46, 0.95],
  [0.55, 0.7],
];
const FULL_AT = 1.1;

/** How lit the night shop is `seconds` after its first frame: a neon strike, then a glide to fully lit by ~1.1 s. */
export function ignite(seconds: number): number {
  if (!(seconds > 0)) return 0;
  if (seconds >= FULL_AT) return 1;
  let level = 0;
  for (const [at, value] of STRIKE) if (seconds >= at) level = value;
  const last = STRIKE[STRIKE.length - 1];
  if (seconds >= last[0]) {
    const t = (seconds - last[0]) / (FULL_AT - last[0]);
    level = last[1] + (1 - last[1]) * t * t * (3 - 2 * t);
  }
  return level;
}

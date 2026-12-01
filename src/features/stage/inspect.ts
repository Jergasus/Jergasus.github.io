import type { CaseSlug } from '@/content/showcase';
import { lensFov, POSES, SHOP_CENTRE_Z, type Layout, type StageFrame, type Vec3 } from './director';

/*
 * Inspect (spec §8.2): the pure half. Where the shop window is and the ray
 * test against it, which case a click on it opens, where the camera stands
 * to look into it, the tests that keep a click on page UI or a scroll
 * gesture from ever opening it, and the camera ease.
 */

/**
 * The kit's `window_screen` (art/blender/SHOP_CONTRACT.md, guarded by
 * assets.test.ts): a 2.02 x 1.212 m (5:3) plane in kit space facing +Z.
 */
export const WINDOW = { centre: [-0.65, 1.634, -1.445] as Vec3, width: 2.02, height: 1.212 } as const;

/** A ray in world space; `dir` need not be unit length (distances are then in its units). */
export interface Ray {
  origin: Vec3;
  dir: Vec3;
}

/**
 * The distance along `ray` to where it crosses the window rectangle from the
 * front, or null. `m` is the window mesh's world matrix (column-major, three.js
 * `Matrix4.elements`): rotation, uniform scale and translation. Pure and
 * allocation-free: it runs on every hover frame.
 */
export function rayRect(ray: Ray, m: ArrayLike<number>, rect: typeof WINDOW = WINDOW): number | null {
  const [lx, ly, lz] = rect.centre;
  // The rectangle's centre and its two edge axes in world space.
  const cx = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
  const cy = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
  const cz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
  const ux = m[0];
  const uy = m[1];
  const uz = m[2];
  const vx = m[4];
  const vy = m[5];
  const vz = m[6];
  // Its front normal, U x V (+Z in kit space).
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const { origin: o, dir: d } = ray;
  const facing = d[0] * nx + d[1] * ny + d[2] * nz;
  // Parallel to the glass, or coming at it from behind.
  if (facing > -1e-12) return null;
  const t = ((cx - o[0]) * nx + (cy - o[1]) * ny + (cz - o[2]) * nz) / facing;
  if (t < 0) return null;
  const px = o[0] + d[0] * t - cx;
  const py = o[1] + d[1] * t - cy;
  const pz = o[2] + d[2] * t - cz;
  const u = (px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz);
  const v = (px * vx + py * vy + pz * vz) / (vx * vx + vy * vy + vz * vz);
  return Math.abs(u) <= rect.width / 2 && Math.abs(v) <= rect.height / 2 ? t : null;
}

/** How far into a dressing cross-fade the window still counts as showing one case (Review Focus 5). */
export const PICK_SETTLED = 0.05;

/**
 * The case a ray on the window opens: the site playing there (`frame.screen`),
 * when the ray hits the glass. Never mid dressing transition: while
 * `dressingMix` is between 0.05 and 0.95 two looks are blended and the
 * window belongs to neither, so it opens nothing.
 */
export function pickWindow(
  ray: Ray,
  matrix: ArrayLike<number>,
  frame: Pick<StageFrame, 'screen' | 'dressingMix'>,
): CaseSlug | null {
  if (!frame.screen) return null;
  if (frame.dressingMix > PICK_SETTLED && frame.dressingMix < 1 - PICK_SETTLED) return null;
  return rayRect(ray, matrix) === null ? null : frame.screen;
}

/** The lens the pose is framed for: view aspect (width / height) and vertical fov in degrees. */
export interface InspectView {
  aspect: number;
  fov: number;
}

/** Share of the view height the window fills, and of the width it may take at most (tall phones back off). */
const FILL = { height: 0.75, width: 0.9 } as const;

/** The lenses of the reference views, 1440x900 and 390x844 (the camera's own lens, `lensFov`). */
const REFERENCE_VIEW: Record<Layout, InspectView> = {
  desktop: { aspect: 1440 / 900, fov: lensFov(1440, 900, 'desktop') },
  landscape: { aspect: 844 / 390, fov: lensFov(844, 390, 'landscape') },
  mobile: { aspect: 390 / 844, fov: lensFov(390, 844, 'mobile') },
};

/**
 * Where the camera stands to look into a case's window: on the window's
 * normal, looking at its centre, with the shop at the case's own pose (the
 * director holds it there while inspecting). Far enough that the window fills
 * ~75% of the view height, and further on a tall phone so its whole width fits.
 */
export function inspectPose(slug: CaseSlug, layout: Layout, view: InspectView = REFERENCE_VIEW[layout]): { position: Vec3; target: Vec3 } {
  const { position: p, rotationY: r, scale: s } = POSES[layout][slug];
  const c = Math.cos(r);
  const sn = Math.sin(r);
  const x = WINDOW.centre[0];
  const y = WINDOW.centre[1];
  const z = WINDOW.centre[2] + SHOP_CENTRE_Z;
  const target: Vec3 = [p[0] + s * (x * c + z * sn), p[1] + s * y, p[2] + s * (-x * sn + z * c)];
  const tan = Math.tan(((view.fov / 2) * Math.PI) / 180);
  const byHeight = (s * WINDOW.height) / FILL.height / (2 * tan);
  const byWidth = (s * WINDOW.width) / FILL.width / (2 * tan * view.aspect);
  const d = Math.max(byHeight, byWidth);
  return { position: [target[0] + sn * d, target[1], target[2] + c * d], target };
}

/** Page UI a pointer over it is meant for, never the stage behind. */
const NOT_SCENE = 'a,button,input,label,select,textarea,form,dialog,nav,header,[role=dialog],[data-card],[data-dock],[data-ui]';

/** True when a pointer event on `el` may go to the 3D stage (it is page background, not UI). */
export function isSceneTarget(el: Element | null): boolean {
  if (!el || typeof el.closest !== 'function') return false;
  return el.closest(NOT_SCENE) === null;
}

/** A press that barely moved and was short: a tap or a click, never the start of a scroll. */
export const TAP = { distance: 8, ms: 300 } as const;

export function isTap({ dx, dy, ms }: { dx: number; dy: number; ms: number }): boolean {
  return Math.hypot(dx, dy) < TAP.distance && ms < TAP.ms;
}

/** Ease in and out (cubic), 0..1 to 0..1. */
export function easeInOut(k: number): number {
  const x = Math.min(Math.max(k, 0), 1);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

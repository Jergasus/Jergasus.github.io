/** Where a world point lands on screen, in CSS pixels from the top-left of the view. */
export interface ScreenPoint {
  x: number;
  y: number;
  /** In front of the camera and inside the view (with a small margin). */
  visible: boolean;
}

/** How far past the edge a point still counts as on screen (NDC), so a label does not pop at the border. */
const MARGIN = 1.08;

/**
 * Projects a world point with a column-major view-projection matrix
 * (`projectionMatrix * matrixWorldInverse`, three.js `Matrix4.elements`) into a
 * `width x height` view. Pure and allocation-free: it fills `out`, which it
 * returns, because it runs every frame. The camera's projection already carries
 * any `setViewOffset` lens shift.
 */
export function projectToScreen(
  out: ScreenPoint,
  x: number,
  y: number,
  z: number,
  m: ArrayLike<number>,
  width: number,
  height: number,
): ScreenPoint {
  const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (cw <= 1e-6) {
    out.visible = false;
    return out;
  }
  const nx = cx / cw;
  const ny = cy / cw;
  const nz = cz / cw;
  out.x = (nx * 0.5 + 0.5) * width;
  out.y = (0.5 - ny * 0.5) * height;
  out.visible = Math.abs(nx) <= MARGIN && Math.abs(ny) <= MARGIN && nz <= 1;
  return out;
}

/*
 * Where the koi gather (spec §8h, Task 5b): on the side of the stall the cursor or a finger lights, else under
 * the cursor or finger when it is over the pond, else nowhere (they swim their own loops). The point is
 * pond-relative (x, z from its centre) and kept well inside its edge; `w` is how strongly they gather (0..1).
 * Pure: the scene damps it and hands it to the koi's vertex shader (world.ts, one draw call).
 */
export interface PondShape {
  cx: number;
  cz: number;
  ra: number;
  rb: number;
}
export interface KoiAim {
  x: number;
  z: number;
  w: number;
}

/** How far out (of the pond's half-axes) the gathering point may go. */
const KEEP = 0.55;

export function koiAim(pond: PondShape, lit: { x: number; z: number } | null, pointer: { x: number; z: number } | null): KoiAim {
  if (lit) {
    const dx = lit.x - pond.cx;
    const dz = lit.z - pond.cz;
    const l = Math.hypot(dx / pond.ra, dz / pond.rb) || 1;
    return { x: ((dx / l) * KEEP), z: ((dz / l) * KEEP), w: 1 };
  }
  if (pointer) {
    let x = pointer.x - pond.cx;
    let z = pointer.z - pond.cz;
    const e = Math.hypot(x / pond.ra, z / pond.rb);
    const w = e <= 1 ? 1 : e >= 1.25 ? 0 : 1 - (e - 1) / 0.25;
    if (e > KEEP) [x, z] = [(x * KEEP) / e, (z * KEEP) / e];
    return { x, z, w };
  }
  return { x: 0, z: 0, w: 0 };
}

/*
 * Keeps a stall's screen in sight (spec §8.4: people never block the view).
 * While the camera is at a stall, or flying into its screen, the sight line
 * runs from the camera to the screen's centre. Any festival-goer whose feet
 * are within SIGHT.clear of that segment (on the ground plane) dissolves,
 * through the same dither as the near-camera fade (wind.ts personMotion).
 * SIGHT_GLSL is the shader twin of `sightFade` below; keep them in step.
 */

/** Metres from the sight line: gone within `clear`, whole from `whole`. */
export const SIGHT = { clear: 0.45, whole: 0.8 } as const;

/** Distance on the ground plane (x, z) from point p to the segment a..b. */
export function segmentDistanceXZ(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz;
  const t = len2 > 1e-12 ? Math.min(Math.max(((px - ax) * abx + (pz - az) * abz) / len2, 0), 1) : 0;
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** 0 (dissolved) .. 1 (whole) for a walker `distance` metres from the sight line. */
export function sightFade(distance: number): number {
  return smoothstep(SIGHT.clear, SIGHT.whole, distance);
}

/** uSightA: the camera; uSightB: the screen centre; uSightOn: 1 while a stall is in view. */
export const SIGHT_GLSL = /* glsl */ `
uniform vec3 uSightA;
uniform vec3 uSightB;
uniform float uSightOn;
float lifeSightFade(vec3 p) {
  if (uSightOn < 0.5) return 1.0;
  vec2 a = uSightA.xz;
  vec2 ab = uSightB.xz - a;
  float t = clamp(dot(p.xz - a, ab) / max(dot(ab, ab), 1e-12), 0.0, 1.0);
  return smoothstep(${SIGHT.clear.toFixed(3)}, ${SIGHT.whole.toFixed(3)}, length(p.xz - (a + ab * t)));
}
`;

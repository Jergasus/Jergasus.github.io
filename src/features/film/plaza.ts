import type { Layout } from './timeline';

/*
 * The plaza's numbers (spec §8g/§8h), from the Blender scene that renders the
 * journey's frames and bakes the real-time plaza (art/blender/build_torii.py,
 * plaza_rt.py → camera.json, shipped as public/film/plaza/plaza.json). Pure
 * data, so the hub's mechanics (hub.ts), the page's list and the tests use
 * the plaza without loading it. plaza.test.ts checks every number against
 * the shipped JSON, and the hand-off cameras against the journey's manifest.
 *
 * Three.js convention, Y up, metres, the origin at the plaza's centre on the
 * paving. The plaza's own axes: RIGHT across (the product wing's side) and
 * FWD along the arrival axis toward the head (the camera arrives from +z).
 */

export type Vec3 = [number, number, number];

/** The plaza's axes (camera.json env.right, env.fwd). */
export const RIGHT: Vec3 = [0.9998000264167786, 0, 0.019998665899038315];
export const FWD: Vec3 = [0.019998665899038315, 0, -0.9998000264167786];

/** A wing: client businesses on the left, own products on the right (spec §8h). */
export type Wing = 'business' | 'product';

/**
 * Every place of both wings, as the Blender script lays them out (plaza_slots:
 * an arc around the pond, each stall turned to face a point on the axis toward
 * the entrance): its wing, its index in the wing (from the head outward), its
 * centre on the paving and its yaw (deg about +y; 0 faces +z, toward the
 * arriving camera). A wing has more places than projects: the spare ones are
 * dressed gardens, ready for the next stall.
 */
export interface PlazaPlace {
  wing: Wing;
  k: number;
  position: Vec3;
  yaw: number;
}

export const PLAZA_PLACES: readonly PlazaPlace[] = [
  { wing: 'business', k: 0, position: [-7.50747, 0, -6.76424], yaw: 20.14 },
  { wing: 'business', k: 1, position: [-10.94056, 0, -0.06862], yaw: 39.264 },
  { wing: 'business', k: 2, position: [-9.2666, 0, 7.26726], yaw: 57.535 },
  { wing: 'product', k: 0, position: [7.77196, 0, -6.4586], yaw: -22.432 },
  { wing: 'product', k: 1, position: [10.93455, 0, 0.36894], yaw: -41.555 },
  { wing: 'product', k: 2, position: [8.96858, 0, 7.632], yaw: -59.827 },
];

/**
 * A stall (build_torii.build_stall, 3.6 × 2.4 m): its front, in its own frame
 * (x across, y up, z out of the front): the posts' line, the frontage, and
 * the roof's top. What a tap or a hover chooses it by.
 */
export const STALL = { w: 3.6, d: 2.4, front: 1.12, h: 3.8 } as const;
/**
 * The opening a stall's story dives through, in its own frame: under the
 * noren, between the counter and the rod (build_torii NOREN_ROD 2.24 m),
 * across the posts.
 */
export const STALL_OPENING = { x: 0, y: 1.45, z: STALL.front, w: 3.3, h: 1.5 } as const;

/** The koi pond at the plaza's heart (spec §8h): its centre on the paving and its half-extents along RIGHT and FWD. */
export const POND = { centre: [0.05599641799926758, 0, -2.7994384765625] as Vec3, ra: 4.5, rb: 3.5 } as const;

/** The plaza's half-extents inside its walls (build_torii PW / 2, PD / 2). */
export const PLAZA_HALF = { across: 14, along: 13 } as const;

/**
 * The hand-off cameras (camera.json layouts): the last frame of the journey,
 * where the real-time plaza takes over. The frame's size, the vertical fov
 * at the frame's own aspect, and the pose (zero roll: its right is level).
 */
export interface HandoffCamera {
  size: [number, number];
  fov: number;
  position: Vec3;
  target: Vec3;
}

export const HANDOFF: Record<Layout, HandoffCamera> = {
  mobile: { size: [390, 844], fov: 55.10562, position: [-2.30761, 15.64425, 25.35892], target: [-2.12786, 11.26053, 16.37278] },
  desktop: { size: [1440, 900], fov: 46.79553, position: [-0.45797, 13.44945, 22.89542], target: [-0.27822, 9.06574, 13.90927] },
};

/** The hand-off cameras as the plaza was baked for (camera.json): what the manifest's must match. */
export const BAKED_HANDOFF: Readonly<Record<Layout, Readonly<HandoffCamera>>> = structuredClone(HANDOFF);

/** How far a target stands along the view (m): any distance gives the same look. */
const AIM = 10;

/**
 * A hand-off camera from the journey's manifest (sequence.ts `handoff[format]`: position, quaternion, fov)
 * and its frames' size: the look-at target the camera's quaternion faces (three's cameras look down -z).
 */
export function handoffFromPose(pose: { position: readonly number[]; quaternion: readonly number[]; fov: number }, size: readonly [number, number]): HandoffCamera {
  const [x, y, z, w] = pose.quaternion;
  const n = Math.hypot(x, y, z, w) || 1;
  const [qx, qy, qz, qw] = [x / n, y / n, z / n, w / n];
  // (0, 0, -1) rotated by q
  const fx = -2 * (qx * qz + qw * qy);
  const fy = -2 * (qy * qz - qw * qx);
  const fz = -(1 - 2 * (qx * qx + qy * qy));
  const [px, py, pz] = pose.position;
  return { size: [size[0], size[1]], fov: pose.fov, position: [px, py, pz], target: [px + AIM * fx, py + AIM * fy, pz + AIM * fz] };
}

/** Whether two hand-off cameras are the same picture: the same place (1 mm), the same view (0.001 rad), the same fov and aspect. */
export function sameHandoff(a: HandoffCamera, b: HandoffCamera): boolean {
  const dir = (c: HandoffCamera) => {
    const d = [c.target[0] - c.position[0], c.target[1] - c.position[1], c.target[2] - c.position[2]];
    const l = Math.hypot(d[0], d[1], d[2]);
    return d.map((v) => v / l);
  };
  const da = dir(a);
  const db = dir(b);
  const cos = da[0] * db[0] + da[1] * db[1] + da[2] * db[2];
  return (
    a.position.every((v, i) => Math.abs(v - b.position[i]) < 1e-3) &&
    Math.acos(Math.min(cos, 1)) < 1e-3 &&
    Math.abs(a.fov - b.fov) < 1e-2 &&
    Math.abs(a.size[0] / a.size[1] - b.size[0] / b.size[1]) < 1e-3
  );
}

/**
 * The journey's manifest is the hand-off's single source of truth (the art task renders its last frame from
 * it): at run time the plaza's camera takes it (hubPose reads HANDOFF). Returns whether it is the camera the
 * plaza was baked for (its plate projects from that one): false means the frames and the plaza disagree.
 */
export function setHandoff(layout: Layout, cam: HandoffCamera): boolean {
  const h = HANDOFF[layout];
  h.size = [cam.size[0], cam.size[1]];
  h.fov = cam.fov;
  h.position = [...cam.position] as Vec3;
  h.target = [...cam.target] as Vec3;
  return sameHandoff(cam, BAKED_HANDOFF[layout]);
}

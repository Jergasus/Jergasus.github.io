'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { STOP_ORDER, type StallId } from '@/content/stalls';
import { framing, shiftXAt } from '../framing';
import { CAMERA_STOPS, type Vec3 } from '../layout';
import { LOOK, lookGoal, rotateLook } from '../lookAround';
import { nearestStop, railT, writePose, type AnchorRect, type Pose } from '../rail';
import { streetState } from '../state';

/** Damping rate (1/s) for the walk: ~0.6 s to settle. */
const LAMBDA = 4;
/** Idle breathing: a 1.2 cm bob, so the street never looks frozen. */
const BREATH = { amplitude: 0.012, rate: 0.9 } as const;

const { damp } = MathUtils;

/**
 * Walks the camera with the scroll. Every frame it reads the stops' rects
 * (`[data-street-stop]`), turns them into the rail position (rail.ts) and the
 * pose for it, and damps toward it. Until the street is ready it snaps, so a
 * deep link or a reload mid-page starts at that stall (Review Focus 1). The
 * lens (framing.ts) widens on tall screens and shifts the picture away from
 * the stall card.
 */
export function CameraRig() {
  const anchors = useRef<(Element | null)[]>([]);
  const rects = useRef<AnchorRect[]>(STOP_ORDER.map(() => ({ top: 0, height: 0 })));
  const pose = useRef<Pose>({ position: [0, 0, 0], target: [0, 0, 0] });
  const position = useRef(new Vector3());
  const target = useRef(new Vector3());
  // Look-around: the damped yaw/pitch (radians) and scratch tuples for rotateLook.
  const turn = useRef({ yaw: 0, pitch: 0 });
  const eye = useRef<Vec3>([0, 0, 0]);
  const aim = useRef<Vec3>([0, 0, 0]);
  const turned = useRef<Vec3>([0, 0, 0]);
  const goalLook = useRef({ yaw: 0, pitch: 0 });
  // Lens state: what was last applied, and the framing for the current size.
  const lens = useRef({ width: 0, height: 0, fov: 50, shiftY: 0, wide: true, shiftX: 0, appliedX: Number.NaN });

  useFrame((state, delta) => {
    if (anchors.current.length === 0) {
      anchors.current = STOP_ORDER.map((id) => document.querySelector(`[data-street-stop="${id}"]`));
    }
    const list = rects.current;
    for (let i = 0; i < list.length; i++) {
      const rect = anchors.current[i]?.getBoundingClientRect();
      list[i].top = rect?.top ?? 0;
      list[i].height = rect?.height ?? 0;
    }
    const t = railT(list, window.innerHeight);
    streetState.t = t;
    const stop = STOP_ORDER[nearestStop(t)];
    streetState.nearStall = stop === 'entrance' || stop === 'shrine' ? null : (stop as StallId);

    const { position: to, target: look } = writePose(t, CAMERA_STOPS, pose.current);
    const snap = !streetState.ready;
    const dt = Math.min(delta, 1 / 20);
    const p = position.current;
    const q = target.current;
    if (snap) {
      p.set(to[0], to[1], to[2]);
      q.set(look[0], look[1], look[2]);
    } else {
      p.set(damp(p.x, to[0], LAMBDA, dt), damp(p.y, to[1], LAMBDA, dt), damp(p.z, to[2], LAMBDA, dt));
      q.set(damp(q.x, look[0], LAMBDA, dt), damp(q.y, look[1], LAMBDA, dt), damp(q.z, look[2], LAMBDA, dt));
    }

    // Look-around: a few degrees of yaw and pitch on the TARGET only, so the camera
    // stays on its rail. The pointer is only ever fed on fine pointers (Street.tsx),
    // and a centred or absent pointer gives exactly zero.
    const aimGoal = lookGoal(streetState.pointer, goalLook.current);
    const lk = turn.current;
    lk.yaw = snap ? 0 : damp(lk.yaw, aimGoal.yaw, LOOK.lambda, dt);
    lk.pitch = snap ? 0 : damp(lk.pitch, aimGoal.pitch, LOOK.lambda, dt);
    if (Math.abs(lk.yaw) < 1e-5) lk.yaw = 0;
    if (Math.abs(lk.pitch) < 1e-5) lk.pitch = 0;
    streetState.look.yaw = lk.yaw;
    streetState.look.pitch = lk.pitch;
    // `q` stays the damped rail target (it is what the next frame damps from); the view aims at a turned copy.
    const from = eye.current;
    const at = aim.current;
    from[0] = p.x;
    from[1] = p.y;
    from[2] = p.z;
    at[0] = q.x;
    at[1] = q.y;
    at[2] = q.z;
    const aimed = rotateLook(turned.current, from, at, lk.yaw, lk.pitch);

    const camera = state.camera;
    const breath = Math.sin(streetState.time * BREATH.rate) * BREATH.amplitude;
    camera.position.set(p.x, p.y + breath, p.z);
    camera.lookAt(aimed[0], aimed[1] + breath * 0.6, aimed[2]);
    const seen = streetState.camera;
    seen.x = camera.position.x;
    seen.y = camera.position.y;
    seen.z = camera.position.z;

    if (camera instanceof PerspectiveCamera) {
      const l = lens.current;
      const { width, height } = state.size;
      let resized = false;
      if (l.width !== width || l.height !== height) {
        const frame = framing(width, height);
        l.width = width;
        l.height = height;
        l.fov = frame.fov;
        l.shiftY = frame.shiftY;
        l.wide = frame.wide;
        resized = true;
      }
      const goal = shiftXAt(t, l.wide);
      l.shiftX = snap ? goal : damp(l.shiftX, goal, LAMBDA, dt);
      // Re-project only when something moved by a visible amount (~0.1 px).
      if (resized || Math.abs(l.shiftX - l.appliedX) * width > 0.1 || Number.isNaN(l.appliedX)) {
        l.appliedX = l.shiftX;
        camera.fov = l.fov;
        camera.setViewOffset(width, height, l.shiftX * width, l.shiftY * height, width, height);
        camera.updateProjectionMatrix();
      }
    }
  });

  return null;
}

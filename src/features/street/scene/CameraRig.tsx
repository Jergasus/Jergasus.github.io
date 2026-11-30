'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { STOP_ORDER, type StallId } from '@/content/stalls';
import { framing, shiftXAt } from '../framing';
import { CAMERA_STOPS } from '../layout';
import { nearestStop, poseAt, railT, type AnchorRect } from '../rail';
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
  const position = useRef(new Vector3());
  const target = useRef(new Vector3());
  const lens = useRef({ width: 0, height: 0, fov: 0, shiftX: 0, shiftY: 0 });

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

    const pose = poseAt(t, CAMERA_STOPS);
    const snap = !streetState.ready;
    const dt = Math.min(delta, 1 / 20);
    const p = position.current;
    const q = target.current;
    if (snap) {
      p.set(...pose.position);
      q.set(...pose.target);
    } else {
      p.set(
        damp(p.x, pose.position[0], LAMBDA, dt),
        damp(p.y, pose.position[1], LAMBDA, dt),
        damp(p.z, pose.position[2], LAMBDA, dt),
      );
      q.set(
        damp(q.x, pose.target[0], LAMBDA, dt),
        damp(q.y, pose.target[1], LAMBDA, dt),
        damp(q.z, pose.target[2], LAMBDA, dt),
      );
    }

    const camera = state.camera;
    const breath = Math.sin(streetState.time * BREATH.rate) * BREATH.amplitude;
    camera.position.set(p.x, p.y + breath, p.z);
    camera.lookAt(q.x, q.y + breath * 0.6, q.z);

    if (camera instanceof PerspectiveCamera) {
      const { width, height } = state.size;
      const frame = framing(width, height);
      const l = lens.current;
      const shiftX = shiftXAt(t, frame.wide);
      const nextShiftX = snap ? shiftX : damp(l.shiftX, shiftX, LAMBDA, dt);
      if (
        l.width !== width ||
        l.height !== height ||
        l.fov !== frame.fov ||
        l.shiftY !== frame.shiftY ||
        Math.abs(l.shiftX - nextShiftX) > 1e-5
      ) {
        Object.assign(l, { width, height, fov: frame.fov, shiftX: nextShiftX, shiftY: frame.shiftY });
        camera.fov = frame.fov;
        camera.setViewOffset(width, height, nextShiftX * width, frame.shiftY * height, width, height);
        camera.updateProjectionMatrix();
      }
    }
  });

  return null;
}

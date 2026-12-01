'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { MathUtils, PerspectiveCamera } from 'three';
import { CAMERA_RIG, DESKTOP_QUERY, lensFov } from '../director';
import { stageState } from '../state';
import { keepRendering } from './frames';

/** Pointer parallax (spec §7): at most 1.5° of yaw and 0.75° of pitch, fine pointers only. */
const PARALLAX = { yaw: (1.5 * Math.PI) / 180, pitch: (0.75 * Math.PI) / 180, lambda: 2.5 } as const;

/**
 * The fixed camera: the shop moves, not the camera. It looks at the stage
 * target from far away on a long lens, like the renders, with a lens that
 * keeps the layout's stage width in view (director.ts `lensFov`). On a fine
 * pointer it orbits the target by a degree or so toward the cursor (damped),
 * a quiet parallax; a coarse pointer never feeds it, so it stays still.
 */
export function CameraRig() {
  const live = useRef({ yaw: 0, pitch: 0, width: 0, height: 0, desktop: null as MediaQueryList | null, layout: '' });

  useFrame(({ camera, size }, delta) => {
    const s = live.current;
    s.desktop ??= window.matchMedia(DESKTOP_QUERY);
    const layout = s.desktop.matches ? 'desktop' : 'mobile';
    if (camera instanceof PerspectiveCamera && (size.width !== s.width || size.height !== s.height || layout !== s.layout)) {
      s.width = size.width;
      s.height = size.height;
      s.layout = layout;
      camera.fov = lensFov(size.width, size.height, layout);
      camera.aspect = size.width / Math.max(size.height, 1);
      camera.updateProjectionMatrix();
    }

    const p = stageState.pointer;
    const goalYaw = p.active ? -p.x * PARALLAX.yaw : 0;
    const goalPitch = p.active ? p.y * PARALLAX.pitch : 0;
    const dt = Math.min(delta, 1 / 20);
    const snap = !stageState.ready;
    s.yaw = snap ? goalYaw : MathUtils.damp(s.yaw, goalYaw, PARALLAX.lambda, dt);
    s.pitch = snap ? goalPitch : MathUtils.damp(s.pitch, goalPitch, PARALLAX.lambda, dt);
    if (Math.abs(s.yaw - goalYaw) < 1e-5 && Math.abs(s.pitch - goalPitch) < 1e-5) {
      s.yaw = goalYaw;
      s.pitch = goalPitch;
    } else keepRendering();

    const { distance, elevation, target } = CAMERA_RIG;
    const el = elevation + s.pitch;
    camera.position.set(
      target[0] + distance * Math.sin(s.yaw) * Math.cos(el),
      target[1] + distance * Math.sin(el),
      target[2] + distance * Math.cos(s.yaw) * Math.cos(el),
    );
    camera.lookAt(target[0], target[1], target[2]);
    const seen = stageState.camera;
    seen.x = camera.position.x;
    seen.y = camera.position.y;
    seen.z = camera.position.z;
  }, -3);

  return null;
}

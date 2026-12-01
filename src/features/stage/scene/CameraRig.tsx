'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import type { CaseSlug } from '@/content/showcase';
import { CAMERA_RIG, DESKTOP_QUERY, lensFov, type Vec3 } from '../director';
import { easeInOut, inspectPose } from '../inspect';
import { arrived } from '../inspectStore';
import { stageState } from '../state';
import { keepRendering } from './frames';

/** Pointer parallax (spec §7): at most 1.5° of yaw and 0.75° of pitch, fine pointers only. */
const PARALLAX = { yaw: (1.5 * Math.PI) / 180, pitch: (0.75 * Math.PI) / 180, lambda: 2.5 } as const;
/** The flight into a window and back, seconds. */
const FLIGHT = 0.9;
/**
 * Near plane (m): on the rig the closest thing is ~20 m away, so a far near
 * plane keeps the depth precise; in front of the window the awning arms come
 * within a few metres of the lens.
 */
const NEAR = { rig: 5, close: 0.3 } as const;

/**
 * rig: the fixed camera with its parallax. in: flying to a case's window.
 * held: at the window while its dialog is open. out: flying back to the rig.
 */
type Mode = 'rig' | 'in' | 'held' | 'out';

const lerp3 = (out: Vector3, a: Vector3, b: Vec3, k: number) =>
  out.set(a.x + (b[0] - a.x) * k, a.y + (b[1] - a.y) * k, a.z + (b[2] - a.z) * k);

/**
 * The fixed camera: the shop moves, not the camera. It looks at the stage
 * target from far away on a long lens, like the renders, with a lens that
 * keeps the layout's stage width in view (director.ts `lensFov`). On a fine
 * pointer it orbits the target by a degree or so toward the cursor (damped),
 * a quiet parallax; a coarse pointer never feeds it, so it stays still.
 *
 * Inspect (spec §8.2): `stageState.inspect` flies the camera (ease in-out,
 * 0.9 s, real time; instant under reduced motion) onto the case window's
 * normal (inspect.ts `inspectPose`), holds it there while the dialog is up,
 * and on close flies back to the rig. The director holds the shop on that
 * case's pose meanwhile.
 */
export function CameraRig() {
  const live = useRef({ yaw: 0, pitch: 0, width: 0, height: 0, desktop: null as MediaQueryList | null, layout: '' });
  const flight = useRef({
    mode: 'rig' as Mode,
    id: null as CaseSlug | null,
    k: 0,
    fromPosition: new Vector3(),
    fromAim: new Vector3(),
    to: { position: [0, 0, 0] as Vec3, target: [0, 0, 0] as Vec3 },
    /** What the camera showed last frame. */
    position: new Vector3(),
    aim: new Vector3(),
    /** The rig pose this frame (with the parallax). */
    rigPosition: new Vector3(),
    reduced: null as MediaQueryList | null,
  });

  useFrame(({ camera, size }, delta) => {
    const s = live.current;
    const f = flight.current;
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

    // Inspect: start a flight in (or on to another case) or back out.
    const want = stageState.ready ? stageState.inspect : null;
    if (want && (f.mode === 'rig' || f.mode === 'out' || f.id !== want)) {
      f.mode = 'in';
      f.id = want;
      f.k = 0;
      f.fromPosition.copy(f.position);
      f.fromAim.copy(f.aim);
      const fov = camera instanceof PerspectiveCamera ? camera.fov : lensFov(size.width, size.height, layout);
      const goal = inspectPose(want, layout, { aspect: size.width / Math.max(size.height, 1), fov });
      f.to.position = goal.position;
      f.to.target = goal.target;
    } else if (!want && (f.mode === 'in' || f.mode === 'held')) {
      f.mode = 'out';
      f.k = 0;
      f.fromPosition.copy(f.position);
      f.fromAim.copy(f.aim);
    }

    // The parallax rests while inspecting.
    const p = stageState.pointer;
    const rig = f.mode === 'rig' || f.mode === 'out';
    const goalYaw = rig && p.active ? -p.x * PARALLAX.yaw : 0;
    const goalPitch = rig && p.active ? p.y * PARALLAX.pitch : 0;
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
    const rigP = f.rigPosition.set(
      target[0] + distance * Math.sin(s.yaw) * Math.cos(el),
      target[1] + distance * Math.sin(el),
      target[2] + distance * Math.cos(s.yaw) * Math.cos(el),
    );

    // The flight keeps to its 0.9 s even on a slow frame rate (dt is clamped for damping, not for
    // this): the dialog opens on arrival and the frame loop stops behind it.
    f.reduced ??= window.matchMedia('(prefers-reduced-motion: reduce)');
    const step = f.reduced.matches ? 1 : Math.min(delta, 0.25) / FLIGHT;
    if (f.mode === 'rig') {
      f.position.copy(rigP);
      f.aim.set(target[0], target[1], target[2]);
    } else if (f.mode === 'in' || f.mode === 'held') {
      if (f.mode === 'in') {
        f.k = Math.min(f.k + step, 1);
        keepRendering();
        if (f.k >= 1) {
          f.mode = 'held';
          arrived();
        }
      }
      const e = easeInOut(f.k);
      lerp3(f.position, f.fromPosition, f.to.position, e);
      lerp3(f.aim, f.fromAim, f.to.target, e);
    } else {
      // Out: toward the live rig pose (the scroll is locked, so it holds still).
      f.k = Math.min(f.k + step, 1);
      const e = easeInOut(f.k);
      f.position.lerpVectors(f.fromPosition, rigP, e);
      lerp3(f.aim, f.fromAim, target, e);
      if (f.k >= 1) {
        f.mode = 'rig';
        f.id = null;
      } else keepRendering();
    }

    if (camera instanceof PerspectiveCamera) {
      const near = f.mode === 'rig' ? NEAR.rig : NEAR.close;
      if (camera.near !== near) {
        camera.near = near;
        camera.updateProjectionMatrix();
      }
    }
    camera.position.copy(f.position);
    camera.lookAt(f.aim);
    const seen = stageState.camera;
    seen.x = camera.position.x;
    seen.y = camera.position.y;
    seen.z = camera.position.z;
  }, -3);

  return null;
}

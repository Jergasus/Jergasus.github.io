import type { PerspectiveCamera } from 'three';
import { coverFov } from '../hub';
import { fitFov, type FilmFrame, type Layout } from '../timeline';

/** The plaza's depth range (the far views reach kilometres; the camera never comes closer than a stall's opening). */
const PLAZA = { near: 0.1, far: 20000 } as const;
/** A build's own space (the camera comes right up to the page). */
const BUILD = { near: 0.03, far: 420 } as const;

/**
 * Puts the camera on the frame's pose (spec §6: one camera, no cuts). Over
 * the plaza the fov covers the view as the journey's frames do (object-fit:
 * cover: the hand-off is the same picture at any aspect); in a story's build
 * it is fitted to the layout (fitFov). Over the plaza the scene adds the 2D
 * pan (`panX`, `panZ`: the world offset of the pan, interaction state, never
 * story state) to both the camera and where it looks.
 */
export function applyCamera(camera: PerspectiveCamera, frame: FilmFrame, layout: Layout, aspect: number, panX = 0, panZ = 0): void {
  const { position: p, target: t, fov, roll, cover } = frame.camera;
  camera.position.set(p[0] + panX, p[1], p[2] + panZ);
  const fitted = cover ? coverFov(fov, cover, aspect) : fitFov(fov, layout, aspect);
  const range = frame.street > 0 ? PLAZA : BUILD;
  if (camera.fov !== fitted || camera.aspect !== aspect || camera.near !== range.near || camera.far !== range.far) {
    camera.fov = fitted;
    camera.aspect = aspect;
    camera.near = range.near;
    camera.far = range.far;
    camera.updateProjectionMatrix();
  }
  camera.lookAt(t[0] + panX, t[1], t[2] + panZ);
  camera.rotateZ(roll);
}

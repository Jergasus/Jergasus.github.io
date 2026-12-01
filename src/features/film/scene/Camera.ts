import type { PerspectiveCamera } from 'three';
import { fitFov, type FilmFrame, type Layout } from '../timeline';

/**
 * Puts the camera on the frame's pose (spec §6: one camera, no cuts). The
 * fov is fitted to the view's aspect (fitFov), and before the dive the
 * camera breathes a little on its own clock, an ambient motion that fades as
 * soon as the dolly starts (`frame.idle`, from the spike).
 */
export function applyCamera(camera: PerspectiveCamera, frame: FilmFrame, layout: Layout, aspect: number, time: number): void {
  const { position: p, target: t, fov, roll } = frame.camera;
  const idle = frame.idle;
  camera.position.set(p[0] + Math.sin(time * 0.35) * 0.25 * idle, p[1] + Math.sin(time * 0.5) * 0.08 * idle, p[2]);
  const fitted = fitFov(fov, layout, aspect);
  if (camera.fov !== fitted || camera.aspect !== aspect || camera.near !== 0.03) {
    camera.fov = fitted;
    camera.aspect = aspect;
    camera.near = 0.03;
    camera.far = 420;
    camera.updateProjectionMatrix();
  }
  camera.lookAt(t[0], t[1], t[2]);
  camera.rotateZ(roll);
}

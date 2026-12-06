import { AdditiveBlending, MathUtils, Mesh, PlaneGeometry, ShaderMaterial, type PerspectiveCamera } from 'three';
import type { FilmFrame } from '../timeline';
import { COLORSPACE, WARM_LINEAR, own, type Owned } from './common';

/*
 * Beat 2, through the glass (spec §6): a camera-locked quad that adds the
 * passage effects over the whole frame. A short flash in the window's warm
 * colour (never pure white), chromatic ripple rings spreading as we come
 * through (a fake refraction), and speed streaks at the edges. The rings and
 * the streaks are off in lite.
 */

const overlayMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uFlash: { value: 0 },
      uRing: { value: 0 },
      uStreak: { value: 0 },
      uBlue: { value: 0 },
      uAspect: { value: 1 },
      uTime: { value: 0 },
      uWarm: { value: WARM_LINEAR.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uFlash, uRing, uStreak, uBlue, uAspect, uTime;
      uniform vec3 uWarm;
      varying vec2 vUv;
      float ring(float r, float R, float w){ return exp(-pow((r - R) * w, 2.0)); }
      void main(){
        vec2 c = (vUv - 0.5) * vec2(uAspect, 1.0) * 2.0;
        float r = length(c);
        // past the glass the build stands on washi: the light there is paper, not the old blueprint's blue
        vec3 blue = vec3(0.88, 0.81, 0.66);
        vec3 col = vec3(0.0);
        // the flash: the window's warm light washing the frame, hotter at the centre
        col += uWarm * uFlash * (0.55 + 0.45 * exp(-r * 1.6));
        // chromatic ripple rings spreading out as we come through (fake refraction)
        if (uRing > 0.0001 && uRing < 0.999) {
          float R = uRing * 2.8;
          // the rings swell in (never a white blob at the centre) and fade as they spread
          float f = pow(1.0 - uRing, 1.5) * smoothstep(0.0, 0.22, uRing);
          vec3 a = vec3(ring(r, R * 1.025, 16.0), ring(r, R, 16.0), ring(r, R * 0.975, 16.0));
          vec3 b = vec3(ring(r, R * 0.6 * 1.03, 22.0), ring(r, R * 0.6, 22.0), ring(r, R * 0.6 * 0.97, 22.0));
          vec3 soft = vec3(ring(r, R * 0.9, 3.5));
          col += (a * 1.1 + b * 0.55) * f * vec3(0.95, 0.88, 0.76) + soft * f * blue * 0.25;
        }
        // speed streaks at the edges
        if (uStreak > 0.001) {
          float ang = atan(c.y, c.x) / 6.28318 + 0.5;
          float fid = ang * 420.0;
          float id = floor(fid);
          float h = fract(sin(id * 91.73) * 43758.55);
          float thin = 1.0 - smoothstep(0.0, 0.35, abs(fract(fid) - 0.5));
          float dash = smoothstep(0.7, 1.0, fract(r * 0.9 - uTime * 3.2 + h * 7.0));
          float s = step(0.9, h) * thin * smoothstep(0.55, 1.5, r) * dash;
          col += mix(uWarm, blue, uBlue) * s * uStreak * 0.45;
        }
        gl_FragColor = vec4(col, 1.0);
        ${COLORSPACE}
      }`,
  });

/**
 * The flash's weight before the glass and after it (over the dark blueprint). Before it, the pane
 * itself is the window's light: the overlay adds nothing there, because additive blending adds the
 * output's sRGB values and even a little on top of the lit pane burns the frame to white.
 */
const FLASH_BEFORE = 0;
const FLASH_AFTER = 0.9;

export interface Dive {
  update(frame: FilmFrame, time: number, camera: PerspectiveCamera, lite: boolean): void;
  dispose(): void;
}

export function createDive(camera: PerspectiveCamera): Dive {
  const owned: Owned = [];
  const material = own(owned, overlayMaterial());
  const overlay = new Mesh(own(owned, new PlaneGeometry(1, 1)), material);
  overlay.name = 'passage';
  overlay.frustumCulled = false;
  overlay.renderOrder = 1000;
  overlay.position.z = -0.1;
  camera.add(overlay);
  const u = material.uniforms;

  return {
    update(frame, time, cam, lite) {
      // Beat 5's passages (out of one window, into the next) come weighted from the frame: lighter than beat 2's.
      const flash = frame.flash * (frame.crossed ? FLASH_AFTER : FLASH_BEFORE) + frame.passage;
      const ring = lite ? 0 : frame.ripple;
      const streak = lite ? 0 : frame.streak + frame.passageStreak;
      overlay.visible = flash > 0 || (ring > 0.0001 && ring < 0.999) || streak > 0.001;
      if (!overlay.visible) return;
      // The quad covers the frustum at z = -0.1.
      const hh = 2 * 0.1 * Math.tan(MathUtils.degToRad(cam.fov / 2));
      overlay.scale.set(hh * cam.aspect * 1.02, hh * 1.02, 1);
      u.uAspect.value = cam.aspect;
      u.uTime.value = time;
      u.uFlash.value = flash;
      u.uRing.value = ring;
      u.uBlue.value = frame.crossed ? 1 : 0;
      u.uStreak.value = streak;
    },
    dispose() {
      camera.remove(overlay);
      for (const d of owned) d.dispose();
    },
  };
}

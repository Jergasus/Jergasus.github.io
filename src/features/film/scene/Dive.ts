import { AddEquation, CustomBlending, MathUtils, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, type PerspectiveCamera } from 'three';
import type { FilmFrame } from '../timeline';
import { COLORSPACE, WARM_LINEAR, own, type Owned } from './common';

/*
 * Beat 2, through the glass (spec §6): a camera-locked quad that lays the
 * passage effects over the whole frame. A short flash in the window's warm
 * colour (never pure white), chromatic ripple rings spreading as we come
 * through (a fake refraction), and speed streaks at the edges. The rings and
 * the streaks are off in lite.
 *
 * Before the glass, and in the paper story's dark paper space, the passage is light, added. Past the fly
 * build's glass it stands on washi (Task 5c), where added light only clips to white
 * (review 5c, I2): there the passage is ink, laid over the paper. One blend does
 * both: premultiplied alpha (src + dst × (1 − a)) adds light when alpha is 0 and
 * lays ink "over" when it is not, so past the glass no channel can pass the
 * paper's own value or 1.
 */

/** The passage past the glass, as ink on washi (linear): the colours it lays and the most of each it lays. */
export const PASSAGE_INK = {
  /** The window's warm light as a wash on the paper. */
  tint: [0.98, 0.66, 0.38],
  /** The rings' and streaks' ink (sumi). */
  ink: [0.02, 0.017, 0.015],
  /** The rings' fringes: a hair of vermilion out, of indigo in (the chromatic split, in ink). */
  warm: [0.32, 0.06, 0.03],
  cool: [0.04, 0.06, 0.12],
  flash: 0.38,
  ring: 0.55,
  streak: 0.6,
} as const;
const v3 = (v: readonly number[]) => `vec3(${v.map((x) => x.toFixed(3)).join(', ')})`;
const I = PASSAGE_INK;

const overlayMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
    toneMapped: false,
    uniforms: {
      uFlash: { value: 0 },
      uRing: { value: 0 },
      uStreak: { value: 0 },
      uInk: { value: 0 },
      uAspect: { value: 1 },
      uTime: { value: 0 },
      uWarm: { value: WARM_LINEAR.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uFlash, uRing, uStreak, uInk, uAspect, uTime;
      uniform vec3 uWarm;
      varying vec2 vUv;
      float ring(float r, float R, float w){ return exp(-pow((r - R) * w, 2.0)); }
      // one layer of ink "over" what is already laid (premultiplied)
      void over(inout vec3 c, inout float a, vec3 col, float k){ k = clamp(k, 0.0, 1.0); c = col * k + c * (1.0 - k); a = k + a * (1.0 - k); }
      void main(){
        vec2 c = (vUv - 0.5) * vec2(uAspect, 1.0) * 2.0;
        float r = length(c);
        float glow = 0.55 + 0.45 * exp(-r * 1.6);
        // the rings: chromatic ripples spreading out as we come through (fake refraction), swelling in, fading out
        vec3 ra = vec3(0.0), rb = vec3(0.0), soft = vec3(0.0);
        float f = 0.0;
        if (uRing > 0.0001 && uRing < 0.999) {
          float R = uRing * 2.8;
          f = pow(1.0 - uRing, 1.5) * smoothstep(0.0, 0.22, uRing);
          ra = vec3(ring(r, R * 1.025, 16.0), ring(r, R, 16.0), ring(r, R * 0.975, 16.0));
          rb = vec3(ring(r, R * 0.6 * 1.03, 22.0), ring(r, R * 0.6, 22.0), ring(r, R * 0.6 * 0.97, 22.0));
          soft = vec3(ring(r, R * 0.9, 3.5));
        }
        // the streaks at the edges
        float s = 0.0;
        if (uStreak > 0.001) {
          float ang = atan(c.y, c.x) / 6.28318 + 0.5;
          float fid = ang * 420.0;
          float id = floor(fid);
          float h = fract(sin(id * 91.73) * 43758.55);
          float thin = 1.0 - smoothstep(0.0, 0.35, abs(fract(fid) - 0.5));
          float dash = smoothstep(0.7, 1.0, fract(r * 0.9 - uTime * 3.2 + h * 7.0));
          s = step(0.9, h) * thin * smoothstep(0.55, 1.5, r) * dash;
        }
        if (uInk < 0.5) {
          // before the glass: light, added to the lit pane (alpha 0: src + dst)
          vec3 col = uWarm * uFlash * glow + (ra * 1.1 + rb * 0.55) * f * vec3(0.95, 0.88, 0.76) + soft * f * 0.2 + uWarm * s * uStreak * 0.45;
          gl_FragColor = vec4(col, 1.0);
          ${COLORSPACE}
          gl_FragColor.a = 0.0;
          return;
        }
        // past the glass, on washi: ink and a warm wash laid over the paper, never added to it
        vec3 ic = vec3(0.0);
        float ia = 0.0;
        over(ic, ia, ${v3(I.tint)}, uFlash * glow * ${I.flash.toFixed(2)});
        over(ic, ia, ${v3(I.ink)}, soft.g * f * 0.12);
        over(ic, ia, ${v3(I.warm)}, max(ra.r - ra.g, 0.0) * f * ${I.ring.toFixed(2)});
        over(ic, ia, ${v3(I.cool)}, max(ra.b - ra.g, 0.0) * f * ${I.ring.toFixed(2)});
        over(ic, ia, ${v3(I.ink)}, (ra.g + rb.g * 0.5) * f * ${I.ring.toFixed(2)});
        over(ic, ia, ${v3(I.ink)}, s * uStreak * ${I.streak.toFixed(2)});
        if (ia < 0.002) discard;
        gl_FragColor = vec4(ic / ia, ia);
        ${COLORSPACE}
        gl_FragColor.rgb *= gl_FragColor.a;
      }`,
  });

/**
 * The flash's weight before the glass and after it. Before it, the pane itself is the window's light: the
 * overlay adds nothing there, because even a little light added on top of the lit pane burns the frame to
 * white. After it, the flash is a warm wash laid over the washi (PASSAGE_INK.flash at most), never added.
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
      // past the glass the fly build stands on washi: the passage is ink there. The paper space is a dark sumi wash
      // (Paper.ts PAPER_BG): its crossing stays warm light, added (review 5c, round 2)
      u.uInk.value = frame.crossed ? 1 : 0;
      u.uStreak.value = streak;
    },
    dispose() {
      camera.remove(overlay);
      for (const d of owned) d.dispose();
    },
  };
}

import { Mesh, PlaneGeometry, ShaderMaterial, type PerspectiveCamera } from 'three';
import { COLORSPACE } from './common';

/*
 * The pond dive's crossing (Task 5f): the waterline sweeping up the view as the camera goes under (down again as it
 * rises). One camera-locked quad, drawn only while the line is on the view (no post-processing): above the line the
 * plaza as it is; below it the water's ink, a little lighter where the surface's light reaches; at the line a bright,
 * wavering meniscus over a darker band, a brief wobble of light bands under it. The scene itself turns to its
 * underwater view while the line covers it (diveTimeline.ts), so the change never shows.
 */
const material = () =>
  new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: { uCross: { value: 0 }, uFade: { value: 1 }, uTime: { value: 0 }, uAspect: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uCross, uFade, uTime, uAspect;
      varying vec2 vUv;
      void main(){
        float x = vUv.x * uAspect;
        // the line: from just under the view's foot to just over its top, wavering as it goes
        float wave = 0.022 * sin(x * 7.0 + uTime * 5.0) + 0.012 * sin(x * 17.0 - uTime * 7.3) + 0.006 * sin(x * 37.0 + uTime * 11.0);
        float line = mix(-0.12, 1.12, uCross) + wave;
        float d = vUv.y - line;                     // < 0 under the water
        float under = 1.0 - smoothstep(-0.004, 0.004, d);
        // the water beneath the line: ink, lighter toward the line (the surface's light), its bands wobbling
        float depth = clamp(-d * 1.6, 0.0, 1.0);
        float bands = 0.5 + 0.5 * sin((vUv.y + 0.03 * sin(x * 5.0 + uTime * 3.0)) * 60.0 - uTime * 8.0);
        vec3 water = mix(vec3(0.42, 0.5, 0.52), vec3(0.12, 0.16, 0.18), depth) + vec3(0.06, 0.07, 0.07) * bands * (1.0 - depth);
        // the meniscus: a bright edge, a darker band under it
        float edge = exp(-pow(d / 0.006, 2.0));
        float shadow = exp(-pow((d + 0.02) / 0.014, 2.0));
        vec3 col = mix(water, vec3(0.92, 0.95, 0.93), edge * 0.9);
        col = mix(col, vec3(0.05, 0.07, 0.08), shadow * 0.45 * under);
        float a = max(under * 0.88, edge * 0.9) * uFade;
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
        ${COLORSPACE}
      }`,
  });

export interface Waterline {
  update(cross: number, fade: number, time: number, camera: PerspectiveCamera): void;
  dispose(): void;
}

export function createWaterline(camera: PerspectiveCamera): Waterline {
  const mat = material();
  const geo = new PlaneGeometry(1, 1);
  const quad = new Mesh(geo, mat);
  quad.name = 'waterline';
  quad.frustumCulled = false;
  quad.renderOrder = 999;
  quad.position.z = -0.1;
  quad.visible = false;
  camera.add(quad);
  return {
    update(cross, fade, time, cam) {
      quad.visible = cross > 0 && fade > 0.01;
      if (!quad.visible) return;
      const hh = 2 * 0.1 * Math.tan((cam.fov * Math.PI) / 360);
      quad.scale.set(hh * cam.aspect * 1.02, hh * 1.02, 1);
      mat.uniforms.uCross.value = cross;
      mat.uniforms.uFade.value = fade;
      mat.uniforms.uTime.value = time;
      mat.uniforms.uAspect.value = cam.aspect;
    },
    dispose() {
      camera.remove(quad);
      geo.dispose();
      mat.dispose();
    },
  };
}

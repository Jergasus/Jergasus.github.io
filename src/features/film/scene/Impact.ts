import { Mesh, PlaneGeometry, ShaderMaterial, type PerspectiveCamera } from 'three';
import { COLORSPACE } from './common';

/*
 * The pond dive's crossing, seen head-on (Task 9, owner: "tirarse de cabeza, y entrar perpendicularmente"). The camera
 * goes through the surface looking straight along its normal, so the surface never sweeps up the view as a line: it
 * rushes at the lens, its skin fills the view, and the lens breaks it. A hole opens from the centre with a bright
 * ring on its rim bursting outward, the skin pushed off past the edges, the water inside it wobbling a moment (the
 * light bent by the broken surface). One camera-locked quad, drawn only around the crossing (no post-processing).
 * The scene turns to its underwater view while the skin covers it, so the change never shows. On the way back the
 * same break, from below (`uUp`): the bright skin of the surface lit from above, broken from beneath.
 */
const material = () =>
  new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: { uT: { value: -1 }, uUp: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uT, uUp, uTime, uAspect;
      varying vec2 vUv;
      void main(){
        vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
        // 0 at the centre .. 1 at a corner, the rim's edge a little uneven (the water breaks, not a circle cut)
        float ang = atan(p.y, p.x);
        float r = length(p) / (0.5 * length(vec2(uAspect, 1.0)));
        r *= 1.0 + 0.035 * sin(ang * 7.0 + 1.3) + 0.02 * sin(ang * 13.0 - 0.7);
        // the skin: in over the last tenth of a second as it rushes at the lens, then broken from the centre
        float t = uT;
        float before = smoothstep(-0.11, 0.0, t);
        float k = clamp(t / 0.34, 0.0, 1.0);
        float R = (1.0 - (1.0 - k) * (1.0 - k) * (1.0 - k)) * 1.3;            // fast, then slowing
        float hole = t <= 0.0 ? 0.0 : 1.0 - smoothstep(R - 0.05, R + 0.02, r);
        float skin = before * (1.0 - hole);
        // what the skin is: the pond's water seen at the lens (from above), or its lit surface (from below)
        vec3 water = mix(vec3(0.62, 0.7, 0.69), vec3(0.88, 0.92, 0.9), uUp);
        // the sheen growing toward the centre as it comes: the lens about to touch
        vec3 col = mix(water, vec3(0.95, 0.97, 0.96), 0.35 * before * (1.0 - r));
        float a = skin * 0.97;
        // the rim: a bright ring bursting outward, thinning as it goes
        float rim = t <= 0.0 ? 0.0 : exp(-pow((r - R) / (0.028 + 0.05 * k), 2.0)) * (1.0 - 0.65 * k);
        col = mix(col, vec3(0.98, 0.99, 0.98), rim);
        a = max(a, rim * 0.95);
        // inside the hole, a moment: the light bent by the broken surface, rings of it wobbling outward
        float inside = hole * (1.0 - smoothstep(0.06, 0.26, t));
        float wob = 0.5 + 0.5 * sin(r * 20.0 - t * 30.0 + 0.35 * sin(ang * 3.0 + uTime * 2.0));
        vec3 bent = mix(water * 0.85, vec3(0.9, 0.94, 0.92), wob);
        col = mix(col, bent, inside * (1.0 - rim));
        a = max(a, inside * (0.05 + 0.1 * wob) * (1.0 - r * 0.6));
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
        ${COLORSPACE}
      }`,
  });

export interface Impact {
  /** t: s since the surface was broken (negative before: the skin coming); up: from below (the way back). */
  update(t: number, up: boolean, time: number, camera: PerspectiveCamera): void;
  dispose(): void;
}

/** Shown from this long before the crossing to this long after it (s). */
export const IMPACT_SPAN = [-0.11, 0.45] as const;

export function createImpact(camera: PerspectiveCamera): Impact {
  const mat = material();
  const geo = new PlaneGeometry(1, 1);
  const quad = new Mesh(geo, mat);
  quad.name = 'impact';
  quad.frustumCulled = false;
  quad.renderOrder = 999;
  quad.position.z = -0.1;
  quad.visible = false;
  camera.add(quad);
  return {
    update(t, up, time, cam) {
      quad.visible = t > IMPACT_SPAN[0] && t < IMPACT_SPAN[1];
      if (!quad.visible) return;
      const hh = 2 * 0.1 * Math.tan((cam.fov * Math.PI) / 360);
      quad.scale.set(hh * cam.aspect * 1.02, hh * 1.02, 1);
      mat.uniforms.uT.value = t;
      mat.uniforms.uUp.value = up ? 1 : 0;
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

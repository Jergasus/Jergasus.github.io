import { AdditiveBlending, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3, type PerspectiveCamera } from 'three';
import { LAYOUTS, nextPageCentre, pageCentre, type FilmFrame, type Layout } from '../timeline';
import { COLORSPACE, WARM_LINEAR } from './common';

/*
 * Beat 4, the built site is explorable (owner, 2026-12-01): a soft warm
 * outline glows around the finished page and breathes gently, brighter while
 * a mouse is over it, and a click or a tap on the page opens the real site
 * (Film.tsx, LiveSite.tsx). Its strength is `frame.explore` (a pure function
 * of p); the breathing and the hover are ambient, layered on here. Each
 * frame it also writes the page's rectangle on screen: where a tap counts,
 * and where the real site opens on a desktop.
 */

/** In front of the settled pieces (the deepest sits at 0.75 · 0.04 + 0.02). */
const Z = 0.07;

const glowMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uSize: { value: new Vector2(1, 1) },
      uMargin: { value: 0.3 },
      uLine: { value: 0.02 },
      uHalo: { value: 0.18 },
      uColor: { value: new Vector3(WARM_LINEAR.r, WARM_LINEAR.g, WARM_LINEAR.b) },
      uStrength: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec2 uSize; uniform float uMargin, uLine, uHalo, uStrength; uniform vec3 uColor;
      varying vec2 vUv;
      void main(){
        vec2 p = (vUv - 0.5) * (uSize + 2.0 * uMargin);
        vec2 q = abs(p) - 0.5 * uSize;
        // Signed distance to the page's edge: negative inside, positive outside.
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        float line = exp(-abs(d) / uLine);
        // The halo dies out before the plane's edge (sRGB output lifts faint values: no box shows).
        float halo = exp(-max(d, 0.0) / uHalo) * step(0.0, d) * (1.0 - smoothstep(0.35 * uMargin, uMargin, d));
        gl_FragColor = vec4(uColor * (line * 0.7 + halo * 0.06) * uStrength, 1.0);
        ${COLORSPACE}
      }`,
  });

export interface Explore {
  mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  setLayout(layout: Layout): void;
  /** `disarm` (0..1, beat 4's layers parting) brightens the outline with the hover. */
  update(
    frame: FilmFrame,
    time: number,
    hover: boolean,
    disarm: number,
    camera: PerspectiveCamera,
    view: { width: number; height: number },
    out: { x: number; y: number; width: number; height: number },
  ): void;
  dispose(): void;
}

export function createExplore(initial: Layout): Explore {
  const geometry = new PlaneGeometry(1, 1);
  const material = glowMaterial();
  const mesh = new Mesh(geometry, material);
  mesh.name = 'explore';
  mesh.renderOrder = 40;
  mesh.frustumCulled = false;
  mesh.visible = false;

  const centre = new Vector3();
  const corner = new Vector3();
  const tmp: [number, number, number] = [0, 0, 0];
  const page = { w: 1, h: 1 };
  let hoverMix = 0;
  let last = 0;
  let layoutNow: Layout = initial;
  let placed = -1;

  /** The explorable page of a case: beat 4's built page (0) or beat 5's unfolded one (1). */
  const place = (layout: Layout, which = 0) => {
    layoutNow = layout;
    placed = which;
    const L = LAYOUTS[layout];
    page.w = L.page.w;
    page.h = L.page.h;
    if (which === 1) nextPageCentre(layout, tmp);
    else pageCentre(layout, tmp);
    centre.set(tmp[0], tmp[1], tmp[2] + Z);
    const margin = 0.06 * page.h;
    mesh.position.copy(centre);
    mesh.scale.set(page.w + 2 * margin, page.h + 2 * margin, 1);
    const u = material.uniforms;
    u.uSize.value.set(page.w, page.h);
    u.uMargin.value = margin;
    u.uLine.value = 0.0035 * page.h;
    u.uHalo.value = 0.022 * page.h;
  };

  /** The page's rectangle on screen: its four corners through the camera. */
  const project = (camera: PerspectiveCamera, view: { width: number; height: number }, out: { x: number; y: number; width: number; height: number }) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < 4; i++) {
      corner.set(centre.x + (i & 1 ? 0.5 : -0.5) * page.w, centre.y + (i & 2 ? 0.5 : -0.5) * page.h, centre.z).project(camera);
      const x = ((corner.x + 1) / 2) * view.width;
      const y = ((1 - corner.y) / 2) * view.height;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    out.x = x0;
    out.y = y0;
    out.width = x1 - x0;
    out.height = y1 - y0;
  };

  place(initial);

  return {
    mesh,
    setLayout: (layout) => place(layout, placed < 0 ? 0 : placed),
    update(f, time, hover, disarm, camera, view, out) {
      if (f.exploreCase !== placed) place(layoutNow, f.exploreCase);
      camera.updateMatrixWorld();
      project(camera, view, out);
      // The hover brightens over ~150 ms (ambient, not story state).
      const dt = Math.min(Math.max(time - last, 0), 0.1);
      last = time;
      hoverMix += ((hover ? 1 : 0) - hoverMix) * Math.min(1, dt * 12);
      const breathe = 0.55 + 0.3 * (0.5 + 0.5 * Math.sin(time * 2.1));
      const strength = f.explore * (breathe + 0.6 * hoverMix + 0.15 * disarm);
      material.uniforms.uStrength.value = strength;
      mesh.visible = strength > 0.002;
    },
    dispose() {
      material.dispose();
      geometry.dispose();
    },
  };
}

import { Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3, type PerspectiveCamera } from 'three';
import { LAYOUTS, nextPageCentre, pageCentre, type FilmFrame, type Layout } from '../timeline';
import { NOISE2_GLSL } from '../ink/noise';
import { COLORSPACE } from './common';

/*
 * Beat 4, the built site is explorable (owner, 2026-12-01; in ink, §8i): an
 * ink-wash border, a brush line with a soft wash bleeding out from it and a
 * paper rim that keeps it readable on a dark ground too, breathes gently
 * around the finished page, stronger while a mouse is over it, and a click or a tap on the page opens the real site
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
    toneMapped: false,
    uniforms: {
      uSize: { value: new Vector2(1, 1) },
      uMargin: { value: 0.3 },
      uLine: { value: 0.02 },
      uHalo: { value: 0.18 },
      uColor: { value: new Vector3(0.006, 0.005, 0.004) },
      uStrength: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec2 uSize; uniform float uMargin, uLine, uHalo, uStrength; uniform vec3 uColor;
      varying vec2 vUv;
      ${NOISE2_GLSL}
      void main(){
        vec2 p = (vUv - 0.5) * (uSize + 2.0 * uMargin);
        vec2 q = abs(p) - 0.5 * uSize;
        // Signed distance to the page's edge: negative inside, positive outside; the brush wanders a little.
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) + (vnoise2(p * 6.0) - 0.5) * uLine * 1.2;
        // the brush line, thick and thin, dry in places
        float press = 0.7 + 0.6 * vnoise2(p * 2.3);
        float line = exp(-abs(d) / (uLine * press)) * (0.75 + 0.25 * step(0.25, vnoise2(p * 60.0)));
        // the wash bleeding out from it, dying before the plane's edge (no box shows)
        float wash = exp(-max(d, 0.0) / uHalo) * step(0.0, d) * (1.0 - smoothstep(0.35 * uMargin, uMargin, d));
        // a paper rim just outside the line: it reads on the ink-dark ground of the paper build too
        float rim = exp(-pow((d - uLine * 2.2) / (uLine * 0.9), 2.0));
        vec3 col = mix(vec3(0.88, 0.81, 0.66), uColor, (line + wash * 0.6) / max(line + rim * 0.6 + wash * 0.6, 1e-4));
        float a = clamp(line * 0.95 + rim * 0.45 + wash * 0.18, 0.0, 1.0) * uStrength;
        gl_FragColor = vec4(col, a);
        ${COLORSPACE}
      }`,
  });

export interface Explore {
  mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  setLayout(layout: Layout): void;
  /** An explorable page's height over its width, from its shot (the unfolded sheet, 1: Paper.ts setBlank). */
  setRatio(which: number, ratio: number): void;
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
  /** Each explorable page's height over its width when its shot sets it (the unfolded sheet: Paper.ts), else the layout's. */
  const ratios: (number | undefined)[] = [];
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
    page.h = ratios[which] ? L.page.w * ratios[which]! : L.page.h;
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
    setRatio(which, ratio) {
      ratios[which] = ratio;
      if (placed === which) place(layoutNow, which);
    },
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

import { Color, DataTexture, DoubleSide, Group, Mesh, PlaneGeometry, RGBAFormat, ShaderMaterial, Vector2, Vector3, Vector4, type Texture } from 'three';
import { LAYOUTS, MAX_FOLDS, PAPER, PIECE_COUNT, PIECE_NAMES, nextPageCentre, type FilmFrame, type Layout } from '../timeline';
import type { Rect, Shot } from './Build';
import { NOISE2_GLSL } from '../ink/noise';
import { COLORSPACE, own, type Owned } from './common';

/*
 * Beat 5's build (spec §6): the next site arrives as a folded sheet of paper
 * and unfolds, so the second build never repeats the first's fly-in. A small
 * packet rises into place; its side flaps open (a letter fold in three
 * columns); its folds open top to bottom like an accordion; then the pieces of
 * the site (the same slices as beat 3) flop down into their slots like pasted
 * paper flaps. The print starts as ink on warm paper and comes alive as the
 * real site's colours once it settles. Clay and warm palette, no realism
 * overkill (3d-paper-material, kept to its cheap parts): a faint tooth,
 * a back that is blank paper, creases that shade with the fold. All of it is
 * the frame's (a function of p): the fold angles are computed here per frame
 * and the vertex shader folds the sheet.
 *
 * In ink (Task 5c, spec §8i) the sheet is washi: a soft clouded tone (no fibre
 * strokes: Task 9), deckled edges, a little light through it (the print ghosts on its
 * back), and on the wrapping (the back, outside while it is folded) a few
 * brush marks and a vermilion seal. The ground behind it is a sumi wash.
 */

const PAPER_TINT = new Color('#f5efe3');
const PAPER_BACK = new Color('#ece4d4');
/** The warm key on the paper (from the upper left, in front). */
const KEY = new Vector3(-0.45, 0.55, 0.7).normalize();
/** How far a fold closes (π would stack the strips exactly: a little open, they fan like real paper). */
const CLOSED = Math.PI * 0.94;
const STRIPS = MAX_FOLDS + 1;

const NOISE = /* glsl */ `
  ${NOISE2_GLSL}
  // The sheet's tone: a soft, low-frequency clouding plus a fine tooth, both isotropic (no fibre marks: owner, Task 9).
  float tooth(vec2 p){
    return 0.7 * vnoise2(p * 6.0) + 0.3 * vnoise2(p * 140.0);
  }
  // The deckle: a sheet's edge torn along its fibres (1 inside, 0 past the ragged edge).
  float deckle(vec2 uv, vec2 size){
    vec2 e = min(uv, 1.0 - uv) * size;
    float rag = (vnoise2(uv * vec2(60.0, 90.0)) - 0.5) * 0.028 + (vnoise2(uv * 220.0) - 0.5) * 0.006;
    return smoothstep(0.0, 0.03, min(e.x, e.y) + rag);
  }`;

/** The shading both the sheet and the pieces share: paper and ink, the fold's light, the print alive at the end. */
const SHADE = /* glsl */ `
  uniform sampler2D uMap; uniform vec3 uPaper, uBack, uKey; uniform float uInk, uOpacity, uEdge, uDim, uPrint;
  varying vec2 vUv; varying vec3 vWorld; varying float vCrease;
  ${NOISE}
  vec3 shade(vec2 uv, bool hole){
    // Until the site's shot is in (a deep link straight to beat 5), the paper folds blank; then the print fades in.
    vec3 print = mix(vec3(1.0), texture2D(uMap, uv).rgb, uPrint);
    float tone = tooth(uv * vec2(3.0, 5.0));
    // the mirrored print's derivatives taken here, in uniform control flow (the back's fetch is inside a branch)
    vec2 dux = dFdx(uv), duy = dFdy(uv);
    vec3 col;
    if (gl_FrontFacing) {
      vec3 paper = uPaper * (0.96 + 0.06 * tone);
      col = hole ? paper * 0.97 : mix(paper * mix(vec3(1.0), print, 0.88), print, uInk);
    } else {
      // the back (only where it faces the camera, review 5c m5): washi, a ghost of the print showing through it,
      // and the wrapping's brush marks and seal
      vec3 back = uBack * (0.95 + 0.07 * tone);
      back = mix(back, back * mix(vec3(1.0), textureGrad(uMap, vec2(1.0 - uv.x, uv.y), vec2(-dux.x, dux.y), vec2(-duy.x, duy.y)).rgb, uPrint), 0.12);
      float stroke = smoothstep(0.035, 0.0, abs(uv.y - 0.36 - (uv.x - 0.5) * 0.18 - (vnoise2(uv * 9.0) - 0.5) * 0.03))
        * smoothstep(0.12, 0.2, uv.x) * smoothstep(0.88, 0.8, uv.x) * (0.55 + 0.45 * step(0.3, vnoise2(vec2(uv.x * 300.0, uv.y * 20.0))));
      back = mix(back, vec3(0.012, 0.01, 0.009), stroke * 0.85);
      vec2 sq = abs(uv - vec2(0.62, 0.58)) * vec2(1.0, 0.62);
      float seal = step(max(sq.x, sq.y), 0.045 + (vnoise2(uv * 180.0) - 0.5) * 0.004);
      float glyph = step(0.55, vnoise2(uv * 160.0)) * step(max(sq.x, sq.y), 0.036);
      col = mix(back, vec3(0.62, 0.07, 0.03) * (0.85 + 0.15 * vnoise2(uv * 300.0)), seal * (1.0 - glyph * 0.85));
    }
    // Each facet's own normal (the folds are flat panels), toward the camera.
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    float light = 0.62 + 0.38 * max(dot(n, uKey), 0.0);
    float settled = uInk;
    col *= mix(light * (1.0 - 0.32 * vCrease), 1.0, settled);
    // The fold lines stay, faintly, once it is flat (paper remembers).
    col *= 1.0 - 0.035 * vCrease * (1.0 - 0.6 * settled);
    // The hover: the edges warm a little as the flaps lift.
    vec2 e = min(uv, 1.0 - uv);
    col += vec3(1.0, 0.72, 0.42) * exp(-min(e.x * 1.6, e.y) * 40.0) * uEdge * 0.35;
    // Dimmed by the colour, never by the opacity (stacked flaps would show through each other).
    return col * uDim;
  }`;

/** The sheet: a page folded in three columns and in strips, unfolded by the frame. */
const sheetMaterial = (map: Texture) =>
  new ShaderMaterial({
    side: DoubleSide,
    transparent: true,
    toneMapped: false,
    uniforms: {
      uMap: { value: map },
      uPrint: { value: 1 },
      uPaper: { value: PAPER_TINT.clone() },
      uBack: { value: PAPER_BACK.clone() },
      uKey: { value: KEY.clone() },
      uInk: { value: 0 },
      uOpacity: { value: 1 },
      uEdge: { value: 0 },
      uDim: { value: 1 },
      uSize: { value: new Vector2(1, 1) },
      uStrips: { value: 2 },
      uAngle: { value: new Array(STRIPS).fill(0) },
      uHinge: { value: Array.from({ length: STRIPS }, () => new Vector2()) },
      uFold: { value: new Array(STRIPS).fill(0) },
      uFlap: { value: new Vector2() },
      uHoles: { value: Array.from({ length: PIECE_COUNT }, () => new Vector4(2, 2, 2, 2)) },
    },
    vertexShader: /* glsl */ `
      uniform vec2 uSize; uniform float uStrips; uniform float uAngle[${STRIPS}]; uniform vec2 uHinge[${STRIPS}];
      uniform float uFold[${STRIPS}]; uniform vec2 uFlap;
      varying vec2 vUv; varying vec3 vWorld; varying float vCrease;
      void main(){
        vUv = uv;
        float s = uSize.y / uStrips;
        float d = uSize.y * 0.5 - position.y;
        int i = int(clamp(floor(d / s + 1e-4), 0.0, uStrips - 1.0));
        float t = d - float(i) * s;
        // The letter fold: the side columns turn about their hinges, over the front.
        float hx = uSize.x / 6.0;
        float x = position.x;
        float z = 0.0;
        if (x < -hx) { float dx = x + hx; x = -hx + dx * cos(uFlap.x); z = -dx * sin(uFlap.x); }
        if (x > hx) { float dx = x - hx; x = hx + dx * cos(uFlap.y); z = dx * sin(uFlap.y) + 0.004 * step(0.01, uFlap.y); }
        // The accordion: strip i hangs from its hinge at its own angle.
        float a = uAngle[i];
        vec3 dir = vec3(0.0, -cos(a), sin(a));
        vec3 nrm = vec3(0.0, sin(a), cos(a));
        vec3 p = vec3(x, uSize.y * 0.5 + uHinge[i].x, uHinge[i].y) + dir * t + nrm * z;
        // How folded the nearest hinge is, fading into the strip: the crease's shade.
        float above = uFold[i] * exp(-t / (0.22 * s));
        float below = (i < int(uStrips) - 1 ? uFold[i + 1] : 0.0) * exp(-(s - t) / (0.22 * s));
        vCrease = max(above, below);
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec4 uHoles[${PIECE_COUNT}]; uniform vec2 uSize;
      ${SHADE}
      void main(){
        vec2 img = vec2(vUv.x, 1.0 - vUv.y);
        bool hole = false;
        for (int k = 0; k < ${PIECE_COUNT}; k++) {
          vec4 h = uHoles[k];
          if (img.x > h.x && img.x < h.z && img.y > h.y && img.y < h.w) hole = true;
        }
        // washi's deckled edge, ragged where it thins
        float dk = deckle(vUv, uSize / max(uSize.x, uSize.y));
        if (dk < 0.02) discard;
        gl_FragColor = vec4(shade(vUv, hole), uOpacity * dk);
        ${COLORSPACE}
      }`,
  });

/** A piece: a paper flap with its slice of the site printed on it, hinged at its top edge. */
const pieceMaterial = (map: Texture, rect: Rect) =>
  new ShaderMaterial({
    side: DoubleSide,
    transparent: true,
    toneMapped: false,
    uniforms: {
      uMap: { value: map },
      uPrint: { value: 1 },
      uRect: { value: new Vector4(...rect) },
      uPaper: { value: PAPER_TINT.clone() },
      uBack: { value: PAPER_BACK.clone() },
      uKey: { value: KEY.clone() },
      uInk: { value: 0 },
      uOpacity: { value: 0 },
      uEdge: { value: 0 },
      uDim: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vWorld; varying float vCrease;
      void main(){ vUv = uv; vCrease = 0.0; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec4 uRect;
      ${SHADE}
      void main(){
        vec2 img = vec2(mix(uRect.x, uRect.z, vUv.x), mix(uRect.w, uRect.y, vUv.y));
        float dk = deckle(vUv, vec2(1.0));
        if (dk < 0.02) discard;
        gl_FragColor = vec4(shade(vec2(img.x, 1.0 - img.y), false), uOpacity * dk);
        ${COLORSPACE}
      }`,
  });

/** The space behind the page: a sumi wash, mottled, a softer pool of it where the page hangs. */
const backdropMaterial = () =>
  new ShaderMaterial({
    depthWrite: false,
    toneMapped: false,
    uniforms: { uLight: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uLight; varying vec2 vUv;
      ${NOISE}
      void main(){
        vec2 c = (vUv - vec2(0.5, 0.53)) * vec2(1.7, 1.0);
        float pool = exp(-dot(c, c) * 110.0);
        vec3 edge = vec3(0.012, 0.01, 0.008);
        vec3 wash = vec3(0.075, 0.062, 0.045);
        float mottle = 0.8 + 0.35 * vnoise2(vUv * vec2(7.0, 4.0)) + 0.1 * vnoise2(vUv * vec2(90.0, 50.0));
        vec3 col = mix(edge, wash, pool * uLight) * mottle;
        gl_FragColor = vec4(col, 1.0);
        ${COLORSPACE}
      }`,
  });

/** Its clear colour, linear (the backdrop's edge). */
export const PAPER_BG = new Color(0.012, 0.01, 0.008);

interface Sheet {
  group: Group;
  sheet: Mesh<PlaneGeometry, ShaderMaterial>;
  pieces: { mesh: Mesh<PlaneGeometry, ShaderMaterial>; top: number }[];
  owned: Owned;
}

export interface Paper {
  group: Group;
  layout: Layout | null;
  /**
   * The page for a layout: blank paper folded from the slices alone, until `setShot` brings its print. `ratio` is its
   * shot's height over its width (fix round 1, m6: a shot cropped to its page's content makes a shorter sheet, at the
   * layout's width and distance); the layout's own page when absent.
   */
  setBlank(layout: Layout, slices: Shot['slices'], ratio?: number): void;
  /** The site's shot: on the same layout's page, the print fades in (no rebuild). */
  setShot(layout: Layout, shot: Shot, ratio?: number): void;
  /** `disarm` 0..1: the visitor's hover over the explorable page lifts its flaps a little (interaction state). `time`: the scene's clock (the print's fade). */
  update(frame: FilmFrame, disarm: number, time: number): void;
  /** Shows everything once, so the renderer can compile it ahead of the dive. */
  showAll(on: boolean): void;
  dispose(): void;
}

export function createPaper(): Paper {
  const owned: Owned = [];
  const group = new Group();
  group.name = 'paper';
  group.visible = false;
  const backdrop = new Mesh(own(owned, new PlaneGeometry(1, 1)), own(owned, backdropMaterial()));
  backdrop.renderOrder = -2;
  group.add(backdrop);

  let page: Sheet | null = null;
  const centre: [number, number, number] = [0, 0, 0];

  /** The sheet's height as built (its shot's ratio at the layout's width). */
  let sheetH = 1;
  let ratioKey = 0;
  const make = (layout: Layout, shot: Shot, ratio?: number): Sheet => {
    const { w } = LAYOUTS[layout].page;
    const h = ratio ? w * ratio : LAYOUTS[layout].page.h;
    sheetH = h;
    const strips = PAPER[layout].folds + 1;
    const pageOwned: Owned = [];
    const g = new Group();
    const geometry = own(pageOwned, new PlaneGeometry(w, h, 3 * 4, strips * 6));
    const material = own(pageOwned, sheetMaterial(shot.texture));
    material.uniforms.uSize.value.set(w, h);
    material.uniforms.uStrips.value = strips;
    PIECE_NAMES.forEach((name, i) => material.uniforms.uHoles.value[i].set(...shot.slices[name]));
    const sheet = new Mesh(geometry, material);
    sheet.frustumCulled = false;
    sheet.renderOrder = 5;
    g.add(sheet);
    const pieces = PIECE_NAMES.map((name, i) => {
      const r = shot.slices[name];
      const pw = (r[2] - r[0]) * w;
      const ph = (r[3] - r[1]) * h;
      // Hinged at its top edge: the geometry hangs below its origin.
      const geo = own(pageOwned, new PlaneGeometry(pw, ph));
      geo.translate(0, -ph / 2, 0);
      const mesh = new Mesh(geo, own(pageOwned, pieceMaterial(shot.texture, r)));
      mesh.position.set(((r[0] + r[2]) / 2 - 0.5) * w, (0.5 - r[1]) * h, 0.012);
      mesh.renderOrder = 6 + i;
      g.add(mesh);
      return { mesh, top: r[1] };
    });
    return { group: g, sheet, pieces, owned: pageOwned };
  };

  const angles = new Array<number>(STRIPS).fill(0);
  const blank = own(owned, new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat));
  blank.needsUpdate = true;
  /** The print: 0 on blank paper; it fades to 1 from `printFrom` (the scene's clock, -1: on the next frame). */
  let printed = false;
  let printFrom = -1;
  let slicesKey = '';
  const materials = (): ShaderMaterial[] => (page ? [page.sheet.material, ...page.pieces.map((p) => p.mesh.material)] : []);
  const build = (layout: Layout, shot: Shot, ratio?: number) => {
    if (page) {
      group.remove(page.group);
      for (const d of page.owned) d.dispose();
    }
    page = make(layout, shot, ratio);
    ratioKey = ratio ?? 0;
    api.layout = layout;
    slicesKey = JSON.stringify(shot.slices);
    group.add(page.group);
    nextPageCentre(layout, centre);
    const { w, h } = LAYOUTS[layout].page;
    backdrop.position.set(centre[0], centre[1], centre[2] - 9);
    backdrop.scale.set(w * 14 + 60, h * 10 + 30, 1);
  };

  const api: Paper = {
    group,
    layout: null,
    setBlank(layout, slices, ratio) {
      build(layout, { texture: blank, slices }, ratio);
      printed = false;
      for (const m of materials()) m.uniforms.uPrint.value = 0;
    },
    setShot(layout, shot, ratio) {
      if (!page || api.layout !== layout || slicesKey !== JSON.stringify(shot.slices) || ratioKey !== (ratio ?? 0)) build(layout, shot, ratio);
      else for (const m of materials()) m.uniforms.uMap.value = shot.texture;
      // A page shown blank fades its print in; one built straight from the shot is printed already.
      printFrom = printed || materials()[0].uniforms.uPrint.value === 1 ? -2 : -1;
      printed = true;
      if (printFrom === -2) for (const m of materials()) m.uniforms.uPrint.value = 1;
    },
    update(f, disarm, time) {
      group.visible = f.paper && page !== null;
      if (!group.visible || !page || !api.layout) return;
      if (printed && printFrom !== -2) {
        if (printFrom < 0) printFrom = time;
        const print = Math.min((time - printFrom) / 0.5, 1);
        for (const m of materials()) m.uniforms.uPrint.value = print;
        if (print >= 1) printFrom = -2;
      }
      const h = sheetH;
      const strips = PAPER[api.layout].folds + 1;
      const s = h / strips;
      const dim = 1 - 0.65 * f.placeholder;

      // The packet rises into place (its top edge is the page's), turning square to the camera.
      const away = 1 - f.paperIn;
      const g = page.group;
      g.position.set(centre[0], centre[1] - 0.9 * h * away * away, centre[2] + 1.4 * away);
      g.rotation.set(0.25 * away, 0, -0.35 * away);

      // The flaps (the right one a little after the left), then each fold.
      const mu = page.sheet.material.uniforms;
      mu.uFlap.value.set((1 - Math.min(f.flaps * 1.25, 1)) * CLOSED, (1 - Math.max(Math.min(f.flaps * 1.25 - 0.25, 1), 0)) * CLOSED);
      // Strip 0 hangs straight; each fold turns the next strip back (alternately) by what is still closed.
      let a = 0;
      let y = 0;
      let z = 0;
      for (let i = 0; i < STRIPS; i++) {
        if (i > 0) {
          const closed = i - 1 < strips - 1 ? (1 - f.folds[i - 1]) * CLOSED : 0;
          mu.uFold.value[i] = i - 1 < strips - 1 ? 1 - f.folds[i - 1] : 0;
          y += -Math.cos(angles[i - 1]) * s;
          z += Math.sin(angles[i - 1]) * s;
          a += i % 2 === 1 ? closed : -closed;
        } else mu.uFold.value[0] = 0;
        angles[i] = a;
        mu.uAngle.value[i] = a;
        mu.uHinge.value[i].set(y, z + 0.002 * i * (1 - f.unfold));
      }
      mu.uInk.value = f.ink;
      mu.uOpacity.value = Math.min(f.paperIn * 3, 1);
      mu.uDim.value = dim;
      mu.uEdge.value = 0;

      for (let i = 0; i < PIECE_COUNT; i++) {
        const { mesh } = page.pieces[i];
        const pop = f.pop[i];
        const u = mesh.material.uniforms;
        mesh.visible = pop > 0;
        // Folded up over the page (its blank back to us), it flops down into its slot; the hover lifts it a little.
        mesh.rotation.x = -(1 - Math.min(pop, 1)) * 2.7 - 0.32 * disarm;
        mesh.position.z = 0.012 + Math.max(pop - 1, 0) * 0.25 + 0.06 * disarm;
        u.uOpacity.value = Math.min(pop * 6, 1);
        u.uDim.value = dim;
        u.uInk.value = f.ink;
        u.uEdge.value = disarm;
      }
      (backdrop.material as ShaderMaterial).uniforms.uLight.value = (0.4 + 0.6 * f.paperIn) * (f.placeholder > 0 ? dim : 1);
    },
    showAll(on) {
      group.visible = on;
      if (page) for (const { mesh } of page.pieces) mesh.visible = on;
    },
    dispose() {
      if (page) for (const d of page.owned) d.dispose();
      for (const d of owned) d.dispose();
    },
  };
  return api;
}

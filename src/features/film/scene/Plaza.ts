import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  TextureLoader,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { BASIS_PATH, PLAZA_BASE, envFiles, initialFiles, tierOf } from '../plazaFiles';
import type { Layout } from '../timeline';
import { createPond, pondGLSL, type Pond, type PondEnvMeta, type PondMeta } from './Pond';

/*
 * The plaza in real time (spec §8g/§8h): ported from the Task 4b prototype
 * (art/realtime/plaza/main.js), from the same Blender scene as the journey's
 * Cycles frames, so the journey's last frame and this plaza are the same
 * picture (the hand-off).
 *
 * At rest the hand-off camera sees the backdrop PLATE: a Cycles render of
 * everything that is not a stall, projected from that camera onto a depth
 * proxy, so every pixel lands where Cycles put it. Over it, in front: the
 * stalls (their own geometry with a Cycles bake, KTX2), the pond's water and
 * koi, the lanterns' live glow. That is the first load (≤ 1.5 MB on a phone).
 *
 * The hub pans far, which no single projection survives, so the pan
 * ENVIRONMENT loads once the plaza has taken over and takes over as soon as
 * the camera moves (the plate fades out over its first metre; until the
 * environment is in, the plate stays):
 *   ground  top-down Cycles renders of the paving and the forest floor on a height field
 *   far     eight Cycles views from above the plaza centre on their depth proxies
 *   trees   impostor cards (8 Cycles views each, blended by the camera's azimuth)
 *   props   lanterns, benches, basin, crates... baked like the stalls; the pond's
 *           basin; the enclosure's shrub ring
 * Everything is display-referred AgX output already, so no material is tone
 * mapped. The prototype drew the stalls in a second pass over the plate; here
 * one scene keeps that order: the environment opaque, then the plate
 * (transparent, no depth test), then the front (transparent too, so it
 * sorts after the plate, but depth-tested against the environment).
 */

/** The forest haze behind the trees: what a cut depth jump in the far views reveals. */
export const PLAZA_BG = new Color().setRGB(0.5, 0.54, 0.55, SRGBColorSpace);

const ORDER = { plate: 10, front: 20, glow: 30 } as const;

type V3 = [number, number, number];

interface ViewMeta {
  position: V3;
  target: V3;
  up: V3;
  tan: [number, number];
  grid: [number, number];
  grid_tan: [number, number];
}

interface LayoutMeta extends ViewMeta {
  over: [number, number];
}

interface PlazaMeta {
  depth: { min: number; max: number };
  layouts: Record<Layout, LayoutMeta>;
  glows: V3[];
  pond?: PondMeta;
  pondenv?: PondEnvMeta;
  env: { right: V3; fwd: V3; near_r: number };
  sun: V3;
  bake: { ring?: number; pond?: number };
}

interface EnvMeta {
  far: { views: (ViewMeta & { k: number })[] };
  impostors: { types: { kind: string; instances: [number, number, number, number, number][] }[] };
  ground: { plaza: { extent: number }; ring: { extent: number; grid: number; half: number } };
}

/* ---------------------------------------------------------------- loading */

const url = (f: string) => `${PLAZA_BASE}/${f}`;

async function fetchOk(f: string): Promise<Response> {
  const r = await fetch(url(f));
  if (!r.ok) throw new Error(`${f}: ${r.status}`);
  return r;
}
const json = <T>(f: string) => fetchOk(f).then((r) => r.json() as Promise<T>);
const bin = (f: string) => fetchOk(f).then((r) => r.arrayBuffer());

interface Loaders {
  ktx2: KTX2Loader;
  image: TextureLoader;
  gltf: GLTFLoader;
}

function loaders(gl: WebGLRenderer): Loaders {
  const ktx2 = new KTX2Loader().setTranscoderPath(BASIS_PATH).detectSupport(gl);
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return { ktx2, image: new TextureLoader(), gltf };
}

/** A texture by its file: KTX2 (the baked maps, the cards) or an image (the photographic layers), sRGB. */
function texture(L: Loaders, f: string): Promise<Texture> {
  const loader = f.endsWith('.ktx2') ? L.ktx2 : L.image;
  return loader.loadAsync(url(f)).then((t: Texture) => {
    t.colorSpace = SRGBColorSpace;
    return t;
  });
}
const glb = (L: Loaders, f: string): Promise<GLTF> => L.gltf.loadAsync(url(f));

/* ---------------------------------------------------------------- the edge fog */

/*
 * One haze for every environment layer (far views, ground, cards): it grows with the horizontal distance
 * past the plaza's walls (a rectangle, so its corners stay clear) and is thickest low down, where the hill
 * falls away. At the hand-off the plate covers all of it, so the hand-off frame does not change.
 */
const FOG_GLSL = /* glsl */ `
  uniform vec3 uFogColor; uniform vec2 uFogR; uniform float uFogMax; uniform vec3 uFogRight, uFogFwd; uniform vec2 uFogHalf;
  vec3 edgeFog(vec3 col, vec3 w) {
    vec2 ab = abs(vec2(dot(w, uFogRight), dot(w, uFogFwd))) - uFogHalf;
    float r = length(max(ab, 0.0));
    float low = 1.0 - 0.45 * smoothstep(4.0, 30.0, w.y);
    return mix(col, uFogColor, uFogMax * smoothstep(uFogR.x, uFogR.y, r) * low);
  }`;

function fogUniforms(right: Vector3, fwd: Vector3) {
  return {
    uFogColor: { value: new Color().setRGB(0.4, 0.43, 0.41, SRGBColorSpace) },
    uFogR: { value: new Vector2(0.5, 45) },
    uFogMax: { value: 0.82 },
    uFogRight: { value: right },
    uFogFwd: { value: fwd },
    uFogHalf: { value: new Vector2(14.0, 13.0) },
  };
}
type Fog = ReturnType<typeof fogUniforms>;

/* ---------------------------------------------------------------- projected layers */

/** A depth proxy for a perspective view (row 0 = top) and the view-projection that textures it. */
function projected(
  view: ViewMeta,
  depthBuf: ArrayBuffer,
  map: Texture,
  depthRange: { min: number; max: number },
  fog: Fog,
  opts: { near?: number; cut?: number; fog?: boolean; tan?: [number, number]; overlay?: boolean } = {},
): Mesh {
  const cam = new PerspectiveCamera(50, 1, 0.5, 20000);
  cam.position.set(...view.position);
  cam.up.set(...view.up);
  cam.lookAt(...view.target);
  cam.updateMatrixWorld(true);
  const [nx, ny] = view.grid;
  const [gx, gy] = view.grid_tan;
  const u16 = new Uint16Array(depthBuf);
  const lmin = Math.log(depthRange.min);
  const lspan = Math.log(depthRange.max) - lmin;
  const dist = new Float32Array(nx * ny);
  for (let k = 0; k < nx * ny; k++) dist[k] = Math.exp(lmin + (u16[k] / 65535) * lspan);
  const pos = new Float32Array(nx * ny * 3);
  const d = new Vector3();
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      d.set(((2 * i) / (nx - 1) - 1) * gx, (1 - (2 * j) / (ny - 1)) * gy, -1).normalize().applyQuaternion(cam.quaternion);
      const r = dist[k];
      pos[k * 3] = cam.position.x + d.x * r;
      pos[k * 3 + 1] = cam.position.y + d.y * r;
      pos[k * 3 + 2] = cam.position.z + d.z * r;
    }
  }
  // `cut`: drop the triangles that span a depth jump instead of stretching the picture across it.
  const keep = (a: number, b: number, c: number) => !opts.cut || Math.max(dist[a], dist[b], dist[c]) / Math.min(dist[a], dist[b], dist[c]) < opts.cut;
  const tris: number[] = [];
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      if (keep(a, a + nx, a + 1)) tris.push(a, a + nx, a + 1);
      if (keep(a + 1, a + nx, a + nx + 1)) tris.push(a + 1, a + nx, a + nx + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(new BufferAttribute(new Uint32Array(tris), 1));
  const [tx, ty] = opts.tan ?? view.tan;
  const n = 0.5;
  const P = new Matrix4().makePerspective(-n * tx, n * tx, n * ty, -n * ty, n, 20000);
  const mat = new ShaderMaterial({
    uniforms: { uMap: { value: map }, uVP: { value: P.multiply(cam.matrixWorldInverse) }, uNear: { value: opts.near ?? 0 }, uAlpha: { value: 1 }, uFogOn: { value: opts.fog ? 1 : 0 }, ...fog },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform mat4 uVP; uniform float uNear; uniform float uAlpha; uniform float uFogOn; varying vec3 vW;
      ${FOG_GLSL}
      void main() {
        if (length(vW.xz) < uNear) discard;
        vec4 c = uVP * vec4(vW, 1.0);
        vec2 uv = c.xy / c.w * 0.5 + 0.5;
        if (uv.x < -0.002 || uv.x > 1.002 || uv.y < -0.002 || uv.y > 1.002) discard;
        vec3 col = texture2D(uMap, clamp(uv, 0.0, 1.0)).rgb;
        if (uFogOn > 0.5) col = edgeFog(col, vW);
        gl_FragColor = vec4(col, uAlpha);
        #include <colorspace_fragment>
      }`,
    side: DoubleSide,
    ...(opts.overlay ? { transparent: true, depthTest: false, depthWrite: false } : {}),
  });
  const m = new Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

/* ---------------------------------------------------------------- the venue */

export interface PlazaVenue {
  group: Group;
  /** True once the pan environment is in (the plate may fade out as the camera moves). */
  envReady: boolean;
  /** The layout whose hand-off camera the plate was rendered from. */
  layout: Layout;
  /** Loads the pan environment (once); resolves when it is in the scene. */
  loadEnvironment(): Promise<void>;
  /** Shows the plate of the view's layout (loads it if it is the other one: a rotated phone). */
  setLayout(layout: Layout): void;
  /** Per frame: the camera as drawn, the scene clock, the lantern glow on or off (lite). */
  update(camera: { position: Vector3 }, time: number, lite: boolean): void;
  dispose(): void;
}

const disposeTree = (root: Object3D) =>
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.geometry) m.geometry.dispose();
  });

/** A soft warm halo for the lit lanterns (a canvas gradient, no image to load). */
function haloTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,170,90,1)');
  r.addColorStop(0.35, 'rgba(255,130,50,0.35)');
  r.addColorStop(1, 'rgba(255,110,40,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const HALO = 0.22;
const flicker = (t: number, ph: number) => 1 + 0.05 * Math.sin(t * 7.1 + ph) * Math.sin(t * 2.3 + ph * 0.5);

const pending = new Map<string, Promise<PlazaVenue>>();

/** The plaza for a layout: its first load (what the hand-off frame needs), once per layout and renderer. */
export function loadPlaza(layout: Layout, gl: WebGLRenderer): Promise<PlazaVenue> {
  let p = pending.get(layout);
  if (!p) {
    // A failure stays cached for this mount (`use()` re-renders after a rejection: a fresh promise there would
    // suspend forever instead of reaching the error boundary); forgetPlaza() clears it on the next.
    p = createPlaza(layout, gl);
    pending.set(layout, p);
  }
  return p;
}

/** Forgets the cached plaza (the scene unmounted: a new renderer needs its own textures). */
export function forgetPlaza(): void {
  pending.clear();
}

async function createPlaza(initialLayout: Layout, gl: WebGLRenderer): Promise<PlazaVenue> {
  const L = loaders(gl);
  const tier = tierOf(initialLayout);
  const [, plateFile, depthFile, , atlasFile, sheetFile, pondEnvFile] = initialFiles(initialLayout);
  const meta = await json<PlazaMeta>('plaza.json');
  const [plateTex, plateDepth, stalls, atlas, sheet, pondEnv] = await Promise.all([
    texture(L, plateFile),
    bin(depthFile),
    glb(L, 'stalls.glb'),
    texture(L, atlasFile),
    texture(L, sheetFile),
    meta.pond && meta.pondenv ? texture(L, pondEnvFile) : Promise.resolve(null),
  ]);
  const right = new Vector3(...meta.env.right).normalize();
  const fwd = new Vector3(...meta.env.fwd).normalize();
  const fog = fogUniforms(right, fwd);
  const maxAniso = gl.capabilities.getMaxAnisotropy();
  const group = new Group();
  group.name = 'plaza';
  const materials: Material[] = [];
  const textures: Texture[] = [plateTex, atlas, sheet];
  const owned = <M extends Material>(m: M) => (materials.push(m), m);

  /* the plate: on top while the camera is at rest, fading out as it moves once the environment is in */
  const plates = new Map<Layout, Mesh>();
  const makePlate = (layout: Layout, tex: Texture, depth: ArrayBuffer) => {
    tex.generateMipmaps = false;
    tex.minFilter = LinearFilter;
    const v = meta.layouts[layout];
    const mesh = projected(v, depth, tex, meta.depth, fog, { tan: [v.tan[0] * v.over[0], v.tan[1] * v.over[1]], overlay: true });
    mesh.name = `plate-${layout}`;
    mesh.renderOrder = ORDER.plate;
    owned(mesh.material as Material);
    plates.set(layout, mesh);
    group.add(mesh);
    return mesh;
  };
  makePlate(initialLayout, plateTex, plateDepth);
  let layout = initialLayout;
  const handoff = new Map<Layout, Vector3>((['mobile', 'desktop'] as const).map((l) => [l, new Vector3(...meta.layouts[l].position)]));

  /* the front: the stalls, the noren and the lanterns, over the plate, against the environment's depth */
  for (const t of [atlas, sheet]) {
    t.flipY = false; // glTF UVs
    t.anisotropy = maxAniso;
  }
  const front = { transparent: true, toneMapped: false } as const;
  const stallMat = owned(new MeshBasicMaterial({ map: atlas, ...front }));
  const norenMat = owned(new MeshBasicMaterial({ map: sheet, side: DoubleSide, ...front }));
  const chochinMat = owned(new MeshBasicMaterial({ map: atlas, ...front }));
  stalls.scene.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const owner = m.parent?.name || m.name;
    m.material = /_(noren|sign)/.test(owner) ? norenMat : /^chochin/.test(owner) ? chochinMat : stallMat;
    m.renderOrder = ORDER.front;
  });
  stalls.scene.name = 'stalls';
  group.add(stalls.scene);

  /* the pond's water and koi */
  let pond: Pond | null = null;
  if (meta.pond && meta.pondenv && pondEnv) {
    textures.push(pondEnv);
    pond = createPond(meta.pond, meta.pondenv, pondEnv, right, fwd, new Vector3(...meta.sun));
    group.add(pond.group);
  }

  /* the lanterns' live glow (an emissive term over the baked light) */
  const halo = haloTexture();
  textures.push(halo);
  const halos = (meta.glows ?? []).map((p, i) => {
    const s = new Sprite(owned(new SpriteMaterial({ map: halo, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, opacity: HALO })));
    s.position.set(...p);
    s.scale.setScalar(1.1);
    s.userData.phase = i * 1.7;
    s.renderOrder = ORDER.glow;
    group.add(s);
    return s;
  });

  /* ---------------------------------------------------------------- the pan environment */
  let envPromise: Promise<void> | null = null;
  const envGroup = new Group();
  envGroup.name = 'plaza-env';
  envGroup.visible = false;
  group.add(envGroup);
  const venue: PlazaVenue = {
    group,
    envReady: false,
    layout,
    loadEnvironment() {
      if (!envPromise) {
        envPromise = loadEnvironment().then(() => {
          envGroup.visible = true;
          venue.envReady = true;
          L.ktx2.dispose();
        });
      }
      return envPromise;
    },
    setLayout(next) {
      if (next === layout) return;
      layout = next;
      venue.layout = next;
      if (!plates.has(next)) {
        const [, pf, df] = initialFiles(next);
        Promise.all([texture(L, pf), bin(df)])
          .then(([t, d]) => {
            textures.push(t);
            makePlate(next, t, d);
          })
          .catch(() => undefined);
      }
    },
    update(camera, time, lite) {
      // The plate is the hand-off camera's: at rest it is the picture; once the camera moves it gives way to the environment.
      const dist = camera.position.distanceTo(handoff.get(layout)!);
      const alpha = venue.envReady ? 1 - smooth(0.1, 1, dist) : 1;
      for (const [l, plate] of plates) {
        const on = l === layout && alpha > 0.001;
        plate.visible = on;
        if (on) (plate.material as ShaderMaterial).uniforms.uAlpha.value = alpha;
      }
      if (pond) pond.uTime.value = time;
      const glow = !lite;
      for (const s of halos) {
        s.visible = glow;
        (s.material as SpriteMaterial).opacity = HALO * flicker(time, s.userData.phase as number);
      }
      chochinMat.color.setScalar(glow ? flicker(time, 0.4) : 1);
    },
    dispose() {
      disposeTree(group);
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
      pond?.dispose();
      L.ktx2.dispose();
    },
  };

  async function loadEnvironment(): Promise<void> {
    const envMeta = await json<EnvMeta>('env.json');
    const files = envFiles(initialLayout, envMeta);
    const far = envMeta.far.views;
    const [groundPlaza, groundRing, ringBin, ringGlb, ringTex, propsGlb, propsTex, pondGlb, pondTex] = await Promise.all([
      texture(L, files[1]),
      texture(L, files[2]),
      bin(files[3]),
      meta.bake.ring ? glb(L, files[4]) : null,
      meta.bake.ring ? texture(L, files[5]) : null,
      glb(L, files[6]),
      texture(L, files[7]),
      meta.bake.pond ? glb(L, files[8]) : null,
      meta.bake.pond ? texture(L, files[9]) : null,
    ]);
    const farTex = await Promise.all(far.map((v) => texture(L, `far.${v.k}.${tier}.avif`)));
    const farBin = await Promise.all(far.map((v) => bin(`far.${v.k}${tier === 'phone' ? '.phone' : ''}.bin`)));
    const impTex = await Promise.all(envMeta.impostors.types.map((_, i) => texture(L, `imp.${i}.${tier}.ktx2`)));
    textures.push(groundPlaza, groundRing, propsTex, ...farTex, ...impTex);
    if (ringTex) textures.push(ringTex);
    if (pondTex) textures.push(pondTex);

    /* far views: in front, the depth jumps are cut; just behind, an uncut copy fills what the cut opens */
    const nearR = meta.env.near_r;
    far.forEach((v, i) => {
      farTex[i].generateMipmaps = true;
      const grid: [number, number] = tier === 'phone' ? [(v.grid[0] - 1) / 2 + 1, (v.grid[1] - 1) / 2 + 1] : v.grid;
      const cut = projected({ ...v, grid }, farBin[i], farTex[i], meta.depth, fog, { near: nearR - 0.5, cut: 1.4, fog: true });
      const back = projected({ ...v, grid }, farBin[i], farTex[i], meta.depth, fog, { near: nearR - 0.5, fog: true });
      back.position.set(...v.position).multiplyScalar(-0.04);
      back.scale.setScalar(1.04);
      for (const m of [cut, back]) {
        owned(m.material as Material);
        envGroup.add(m);
      }
    });

    /* the ground: the paving and the forest floor on a height field */
    {
      const ring = envMeta.ground.ring;
      const n = ring.grid;
      const half = ring.half;
      const h16 = new Uint16Array(ringBin);
      const pos = new Float32Array(n * n * 3);
      const p = new Vector3();
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const a = -half + (2 * half * i) / (n - 1);
          const b = -half + (2 * half * j) / (n - 1);
          const h = h16[j * n + i] / 1000 - 20;
          p.copy(right).multiplyScalar(a).addScaledVector(fwd, b);
          p.y += h - 0.01;
          pos.set([p.x, p.y, p.z], (j * n + i) * 3);
        }
      }
      const idx = new Uint32Array((n - 1) * (n - 1) * 6);
      let c = 0;
      for (let j = 0; j < n - 1; j++) {
        for (let i = 0; i < n - 1; i++) {
          const a = j * n + i;
          idx.set([a, a + 1, a + n, a + 1, a + n + 1, a + n], c);
          c += 6;
        }
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(pos, 3));
      g.setIndex(new BufferAttribute(idx, 1));
      for (const t of [groundPlaza, groundRing]) t.anisotropy = maxAniso;
      const mat = owned(
        new ShaderMaterial({
          uniforms: {
            uPlaza: { value: groundPlaza },
            uRing: { value: groundRing },
            uRight: { value: right },
            uFwd: { value: fwd },
            uPlazaHalf: { value: envMeta.ground.plaza.extent / 2 },
            uRingHalf: { value: envMeta.ground.ring.extent / 2 },
            uNear: { value: nearR },
            ...fog,
            ...(pond ? pond.uniforms : {}),
          },
          vertexShader: /* glsl */ `
            varying vec3 vW;
            void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
          fragmentShader: /* glsl */ `
            uniform sampler2D uPlaza, uRing; uniform vec3 uRight, uFwd; uniform float uPlazaHalf, uRingHalf, uNear; varying vec3 vW;
            ${FOG_GLSL}
            ${meta.pond && pond ? pondGLSL(meta.pond) : ''}
            void main() {
              if (length(vW.xz) > uNear) discard;
              ${pond ? 'if (inPond(vW, 0.08)) discard; // the baked basin is there' : ''}
              vec2 ab = vec2(dot(vW, uRight), dot(vW, uFwd));
              vec2 pp = ab / (2.0 * uPlazaHalf) + 0.5;
              vec3 c = (all(greaterThan(pp, vec2(0.003))) && all(lessThan(pp, vec2(0.997))))
                ? texture2D(uPlaza, pp).rgb : texture2D(uRing, ab / (2.0 * uRingHalf) + 0.5).rgb;
              gl_FragColor = vec4(edgeFog(c, vW), 1.0);
              #include <colorspace_fragment>
            }`,
        }),
      );
      const ground = new Mesh(g, mat);
      ground.name = 'ground';
      ground.frustumCulled = false;
      envGroup.add(ground);
    }

    /* impostor cards: one instanced draw per tree kind */
    const haze = new Color().setRGB(0.5, 0.54, 0.55, SRGBColorSpace);
    envMeta.impostors.types.forEach((t, ti) => {
      const map = impTex[ti];
      map.anisotropy = 4;
      const count = t.instances.length;
      const plane = new PlaneGeometry(1, 1);
      const geo = new InstancedBufferGeometry().copy(plane as unknown as InstancedBufferGeometry);
      plane.dispose();
      const centre = new Float32Array(count * 3);
      const size = new Float32Array(count);
      const vis = new Float32Array(count);
      t.instances.forEach(([x, y, z, s, v], i) => {
        centre.set([x, y, z], i * 3);
        size[i] = s;
        vis[i] = v;
      });
      geo.setAttribute('iCentre', new InstancedBufferAttribute(centre, 3));
      geo.setAttribute('iSize', new InstancedBufferAttribute(size, 1));
      geo.setAttribute('iVis', new InstancedBufferAttribute(vis, 1));
      geo.instanceCount = count;
      const camphor = t.kind === 'camphor';
      const mat = owned(
        new ShaderMaterial({
          uniforms: {
            uMap: { value: map },
            uHaze: { value: haze },
            uFwd: { value: fwd },
            uShade: { value: camphor ? 1 : 0.62 },
            uGain: { value: camphor ? 1 : 0.62 },
            uHazeMax: { value: 0.4 },
            uTrunk: { value: camphor || /fern/.test(t.kind) ? 1 : 0.35 },
            // the camphor model carries its own earth mound: cut the card at the bed's kerb height
            uClipY: { value: camphor ? 0.3 : -1e4 },
            uFlip: { value: (map as Texture & { isCompressedTexture?: boolean }).isCompressedTexture ? 1 : 0 },
            ...fog,
          },
          vertexShader: /* glsl */ `
            attribute vec3 iCentre; attribute float iSize; attribute float iVis;
            varying vec2 vUv; varying float vK0; varying float vKf; varying float vVis; varying vec3 vW;
            void main() {
              // a cylindrical card stretched back by 1/cos 30 (the views were rendered 30 degrees down)
              vec3 toCam = cameraPosition - iCentre;
              vec3 camR = normalize(vec3(-toCam.z, 0.0, toCam.x));
              vec3 w = iCentre + (camR * position.x + vec3(0.0, 1.1547, 0.0) * position.y) * iSize;
              vW = w;
              vec3 d = cameraPosition - iCentre;
              float az = atan(d.x, -d.z);
              float k = az / 0.78539816;
              vK0 = floor(k); vKf = k - vK0;
              vUv = uv; vVis = iVis;
              gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
            }`,
          fragmentShader: /* glsl */ `
            uniform sampler2D uMap; uniform vec3 uHaze; uniform float uShade; uniform float uFlip; uniform float uGain; uniform float uHazeMax; uniform float uTrunk; uniform float uClipY;
            varying vec2 vUv; varying float vK0; varying float vKf; varying float vVis; varying vec3 vW;
            ${FOG_GLSL}
            vec4 view(float k) { k = mod(k, 8.0); return texture2D(uMap, vec2((k + vUv.x) / 8.0, mix(vUv.y, 1.0 - vUv.y, uFlip))); }
            void main() {
              if (vW.y < uClipY) discard;
              vec4 c = mix(view(vK0), view(vK0 + 1.0), vKf);
              if (c.a < 0.45) discard;
              vec3 col = c.rgb * uGain * mix(uShade, 1.0, vVis);
              col *= mix(uTrunk, 1.0, smoothstep(0.05, 0.6, vUv.y));
              col = edgeFog(col, vW);
              gl_FragColor = vec4(col, 1.0);
              #include <colorspace_fragment>
            }`,
          alphaToCoverage: true,
          side: DoubleSide,
        }),
      );
      const mesh = new Mesh(geo, mat);
      mesh.name = `trees-${ti}`;
      mesh.frustumCulled = false;
      envGroup.add(mesh);
    });

    /* baked props, the pond's basin, the enclosure's shrub ring */
    const baked = (gltf: GLTF, tex: Texture, name: string, decorate?: (m: MeshBasicMaterial) => void) => {
      tex.flipY = false;
      tex.anisotropy = maxAniso;
      const mat = owned(new MeshBasicMaterial({ map: tex, toneMapped: false }));
      decorate?.(mat);
      gltf.scene.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh) m.material = mat;
      });
      gltf.scene.name = name;
      envGroup.add(gltf.scene);
    };
    baked(propsGlb, propsTex, 'props');
    if (pondGlb && pondTex) baked(pondGlb, pondTex, 'pond-basin');
    if (ringGlb && ringTex) {
      // ~30 texels a metre on 330 shrubs: a world-space leaf-cell term (as the Cycles shrub's voronoi) restores the leaves.
      baked(ringGlb, ringTex, 'ring', (mat) => {
        mat.onBeforeCompile = (sh) => {
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vHW;')
            .replace('#include <project_vertex>', '#include <project_vertex>\nvHW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
          sh.fragmentShader = sh.fragmentShader
            .replace(
              '#include <common>',
              `#include <common>
              varying vec3 vHW;
              float cellD(vec3 p) {
                vec3 i = floor(p); float d = 8.0;
                for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
                  vec3 c = i + vec3(x, y, z);
                  vec3 o = fract(sin(vec3(dot(c, vec3(127.1, 311.7, 74.7)), dot(c, vec3(269.5, 183.3, 246.1)), dot(c, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
                  d = min(d, length(c + o - p));
                }
                return d;
              }`,
            )
            .replace(
              '#include <map_fragment>',
              `#include <map_fragment>
              float leaf = cellD(vHW * 9.0);
              diffuseColor.rgb *= mix(1.25, 0.62, smoothstep(0.15, 0.85, leaf));`,
            );
        };
      });
    }
  }

  return venue;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

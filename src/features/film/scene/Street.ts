import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  TextureLoader,
  Vector3,
  type Texture,
} from 'three';
import type { DressingSpec } from '@/content/dressings';
import { loadGlb } from '@/features/stage/scene/kit';
import { pavementTiles, type StreetSlot, type StreetVariant } from '../street';
import { COLORSPACE, own, seeded, type Owned } from './common';

/*
 * The street kit on screen (art/blender/STREET_CONTRACT.md): the anonymous
 * shops between the featured ones, the pavement under them, the road, and on
 * the full tier a row of far facades (billboards) fading into the night.
 * Every variant is one mesh whose COLOR_0 names its part (the slot), so one
 * small shader dresses it from data: albedo = palette[slot] × the baked
 * light × K, plus the warm light in its windows and the night's fog. The
 * featured shops are the shop kit (Next.ts), not this.
 *
 * Lite (spec §8b cut order): only the shops near the camera, no billboards.
 */

const STREET_URL = '/street/street.glb';
const STREET_LIGHTMAP = '/street/lightmap-0.webp';

/** The slots of build_street.py SLOT (COLOR_0.r = slot / 15). */
export const SLOTS = { facade: 0, trim: 1, awningA: 2, awningB: 3, door: 4, shopWindow: 5, shutter: 6, sign: 7, window: 8, pavement: 10, kerb: 11 } as const;
const SLOT_COUNT = 12;

export interface StreetKit {
  nodes: ReadonlyMap<string, Mesh>;
  lightMap: Texture;
  k: number;
}

let kitPromise: Promise<StreetKit> | null = null;

/** The street kit, once per session (lazy: the scene asks for it as beat 4 plays). A failure stays: no retries. */
export function loadStreet(): Promise<StreetKit> {
  kitPromise ??= Promise.all([loadGlb(STREET_URL), new TextureLoader().loadAsync(STREET_LIGHTMAP)]).then(([gltf, lightMap]) => {
    lightMap.flipY = false;
    lightMap.channel = 1;
    lightMap.colorSpace = SRGBColorSpace;
    const nodes = new Map<string, Mesh>();
    gltf.scene.traverse((o) => {
      if ((o as Mesh).isMesh) nodes.set(o.name, o as Mesh);
    });
    const k = Number(gltf.scene.userData.lightmapIntensity ?? 1);
    return { nodes, lightMap, k };
  });
  return kitPromise;
}

/** The colours a shop takes, by part: from a client's dressing (Task 4), or an anonymous one. */
export type ShopColours = Pick<DressingSpec, 'facade' | 'trim' | 'awning' | 'window'> & { door?: string; shutter?: string };

/** Anonymous neighbours (no client, so no name and no claim): the clay family of the renders, closed for the night. */
export const ANONYMOUS: Record<StreetVariant, ShopColours> = {
  a: { facade: '#d8c6ae', trim: '#efe6d8', awning: ['#6f8a7a', '#efe6d8'], door: '#6e5240', window: '#1b1d24' },
  b: { facade: '#cdd0ca', trim: '#e6e3dc', awning: ['#cdd0ca', '#e6e3dc'], door: '#8a8f90', window: '#1b1d24', shutter: '#a3a7a6' },
  c: { facade: '#c98f6b', trim: '#ead9c4', awning: ['#4e5d6c', '#4e5d6c'], door: '#4e5d6c', window: '#1b1d24' },
  d: { facade: '#e9e5de', trim: '#ddd8cf', awning: ['#e07a55', '#f2f0ec'], door: '#cfc9bf', window: '#1b1d24' },
};
/** The pavement and its kerb (shared with the featured shops' plinths in beat 5). */
export const PAVEMENT = '#b9b2a6';
const KERB = '#cfc9bf';

const linear = (hex: string) => new Color(hex);

/** A palette, linear, by slot. */
export function slotPalette(c: ShopColours): Color[] {
  const out = Array.from({ length: SLOT_COUNT }, () => new Color(0, 0, 0));
  out[SLOTS.facade] = linear(c.facade);
  out[SLOTS.trim] = linear(c.trim);
  out[SLOTS.awningA] = linear(c.awning[0]);
  out[SLOTS.awningB] = linear(c.awning[1]);
  out[SLOTS.door] = linear(c.door ?? c.trim);
  out[SLOTS.shopWindow] = linear(c.window);
  out[SLOTS.shutter] = linear(c.shutter ?? c.trim);
  out[SLOTS.sign] = linear(c.facade);
  out[SLOTS.window] = linear(c.window);
  out[SLOTS.pavement] = linear(PAVEMENT);
  out[SLOTS.kerb] = linear(KERB);
  return out;
}

const WARM = new Color('#ffb877');

/** The street's baked clay, dressed by slot (instanced for the pavement). `uHover` brightens it (the hub's hover). */
export const streetMaterial = (lightMap: Texture, k: number, palette: Color[], fog: Color) =>
  new ShaderMaterial({
    vertexColors: true,
    uniforms: {
      uLightMap: { value: lightMap },
      uK: { value: k },
      uPalette: { value: palette },
      uAmbient: { value: new Color(0, 0, 0) },
      uShopLit: { value: 0.12 },
      uUpperLit: { value: 0.35 },
      uSeed: { value: 0 },
      uWarm: { value: WARM.clone() },
      uFog: { value: fog },
      uFogDensity: { value: 0.035 },
      uHover: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec2 uv1;
      varying vec2 vUv1; varying float vSlot; varying float vSeed; varying vec3 vWorld;
      void main(){
        vec4 local = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          local = instanceMatrix * local;
        #endif
        vec4 w = modelMatrix * local;
        vWorld = w.xyz;
        vUv1 = uv1;
        vSlot = floor(color.r * 15.0 + 0.5);
        vSeed = color.g;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uLightMap; uniform float uK; uniform vec3 uPalette[${SLOT_COUNT}]; uniform vec3 uAmbient;
      uniform float uShopLit, uUpperLit, uSeed, uFogDensity, uHover; uniform vec3 uWarm, uFog;
      varying vec2 vUv1; varying float vSlot; varying float vSeed; varying vec3 vWorld;
      void main(){
        // Rounded: an interpolated 5.0 can arrive as 4.99999 (truncating it speckles the parts).
        int slot = int(vSlot + 0.5);
        // Glass is not baked (a thin pane in a recess bakes to noise): an even dark sheen instead.
        bool glass = slot == 5 || slot == 8;
        vec3 baked = glass ? vec3(0.42 / uK) : texture2D(uLightMap, vUv1).rgb;
        vec3 col = uPalette[slot] * baked * uK * uAmbient;
        // The shops are closed: a faint warm glow deep in their windows; above, a few rooms lit.
        if (slot == 5) col += uWarm * uShopLit * (0.4 + 0.6 * vSeed) * (0.6 + 0.4 * uAmbient.b / 0.2);
        if (slot == 8) col += uWarm * 0.55 * step(fract(vSeed * 7.31 + uSeed), uUpperLit);
        col *= 1.0 + 0.7 * uHover;
        float d = distance(vWorld, cameraPosition);
        col = mix(uFog, col, exp(-d * uFogDensity));
        gl_FragColor = vec4(col, 1.0);
        ${COLORSPACE}
      }`,
  });

/** The road: dark asphalt, the lit windows' light on it, the fog. Unbaked (one quad). */
const roadMaterial = (fog: Color) =>
  new ShaderMaterial({
    uniforms: {
      uAmbient: { value: new Color(0, 0, 0) },
      uPools: { value: [new Vector3(), new Vector3()] },
      uWarm: { value: WARM.clone() },
      uFog: { value: fog },
      uFogDensity: { value: 0.035 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uAmbient, uWarm, uFog; uniform vec3 uPools[2]; uniform float uFogDensity;
      varying vec3 vWorld;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      void main(){
        float grain = hash(floor(vWorld.xz * 24.0));
        vec3 col = vec3(0.16, 0.16, 0.17) * (0.9 + 0.2 * grain) * uAmbient * 2.2;
        // The kerb's shade, then the light the two lit windows throw across the road.
        col *= 0.55 + 0.45 * smoothstep(0.0, 1.4, vWorld.z);
        for (int i = 0; i < 2; i++) {
          vec2 q = (vWorld.xz - uPools[i].xy) * vec2(0.42, 0.62);
          col += uWarm * uPools[i].z * 0.09 * exp(-dot(q, q));
        }
        float d = distance(vWorld, cameraPosition);
        col = mix(uFog, col, exp(-d * uFogDensity));
        gl_FragColor = vec4(col, 1.0);
        ${COLORSPACE}
      }`,
  });

/** Far facades as flat cards (the cut order's billboards): a dim wall, a grid of windows, a few lit. */
const billboardMaterial = (fog: Color) =>
  new ShaderMaterial({
    uniforms: { uAmbient: { value: new Color(0, 0, 0) }, uWarm: { value: WARM.clone() }, uFog: { value: fog }, uFogDensity: { value: 0.035 } },
    vertexShader: /* glsl */ `
      attribute vec4 aCell; varying vec2 vUv; varying vec4 vCell; varying vec3 vWorld;
      void main(){ vUv = uv; vCell = aCell; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uAmbient, uWarm, uFog; uniform float uFogDensity;
      varying vec2 vUv; varying vec4 vCell; varying vec3 vWorld;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec2 g = vUv * vCell.xy;
        vec2 cell = floor(g);
        vec2 f = fract(g);
        float win = step(0.28, f.x) * step(f.x, 0.72) * step(0.3, f.y) * step(f.y, 0.78) * step(1.0, cell.y);
        float lit = step(hash(cell + vCell.z * 31.0), 0.22);
        vec3 wall = vec3(0.55, 0.52, 0.5) * vCell.w * uAmbient;
        vec3 col = mix(wall, mix(wall * 0.35, uWarm * 0.6, lit), win);
        float d = distance(vWorld, cameraPosition);
        col = mix(uFog, col, exp(-d * uFogDensity));
        gl_FragColor = vec4(col, 1.0);
        ${COLORSPACE}
      }`,
  });

/** Facade cards past both ends of the segment, seeded so they stand in the same places on every visit. */
function billboardGeometry(from: number, to: number, seed: number, owned: Owned): BufferGeometry {
  const random = seeded(seed);
  const pos: number[] = [];
  const uv: number[] = [];
  const cell: number[] = [];
  const index: number[] = [];
  const row = (x0: number, x1: number, z: number) => {
    let x = x0;
    while (x < x1) {
      const w = 3 + random() * 3.5;
      const h = 4 + random() * 6;
      const base = pos.length / 3;
      pos.push(x, 0, z, x + w, 0, z, x + w, h, z, x, h, z);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      const c = [Math.max(2, Math.round(w / 1.4)), Math.max(2, Math.round(h / 1.6)), random(), 0.7 + random() * 0.6];
      for (let i = 0; i < 4; i++) cell.push(...c);
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      x += w + 0.15;
    }
  };
  row(from - 40, from, -1.5);
  row(to, to + 40, -1.5);
  const g = own(owned, new BufferGeometry());
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('aCell', new BufferAttribute(new Float32Array(cell), 4));
  g.setIndex(index);
  return g;
}

export interface Street {
  group: Group;
  /** `light` 0..1 brings the street's night light up (it fades in as the camera comes out); `ambient` is its colour at 1. */
  update(light: number, ambient: Color, camera: { position: Vector3 }, lite: boolean, pools: readonly [Vector3, Vector3]): void;
  dispose(): void;
}

export function createStreet(kit: StreetKit, slots: readonly StreetSlot[], fog: Color): Street {
  const owned: Owned = [];
  const group = new Group();
  group.name = 'street';
  const node = (n: string) => {
    const m = kit.nodes.get(n);
    if (!m) throw new Error(`The street kit has no ${n}`);
    return m;
  };

  const materials: ShaderMaterial[] = [];
  const shops: Mesh[] = [];
  let n = 0;
  for (const slot of slots) {
    if (slot.kind !== 'variant') continue;
    const material = own(owned, streetMaterial(kit.lightMap, kit.k, slotPalette(ANONYMOUS[slot.variant]), fog));
    material.uniforms.uSeed.value = (n++ * 0.37) % 1;
    materials.push(material);
    const mesh = new Mesh(node(`street_${slot.variant}`).geometry, material);
    mesh.position.x = slot.x;
    mesh.name = `street-${slot.variant}`;
    shops.push(mesh);
    group.add(mesh);
  }

  const tiles = pavementTiles(slots);
  const paveMaterial = own(owned, streetMaterial(kit.lightMap, kit.k, slotPalette(ANONYMOUS.a), fog));
  materials.push(paveMaterial);
  const pavement = new InstancedMesh(node('street_pavement').geometry, paveMaterial, tiles.length);
  pavement.instanceMatrix.setUsage(DynamicDrawUsage);
  const m = new Matrix4();
  tiles.forEach((x, i) => pavement.setMatrixAt(i, m.makeTranslation(x, 0, 0)));
  pavement.instanceMatrix.needsUpdate = true;
  pavement.computeBoundingSphere();
  pavement.name = 'pavement';
  group.add(pavement);

  const xs = slots.map((s) => [s.x - s.width / 2, s.x + s.width / 2]).flat();
  const from = Math.min(...xs);
  const to = Math.max(...xs);
  const road = own(owned, roadMaterial(fog));
  const roadMesh = new Mesh(own(owned, new PlaneGeometry(to - from + 120, 16)), road);
  roadMesh.rotation.x = -Math.PI / 2;
  roadMesh.position.set((from + to) / 2, 0, 8);
  roadMesh.name = 'road';
  group.add(roadMesh);

  const cards = own(owned, billboardMaterial(fog));
  const billboards = new Mesh(billboardGeometry(from, to, 20261201, owned), cards);
  billboards.name = 'billboards';
  billboards.frustumCulled = false;
  group.add(billboards);

  return {
    group,
    update(light, ambient, camera, lite, pools) {
      for (const material of materials) material.uniforms.uAmbient.value.copy(ambient).multiplyScalar(light);
      road.uniforms.uAmbient.value.copy(ambient).multiplyScalar(light);
      cards.uniforms.uAmbient.value.copy(ambient).multiplyScalar(light);
      for (let i = 0; i < 2; i++) road.uniforms.uPools.value[i].set(pools[i].x, pools[i].y, pools[i].z * light);
      // Lite: only the shops near the camera, no billboards (spec §8b's cut order).
      billboards.visible = !lite;
      for (const shop of shops) shop.visible = !lite || Math.abs(shop.position.x - camera.position.x) < 11;
    },
    dispose() {
      for (const d of owned) d.dispose();
    },
  };
}

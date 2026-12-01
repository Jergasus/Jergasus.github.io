import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  Vector3,
  type Texture,
} from 'three';
import { DRESSINGS } from '@/content/dressings';
import { getProject } from '@/content/projects';
import type { Locale } from '@/i18n/routing';
import { FACE_Z, slotPoint, type HubSlot } from '../hub';
import { TILE } from '../street';
import { COLORSPACE, own, type Owned } from './common';
import { ANONYMOUS, slotPalette, streetMaterial, type ShopColours, type StreetKit } from './Street';

/*
 * The hub's venue (spec §8f/§8g): the 3D that stands on the plaza's slots.
 * The mechanics (hub.ts: the layout, the camera, the pan, the picking) never
 * look inside it; FilmScene talks to it through `createHubVenue` only, so the
 * look can be swapped (the owner's daytime plaza of wooden stalls, Tasks
 * 4b/4c) without touching them.
 *
 * Today's venue is a PLACEHOLDER built from the street kit as it is
 * (art/blender/STREET_CONTRACT.md): each client's slot a lit shop variant in
 * the client's colours, each product a kiosk, the dark stall a shuttered
 * front, a paved floor. The lead slot (featured[0]) is the shop kit the
 * camera came out of (Outside.ts), not drawn here. Every sign is one atlas
 * and one draw call, however many clients; the dark stall's dead neon has its
 * own additive overlay for the idle flicker.
 */

/** The most signs the atlas holds (rows); more clients than this leave their sign blank. */
const MAX_SIGNS = 30;
/** Lite keeps only the fronts this near the camera (m). */
const LITE_REACH = 22;
/** The atlas: 1024 px wide; a facade sign is a full-width row, a blade a half-width cell at its own aspect. */
const ATLAS_W = 1024;
const FACE_ROW = 88;
const BLADE_CELL = { w: 512, h: 136 } as const;

/** Product kiosks: a clay design palette (no client colours to borrow), their window a cool screen glow. */
const KIOSK: ShopColours = { facade: '#3a4250', trim: '#d9d3c8', awning: ['#4f7fa0', '#ece8e0'], door: '#2c3340', window: '#0f1822' };
const KIOSK_GLOW = '#a9d8ff';
/** The dark stall: shut, its sign a dead neon. */
const DARK: ShopColours = { facade: '#4a4650', trim: '#5c5864', awning: ['#4a4650', '#4a4650'], door: '#3c3842', window: '#18161c', shutter: '#6b6772' };
const DEAD_TUBE = '#6f625a';
const LIVE_TUBE = '#ffb877';

export interface HubVenueFrame {
  /** The venue's light, 0..1 (it comes up as the camera comes out). */
  light: number;
  ambient: Color;
  camera: { position: Vector3 };
  lite: boolean;
  /** The hovered slot's index, -1 for none. */
  hover: number;
  /** The dark stall's dead sign trying to start, 0..1 (decorative). */
  flicker: number;
}

export interface HubVenue {
  group: Group;
  update(f: HubVenueFrame): void;
  dispose(): void;
}

interface SignRow {
  text: string;
  board: string;
  ink: string;
  font: 'display' | 'serif';
  glow?: boolean;
  /** A facade sign (a wide row) or a blade (a cell at the blade's own aspect, so its text is never squeezed). */
  shape?: 'face' | 'blade';
}

/** A cell of the atlas, in UV (v runs down the image). */
interface Cell {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

function family(font: 'display' | 'serif'): string {
  if (font === 'serif') return 'Georgia, "Times New Roman", "Noto Serif", serif';
  const display = getComputedStyle(document.documentElement).getPropertyValue('--ff-display').trim();
  return display || '"Helvetica Neue", Arial, sans-serif';
}

/**
 * Every sign of the plaza in one canvas: facade signs as full-width rows, then blades two to a row, each
 * cell at its sign's own aspect (v runs down the image: flipY off, as the glTF UVs).
 */
function signAtlas(rows: readonly SignRow[]): { texture: CanvasTexture; cells: Cell[] } {
  const rects: { x: number; y: number; w: number; h: number }[] = [];
  let y = 0;
  rows.forEach((r) => {
    if (r.shape === 'blade') return;
    rects.push({ x: 0, y, w: ATLAS_W, h: FACE_ROW });
    y += FACE_ROW;
  });
  let col = 0;
  const order: number[] = [];
  rows.forEach((r, i) => {
    if (r.shape !== 'blade') order.push(i);
  });
  const blades = rows.map((r, i) => (r.shape === 'blade' ? i : -1)).filter((i) => i >= 0);
  const bladeRects = blades.map(() => {
    const rect = { x: col * BLADE_CELL.w, y, w: BLADE_CELL.w, h: BLADE_CELL.h };
    col = (col + 1) % 2;
    if (col === 0) y += BLADE_CELL.h;
    return rect;
  });
  if (col !== 0) y += BLADE_CELL.h;
  // Every row's rect in the rows' own order.
  const all: { x: number; y: number; w: number; h: number }[] = new Array(rows.length);
  order.forEach((i, k) => (all[i] = rects[k]));
  blades.forEach((i, k) => (all[i] = bladeRects[k]));

  const height = 2 ** Math.ceil(Math.log2(Math.max(y, 64)));
  const el = document.createElement('canvas');
  el.width = ATLAS_W;
  el.height = height;
  const ctx = el.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  rows.forEach((r, i) => {
    const c = all[i];
    ctx.fillStyle = r.glow ? '#000000' : r.board;
    ctx.fillRect(c.x, c.y, c.w, c.h);
    let size = c.h * (r.shape === 'blade' ? 0.5 : 0.62);
    for (let k = 0; k < 18; k++) {
      ctx.font = `${r.font === 'serif' ? 700 : 800} ${size.toFixed(1)}px ${family(r.font)}`;
      if (ctx.measureText(r.text).width <= c.w * 0.88) break;
      size *= 0.93;
    }
    if (r.glow) {
      ctx.shadowColor = r.ink;
      ctx.shadowBlur = size * 0.25;
    }
    ctx.fillStyle = r.ink;
    ctx.fillText(r.text, c.x + c.w / 2, c.y + c.h / 2 + size * 0.04);
    ctx.shadowBlur = 0;
  });
  const texture = new CanvasTexture(el);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 4;
  // Each cell's UVs inset a few px, so filtering (and the mips) never bleeds a neighbour's edge into it.
  const INSET = 4;
  return {
    texture,
    cells: all.map((c) => ({ u0: (c.x + INSET) / ATLAS_W, u1: (c.x + c.w - INSET) / ATLAS_W, v0: (c.y + INSET) / height, v1: (c.y + c.h - INSET) / height })),
  };
}

/** The signs: the atlas, each face's level by slot (hover brightens one), the fog. */
const signMaterial = (map: Texture, fog: Color) =>
  new ShaderMaterial({
    uniforms: { uMap: { value: map }, uLevels: { value: new Array(MAX_SIGNS).fill(0) }, uFog: { value: fog }, uFogDensity: { value: 0.03 } },
    vertexShader: /* glsl */ `
      attribute float aSign;
      uniform float uLevels[${MAX_SIGNS}];
      varying vec2 vUv; varying float vLevel; varying vec3 vWorld;
      void main(){
        vUv = uv;
        vLevel = uLevels[int(aSign + 0.5)];
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
        // A level below 0: its front is culled (lite), so its sign goes too (outside the clip volume).
        if (vLevel < 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec3 uFog; uniform float uFogDensity;
      varying vec2 vUv; varying float vLevel; varying vec3 vWorld;
      void main(){
        vec3 col = texture2D(uMap, vUv).rgb * vLevel;
        col = mix(uFog, col, exp(-distance(vWorld, cameraPosition) * uFogDensity));
        gl_FragColor = vec4(col, 1.0);
        ${COLORSPACE}
      }`,
  });

/** The dead neon's light as it tries to start: its glow row, added over the sign. */
const glowMaterial = (map: Texture) =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: { uMap: { value: map }, uStrength: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform float uStrength; varying vec2 vUv;
      void main(){
        gl_FragColor = vec4(texture2D(uMap, vUv).rgb * uStrength, 1.0);
        ${COLORSPACE}
      }`,
  });

/** The plaza floor: stone paving under the night (or the day: its light is a uniform), warm pools before the lit stalls. */
const MAX_POOLS = 12;
const floorMaterial = (fog: Color) =>
  new ShaderMaterial({
    uniforms: {
      uAmbient: { value: new Color(0, 0, 0) },
      uPools: { value: Array.from({ length: MAX_POOLS }, () => new Vector3()) },
      uWarm: { value: new Color('#ffb877') },
      uFog: { value: fog },
      uFogDensity: { value: 0.03 },
    },
    vertexShader: /* glsl */ `varying vec3 vWorld; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uAmbient, uWarm, uFog; uniform vec3 uPools[${MAX_POOLS}]; uniform float uFogDensity;
      varying vec3 vWorld;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      void main(){
        // Square setts, 0.6 m, with dark joints.
        vec2 g = vWorld.xz / 0.6;
        vec2 f = fract(g);
        float joint = smoothstep(0.0, 0.06, f.x) * smoothstep(1.0, 0.94, f.x) * smoothstep(0.0, 0.06, f.y) * smoothstep(1.0, 0.94, f.y);
        float stone = 0.85 + 0.3 * hash(floor(g));
        vec3 col = vec3(0.34, 0.33, 0.32) * stone * mix(0.55, 1.0, joint) * uAmbient * 2.2;
        for (int i = 0; i < ${MAX_POOLS}; i++) {
          vec2 q = (vWorld.xz - uPools[i].xy) * 0.55;
          col += uWarm * uPools[i].z * 0.07 * exp(-dot(q, q));
        }
        col = mix(uFog, col, exp(-distance(vWorld, cameraPosition) * uFogDensity));
        gl_FragColor = vec4(col, 1.0);
        ${COLORSPACE}
      }`,
  });

/** What a slot looks like in this venue: its palette, whether it is lit, its window glow, its sign. */
function dressingFor(slot: HubSlot, locale: Locale): { colours: ShopColours; lit: number; glow: string; sign: SignRow | null } {
  if (slot.kind === 'dark') {
    return { colours: DARK, lit: 0, glow: LIVE_TUBE, sign: { text: DRESSINGS.neutral.sign.text[locale], board: '#2a272e', ink: DEAD_TUBE, font: 'display' } };
  }
  if (slot.kind === 'filler') return { colours: ANONYMOUS[slot.variant], lit: 0.12, glow: LIVE_TUBE, sign: null };
  const project = slot.slug ? getProject(slot.slug) : undefined;
  if (slot.kind === 'kiosk') {
    // A product's sign is its name as written (SakurAI keeps its casing).
    return { colours: KIOSK, lit: 0.85, glow: KIOSK_GLOW, sign: project ? { text: project.name, board: KIOSK.facade, ink: '#f4f1ea', font: 'display' } : null };
  }
  const d = project?.dressing;
  const colours: ShopColours = d ? { facade: d.facade, trim: d.trim, awning: d.awning, door: d.door, window: d.window } : ANONYMOUS.a;
  const text = d?.sign.text[locale] ?? project?.name.toUpperCase() ?? '';
  return { colours, lit: 0.9, glow: LIVE_TUBE, sign: text ? { text, board: d?.facade ?? colours.facade, ink: d?.sign.color ?? '#2a2622', font: d?.sign.font ?? 'display' } : null };
}

/**
 * The venue on the slots: every slot but the lead's (Outside.ts draws the
 * shop kit there). `fog` is the backdrop colour the far stalls fade into.
 */
export function createHubVenue(kit: StreetKit, slots: readonly HubSlot[], locale: Locale, fog: Color): HubVenue {
  const owned: Owned = [];
  const group = new Group();
  group.name = 'hub';
  const node = (n: string) => {
    const m = kit.nodes.get(n);
    if (!m) throw new Error(`The street kit has no ${n}`);
    return m;
  };

  /* the fronts */
  const fronts: { slot: HubSlot; mesh: Mesh; material: ShaderMaterial }[] = [];
  const rows: SignRow[] = [];
  const signed: { slot: HubSlot; row: number }[] = [];
  let darkRow = -1;
  const pools: [number, number, number][] = [];
  let seed = 0;
  for (const slot of slots) {
    if (slot.kind === 'lead') continue;
    const d = dressingFor(slot, locale);
    const material = own(owned, streetMaterial(kit.lightMap, kit.k, slotPalette(d.colours), fog));
    material.uniforms.uSeed.value = (seed++ * 0.37) % 1;
    material.uniforms.uShopLit.value = d.lit;
    material.uniforms.uUpperLit.value = slot.kind === 'dark' ? 0 : d.lit > 0.5 ? 0.55 : 0.35;
    (material.uniforms.uWarm.value as Color).set(d.glow);
    const mesh = new Mesh(node(`street_${slot.variant}`).geometry, material);
    mesh.position.set(slot.x, 0, slot.z);
    mesh.rotation.y = slot.rotY;
    mesh.name = `hub-${slot.kind}-${slot.slug ?? slot.variant}`;
    group.add(mesh);
    fronts.push({ slot, mesh, material });
    if (d.sign && rows.length < MAX_SIGNS - 1) {
      // A wing stall is seen edge-on from the arrival axis: its name goes on a blade only (no skewed facade sign).
      signed.push({ slot, row: rows.length });
      rows.push({ ...d.sign, shape: slot.rotY !== 0 ? 'blade' : 'face' });
      if (slot.kind === 'dark') {
        darkRow = rows.length;
        rows.push({ ...d.sign, ink: LIVE_TUBE, glow: true });
      }
    }
    if (d.lit > 0.5) {
      const p = slotPoint(slot, -0.4, 0, 1.4);
      pools.push([p[0], p[2], 1]);
    }
  }

  /* the pavement under every street-kit front: its tiles along the frontage, turned with it */
  const tiles: Matrix4[] = [];
  for (const { slot } of fronts) {
    const n = Math.round(slot.width / TILE);
    for (let i = 0; i < n; i++) {
      const p = slotPoint(slot, -slot.width / 2 + (i + 0.5) * TILE, 0, 0);
      tiles.push(new Matrix4().makeRotationY(slot.rotY).setPosition(p[0], 0, p[2]));
    }
  }
  const paveMaterial = own(owned, streetMaterial(kit.lightMap, kit.k, slotPalette(ANONYMOUS.a), fog));
  const pavement = new InstancedMesh(node('street_pavement').geometry, paveMaterial, Math.max(tiles.length, 1));
  tiles.forEach((m, i) => pavement.setMatrixAt(i, m));
  pavement.count = tiles.length;
  pavement.instanceMatrix.needsUpdate = true;
  pavement.computeBoundingSphere();
  pavement.name = 'hub-pavement';
  group.add(pavement);

  /* the floor, wide enough for every slot and the camera's ground */
  const xs = slots.flatMap((s) => [s.x - 6, s.x + 6]);
  const zs = slots.flatMap((s) => [s.z - 8, s.z + 14]);
  const floor = own(owned, floorMaterial(fog));
  pools.slice(0, MAX_POOLS).forEach(([x, z, w], i) => floor.uniforms.uPools.value[i].set(x, z, w));
  const floorMesh = new Mesh(own(owned, new PlaneGeometry(Math.max(...xs) - Math.min(...xs) + 40, Math.max(...zs) - Math.min(...zs) + 40)), floor);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set((Math.max(...xs) + Math.min(...xs)) / 2, -0.002, (Math.max(...zs) + Math.min(...zs)) / 2);
  floorMesh.name = 'hub-floor';
  group.add(floorMesh);

  /* the signs: every face in one geometry, its UVs in its atlas row; the dark one's glow row apart */
  const atlas = rows.length ? signAtlas(rows) : null;
  if (atlas) own(owned, atlas.texture);
  const faceGeometry = (slot: HubSlot, row: number, idx: number) => {
    const cell = atlas!.cells[row];
    const src = node(`street_${slot.variant}_sign`).geometry;
    const pos = src.getAttribute('position');
    const uv = src.getAttribute('uv');
    const positions = new Float32Array(pos.count * 3);
    const uvs = new Float32Array(pos.count * 2);
    const ids = new Float32Array(pos.count).fill(idx);
    const out: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < pos.count; i++) {
      slotPoint(slot, pos.getX(i), pos.getY(i), pos.getZ(i), out);
      positions.set(out, i * 3);
      uvs[i * 2] = cell.u0 + uv.getX(i) * (cell.u1 - cell.u0);
      uvs[i * 2 + 1] = cell.v0 + uv.getY(i) * (cell.v1 - cell.v0);
    }
    const index = src.getIndex() ? Array.from(src.getIndex()!.array) : Array.from({ length: pos.count }, (_, i) => i);
    return { positions, uvs, ids, index };
  };
  /**
   * A blade sign for a wing stall: a board out from its facade, square to it, so it faces the
   * camera arriving along the plaza's axis (the facade itself is seen edge-on from there).
   */
  const BLADE = { out: 1.75, h: 0.46, y: 3.05 } as const;
  const bladeGeometry = (slot: HubSlot, row: number, idx: number) => {
    // The end of the frontage nearer the entrance (+z), just inside it.
    const lx = (slot.rotY > 0 ? -1 : 1) * (slot.width / 2 - 0.25);
    const a = slotPoint(slot, lx, 0, FACE_Z + 0.08);
    const b = slotPoint(slot, lx, 0, FACE_Z + 0.08 + BLADE.out);
    const x0 = Math.min(a[0], b[0]);
    const x1 = Math.max(a[0], b[0]);
    const z = a[2];
    const y0 = BLADE.y - BLADE.h / 2;
    const y1 = BLADE.y + BLADE.h / 2;
    const { u0, u1, v0, v1 } = atlas!.cells[row];
    // Facing +z (counter-clockwise seen from the entrance), the text reading left to right from there.
    return {
      positions: new Float32Array([x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z]),
      uvs: new Float32Array([u0, v1, u1, v1, u1, v0, u0, v0]),
      ids: new Float32Array(4).fill(idx),
      index: [0, 1, 2, 0, 2, 3],
    };
  };
  const merge = (parts: ReturnType<typeof faceGeometry>[]) => {
    const g = own(owned, new BufferGeometry());
    let offset = 0;
    const index: number[] = [];
    for (const p of parts) {
      for (const i of p.index) index.push(i + offset);
      offset += p.positions.length / 3;
    }
    const cat = (key: 'positions' | 'uvs' | 'ids') => {
      const total = parts.reduce((n, p) => n + p[key].length, 0);
      const a = new Float32Array(total);
      let at = 0;
      for (const p of parts) {
        a.set(p[key], at);
        at += p[key].length;
      }
      return a;
    };
    g.setAttribute('position', new BufferAttribute(cat('positions'), 3));
    g.setAttribute('uv', new BufferAttribute(cat('uvs'), 2));
    g.setAttribute('aSign', new BufferAttribute(cat('ids'), 1));
    g.setIndex(index);
    g.computeBoundingSphere();
    return g;
  };
  let signs: ShaderMaterial | null = null;
  let glow: ShaderMaterial | null = null;
  if (atlas && signed.length) {
    signs = own(owned, signMaterial(atlas.texture, fog));
    const parts = signed.map(({ slot, row }, i) => (slot.rotY !== 0 ? bladeGeometry(slot, row, i) : faceGeometry(slot, row, i)));
    const signMesh = new Mesh(merge(parts), signs);
    signMesh.name = 'hub-signs';
    signMesh.renderOrder = 1;
    group.add(signMesh);
    const dark = signed.find((s) => s.slot.kind === 'dark');
    if (dark && darkRow >= 0) {
      glow = own(owned, glowMaterial(atlas.texture));
      const glowMesh = new Mesh(merge([faceGeometry(dark.slot, darkRow, 0)]), glow);
      // Just in front of the board, so the light sits on its letters.
      const n = slotPoint(dark.slot, 0, 0, 0.004);
      glowMesh.position.set(n[0] - dark.slot.x, 0, n[2] - dark.slot.z);
      glowMesh.renderOrder = 2;
      glowMesh.name = 'hub-dark-glow';
      group.add(glowMesh);
    }
  }
  const signLevel = (slot: HubSlot) => (slot.kind === 'dark' ? 0.32 : slot.kind === 'filler' ? 0 : 0.95);
  const glowMesh = group.getObjectByName('hub-dark-glow');
  const culled = new Map<HubSlot, boolean>();

  return {
    group,
    update(f) {
      for (const { slot, mesh, material } of fronts) {
        material.uniforms.uAmbient.value.copy(f.ambient).multiplyScalar(f.light);
        material.uniforms.uHover.value = slot.index >= 0 && slot.index === f.hover ? 1 : 0;
        // Lite (spec §8b cut order): the far fronts go (their signs with them); the dark stall (the call to action) never does.
        mesh.visible = !f.lite || slot.kind === 'dark' || Math.hypot(slot.x - f.camera.position.x, 2 - f.camera.position.y, slot.z - f.camera.position.z) < LITE_REACH;
        culled.set(slot, !mesh.visible);
      }
      paveMaterial.uniforms.uAmbient.value.copy(f.ambient).multiplyScalar(f.light);
      floor.uniforms.uAmbient.value.copy(f.ambient).multiplyScalar(f.light);
      if (signs) {
        const levels = signs.uniforms.uLevels.value as number[];
        signed.forEach(({ slot }, i) => {
          levels[i] = culled.get(slot) ? -1 : signLevel(slot) * (0.25 + 0.75 * f.light) * (slot.index >= 0 && slot.index === f.hover ? 1.25 : 1);
        });
      }
      if (glow) glow.uniforms.uStrength.value = 1.6 * f.flicker * f.light;
      if (glowMesh) glowMesh.visible = f.flicker > 0.001;
    },
    dispose() {
      for (const d of owned) d.dispose();
    },
  };
}

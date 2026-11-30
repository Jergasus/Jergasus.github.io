import { BufferAttribute, Mesh, Vector3, type BufferGeometry } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { streetState } from '../state';
import { computeOutlineNormals } from './outline';

/** The Blender kit (art/blender/build_street.py, contract in public/street/README.md). */
export const KIT_URL = '/street/street.glb';

export const KIT_MESHES = [
  'yatai_base',
  'noren_panel',
  'screen_slot',
  'prop_sweets',
  'prop_games',
  'prop_omikuji',
  'prop_ball',
  'prop_masks',
  'prop_closed_shutter',
  'torii',
  'shrine',
  'lantern',
  'ground_tile',
  'bg_stall_silhouette',
  'person_a',
  'person_b',
  'person_c',
  'person_d',
  'goldfish',
  'omikuji_paper',
  'ball',
  'incense',
] as const;
export type KitMesh = (typeof KIT_MESHES)[number];

export const KIT_ANCHORS = [
  'anchor_screen',
  'anchor_prop',
  'anchor_noren_0',
  'anchor_noren_1',
  'anchor_noren_2',
  'anchor_noren_3',
  'anchor_shutter',
  'anchor_lantern_0',
  'anchor_lantern_1',
  'anchor_sign',
] as const;
export type KitAnchor = (typeof KIT_ANCHORS)[number];

export interface Kit {
  /** Ready-to-use geometry per kit node: RGB `color`, a `motion` weight and `outlineNormal`. */
  geometry: Record<KitMesh, BufferGeometry>;
  /** Stall-local attach points (children of `yatai_base`, which has an identity transform). */
  anchors: Record<KitAnchor, Vector3>;
}

/**
 * The kit's vertex colour alpha is a MOTION WEIGHT, not opacity. Splits it
 * off: `color` becomes RGB and the weight moves to a float `motion`
 * attribute (0 where there was no alpha), so no material can ever treat it as
 * transparency, and the wind shaders (Task 10) read `motion`.
 */
export function splitMotion(geometry: BufferGeometry): BufferGeometry {
  const color = geometry.getAttribute('color');
  const count = geometry.getAttribute('position').count;
  const motion = new Float32Array(count);
  if (color && color.itemSize === 4) {
    const rgb = new Float32Array(color.count * 3);
    for (let i = 0; i < color.count; i++) {
      rgb[i * 3] = color.getX(i);
      rgb[i * 3 + 1] = color.getY(i);
      rgb[i * 3 + 2] = color.getZ(i);
      motion[i] = color.getW(i);
    }
    geometry.setAttribute('color', new BufferAttribute(rgb, 3));
  }
  geometry.setAttribute('motion', new BufferAttribute(motion, 1));
  return geometry;
}

let pending: Promise<Kit> | null = null;
let loaded = false;

/** Share of the bar the download fills; parsing and building fill the rest (the last step is `ready`). */
const DOWNLOAD_SHARE = 0.85;

/**
 * Loads and prepares the kit once (cached). Meshopt decodes with the bundled
 * decoder: no CDN. A failure stays cached too: `use()` re-renders after a
 * rejection, and a fresh promise there would suspend forever instead of
 * reaching the error boundary (the street then reports `failed`).
 */
export function loadKit(): Promise<Kit> {
  pending ??= load();
  // A remount reuses the cached kit: the loader has nothing left to wait for.
  if (loaded) streetState.loadProgress = 1;
  return pending;
}

async function load(): Promise<Kit> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(KIT_URL, (event) => {
    // Compressed responses report `loaded` in decoded bytes against an encoded total: cap the share, never overshoot.
    if (event.lengthComputable && event.total > 0) {
      streetState.loadProgress = Math.max(streetState.loadProgress, Math.min(event.loaded / event.total, 1) * DOWNLOAD_SHARE);
    }
  });
  streetState.loadProgress = Math.max(streetState.loadProgress, DOWNLOAD_SHARE);
  const geometry: Partial<Record<KitMesh, BufferGeometry>> = {};
  const anchors: Partial<Record<KitAnchor, Vector3>> = {};
  gltf.scene.traverse((node) => {
    if (node instanceof Mesh && (KIT_MESHES as readonly string[]).includes(node.name)) {
      const geo = splitMotion(node.geometry as BufferGeometry);
      computeOutlineNormals(geo);
      geo.computeBoundingSphere();
      geometry[node.name as KitMesh] = geo;
    } else if ((KIT_ANCHORS as readonly string[]).includes(node.name)) {
      anchors[node.name as KitAnchor] = node.position.clone();
    }
  });
  for (const name of KIT_MESHES) if (!geometry[name]) throw new Error(`street.glb: missing ${name}`);
  for (const name of KIT_ANCHORS) if (!anchors[name]) throw new Error(`street.glb: missing ${name}`);
  loaded = true;
  streetState.loadProgress = 1;
  return { geometry: geometry as Kit['geometry'], anchors: anchors as Kit['anchors'] };
}

import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { SRGBColorSpace, TextureLoader, type Mesh, type Texture } from 'three';
import { stageState } from '../state';

/** Share of the bar the download fills; parsing and building fill the rest (the last step is `ready`). */
const DOWNLOAD_SHARE = 0.85;

const pending = new Map<string, Promise<GLTF>>();
const loaded = new Set<string>();
/** URLs whose load failed: kept cached for this mount, forgotten on the next (forgetFailedLoads). */
const failed = new Set<string>();

/**
 * Loads a GLB once per URL (cached). Meshopt decodes with the bundled
 * decoder: no CDN. A failure stays cached too: `use()` re-renders after a
 * rejection, and a fresh promise there would suspend forever instead of
 * reaching the error boundary (the stage then reports `failed`).
 * `stageState.loadProgress` follows the download for the sign loader.
 */
export function loadGlb(url: string): Promise<GLTF> {
  let promise = pending.get(url);
  if (!promise) {
    promise = load(url);
    promise.catch(() => failed.add(url));
    pending.set(url, promise);
  }
  // A remount reuses the cached model: the loader has nothing left to wait for.
  if (loaded.has(url)) stageState.loadProgress = 1;
  return promise;
}

async function load(url: string): Promise<GLTF> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url, (event) => {
    // Compressed responses report `loaded` in decoded bytes against an encoded total: cap the share, never overshoot.
    if (event.lengthComputable && event.total > 0) {
      stageState.loadProgress = Math.max(stageState.loadProgress, Math.min(event.loaded / event.total, 1) * DOWNLOAD_SHARE);
    }
  });
  loaded.add(url);
  stageState.loadProgress = 1;
  return gltf;
}

/** The shop kit (art/blender/SHOP_CONTRACT.md): its nodes by name, the lightmap and K. */
export interface ShopKit {
  nodes: ReadonlyMap<string, Mesh>;
  lightMap: Texture;
  /** `scene.userData.lightmapIntensity`: lit colour = albedo × texel × K. */
  k: number;
}

const SHOP_URL = '/shop/shop.glb';
const LIGHTMAP_URL = '/shop/lightmap-0.webp';
let shop: Promise<ShopKit> | null = null;
let shopFailed = false;

/**
 * Drops the loads that failed, so a later mount of the stage tries again
 * (a flaky network, a deploy mid-visit). Called when the scene unmounts:
 * within one mount a failure must stay cached (see loadGlb).
 */
export function forgetFailedLoads(): void {
  for (const url of failed) pending.delete(url);
  failed.clear();
  if (shopFailed) {
    shop = null;
    shopFailed = false;
  }
}

/**
 * The GLB, its lightmap (sRGB, UV2, not flipped) and the page fonts (the sign
 * is drawn with them), once per session. Like loadGlb, a failure stays cached
 * for this mount so the error boundary sees it; the next mount retries.
 */
export function loadShop(): Promise<ShopKit> {
  shop ??= Promise.all([
    loadGlb(SHOP_URL),
    new TextureLoader().loadAsync(LIGHTMAP_URL),
    document.fonts.ready,
  ]).then(([gltf, lightMap]) => {
    lightMap.flipY = false;
    lightMap.channel = 1;
    lightMap.colorSpace = SRGBColorSpace;
    const nodes = new Map<string, Mesh>();
    gltf.scene.traverse((object) => {
      if ((object as Mesh).isMesh) nodes.set(object.name, object as Mesh);
    });
    const k = Number(gltf.scene.userData.lightmapIntensity ?? gltf.userData.lightmapIntensity ?? 1);
    return { nodes, lightMap, k };
  });
  shop.catch(() => {
    shopFailed = true;
  });
  return shop;
}

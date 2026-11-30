import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { stageState } from '../state';

/** Share of the bar the download fills; parsing and building fill the rest (the last step is `ready`). */
const DOWNLOAD_SHARE = 0.85;

const pending = new Map<string, Promise<GLTF>>();
const loaded = new Set<string>();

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

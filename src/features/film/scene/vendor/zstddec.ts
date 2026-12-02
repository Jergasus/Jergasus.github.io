/*
 * Stands in for three's zstd decoder (three/examples/jsm/libs/zstddec.module.js, ~17 KB gzip of inline
 * WebAssembly) in the 3D chunk. KTX2Loader only needs it for Zstandard-supercompressed textures, and the
 * plaza ships Basis ETC1S (basis-lz) only (art/realtime/plaza/pack.sh), which the Basis transcoder
 * handles. Aliased in next.config.ts (turbopack.resolveAlias); a zstd texture fails loudly, never silently.
 */
export class ZSTDDecoder {
  init(): Promise<void> {
    return Promise.resolve();
  }

  decode(): Uint8Array {
    throw new Error('zstd-supercompressed KTX2 is not shipped: encode the plaza maps as Basis ETC1S (pack.sh)');
  }
}

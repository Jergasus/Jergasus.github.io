import {
  BufferAttribute,
  DataTexture,
  MeshToonMaterial,
  NearestFilter,
  RedFormat,
  type BufferGeometry,
  type ColorRepresentation,
} from 'three';

let gradient: DataTexture | null = null;

/** The shared 3-step light ramp: shadow, mid, lit. Hard steps (NearestFilter). */
export function toonGradient(): DataTexture {
  if (!gradient) {
    gradient = new DataTexture(new Uint8Array([92, 178, 255]), 3, 1, RedFormat);
    gradient.minFilter = NearestFilter;
    gradient.magFilter = NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

/**
 * Cel-shaded material for the kit: vertex colours times `color` (white by
 * default), lit through the 3-step ramp. The kit's colour attribute is RGB
 * only (kit.ts moves its alpha, a motion weight, to `motion`), so nothing
 * here can ever read that weight as opacity.
 */
export function toonMaterial(color?: ColorRepresentation): MeshToonMaterial {
  return new MeshToonMaterial({ color: color ?? 0xffffff, vertexColors: true, gradientMap: toonGradient() });
}

/** Gives a code-built geometry a flat vertex colour (linear RGB), for `toonMaterial`. */
export function paint(geometry: BufferGeometry, linear: [number, number, number]): BufferGeometry {
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set(linear, i * 3);
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

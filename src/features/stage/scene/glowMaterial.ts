import {
  CanvasTexture,
  Color,
  CustomBlending,
  NormalBlending,
  OneFactor,
  ShaderMaterial,
  SpriteMaterial,
  SRGBColorSpace,
  SrcAlphaFactor,
  ZeroFactor,
  type Material,
  type Texture,
} from 'three';

/**
 * Additive light over a transparent canvas: colour is added, alpha is left as
 * it was. Plain AdditiveBlending also adds to alpha, which would darken the
 * CSS backdrop behind a glow instead of brightening it.
 */
export function additive<M extends Material>(material: M): M {
  material.transparent = true;
  material.depthWrite = false;
  material.blending = CustomBlending;
  material.blendSrc = SrcAlphaFactor;
  material.blendDst = OneFactor;
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneFactor;
  return material;
}

let radial: CanvasTexture | null = null;

/** A soft round falloff (white, alpha), shared by every glow sprite. */
export function radialTexture(): CanvasTexture {
  if (radial) return radial;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  // A smooth, bloom-like falloff: bright core, long soft tail, exactly 0 at the rim.
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    gradient.addColorStop(t, `rgba(255,255,255,${((1 - t) ** 2.2).toFixed(4)})`);
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  radial = new CanvasTexture(canvas);
  radial.colorSpace = SRGBColorSpace;
  return radial;
}

/** A camera-facing glow: additive, discarded where the falloff is nearly nothing. */
export function glowSprite(map: Texture = radialTexture()): SpriteMaterial {
  return additive(new SpriteMaterial({ map, color: new Color(0, 0, 0), alphaTest: 0.004, depthTest: true, fog: false }));
}

const RADIAL_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

/**
 * A radial falloff from UV (0.5, 0.5), the shared glow coordinate of the kit's
 * `layer_lights` (lamps sit at the centre, the sign card spans 0–1, the door
 * spill runs out from v = 0.5). Fragments outside the radius are discarded.
 */
const RADIAL_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uDark;
varying vec2 vUv;
void main() {
  float d = distance( vUv, vec2( 0.5 ) ) * 2.0;
  if ( d >= 1.0 ) discard;
  float f = ( 1.0 - d );
  f *= f;
  gl_FragColor = vec4( uColor, f * uOpacity );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= 1.0 - uDark;
}
`;

export interface RadialMaterial extends ShaderMaterial {
  uniforms: { uColor: { value: Color }; uOpacity: { value: number }; uDark: { value: number } };
}

/** Additive radial glow (light), or with `shadow` a dark radial patch in normal blending (a contact shadow). */
export function radialMaterial(shadow = false): RadialMaterial {
  const material = new ShaderMaterial({
    uniforms: { uColor: { value: new Color(0, 0, 0) }, uOpacity: { value: 1 }, uDark: { value: shadow ? 1 : 0 } },
    vertexShader: RADIAL_VERTEX,
    fragmentShader: RADIAL_FRAGMENT,
    toneMapped: !shadow,
  }) as RadialMaterial;
  if (shadow) {
    material.transparent = true;
    material.depthWrite = false;
    material.blending = NormalBlending;
  } else additive(material);
  return material;
}

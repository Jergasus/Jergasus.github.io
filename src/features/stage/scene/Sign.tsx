'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { Color, Mesh, MeshBasicMaterial, PlaneGeometry, type BufferGeometry, type Group } from 'three';
import type { Dressing } from '@/content/showcase';
import type { Locale } from '@/i18n/routing';
import { shownDressing } from '../director';
import { stageState } from '../state';
import { bakedMaterial, type BakedMaterial } from './bakedMaterial';
import { additive } from './glowMaterial';
import type { Palette } from './palette';
import type { ShopRig } from './shopRig';
import { HALO_PLANE, LIT_CORE, SIGN_GLOW, SIGN_STYLE, signArt } from './signArt';

export { SIGN_GLOW, SIGN_STYLE, signArt, type SignStyle } from './signArt';

const LIT_CORE_COLOR = new Color(LIT_CORE);

/*
 * The shop sign (spec §8.1b): text drawn into a CanvasTexture with the page's
 * own self-hosted display face (Schibsted Grotesk), per dressing and locale,
 * never baked into the GLB. Three layers on the kit's `sign_face` plane:
 * - paint: the lettering as painted on the board, lit by the bake (so it is
 *   dark at night and catches the cursor light);
 * - core: the same letters, emissive, brightening with `lights`;
 * - halo: a blurred copy around them, additive, in the dressing's glow colour.
 * Le Tigre is a neon (pink glow, white core, outlined tubes); Los 3 Toboganes
 * is a painted serif sign that does not glow.
 */

/** One dressing's three sign layers. */
interface SignLayers {
  dressing: Dressing | null;
  paint: Mesh<BufferGeometry, BakedMaterial>;
  core: Mesh<BufferGeometry, MeshBasicMaterial>;
  halo: Mesh<PlaneGeometry, MeshBasicMaterial>;
}

const DRESSING_LIST: readonly Dressing[] = ['neutral', 'le-tigre-cakes', 'los-3-toboganes'];

function createLayers(rig: ShopRig, parent: Group): SignLayers {
  const face = rig.kit.nodes.get('sign_face')!;
  // The board face (the kit's sign_face is the board's painted front, baked as such).
  const paint = new Mesh(face.geometry, bakedMaterial('#ffffff', rig.kit.lightMap, rig.kit.k));
  paint.material.transparent = true;
  paint.renderOrder = 1;
  const core = new Mesh(face.geometry, additive(new MeshBasicMaterial({ color: new Color(0, 0, 0) })));
  core.renderOrder = 2;
  const box = face.geometry.boundingBox ?? (face.geometry.computeBoundingBox(), face.geometry.boundingBox!);
  const halo = new Mesh(new PlaneGeometry(HALO_PLANE.w, HALO_PLANE.h), additive(new MeshBasicMaterial({ color: new Color(0, 0, 0) })));
  halo.position.set((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.max.z + 0.004);
  halo.renderOrder = 3;
  // PlaneGeometry has three's UVs (v up): this canvas texture is not flipped, so flip the plane's v instead.
  const uv = halo.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  for (const mesh of [paint, core, halo]) {
    mesh.name = 'sign';
    parent.add(mesh);
  }
  return { dressing: null, paint, core, halo };
}

/** Points one set of layers at a dressing (swapping its textures) and lights it by `weight` of the cross-fade. */
function show(
  layers: SignLayers,
  layer: 0 | 1,
  dressing: Dressing,
  locale: Locale,
  weight: number,
  lights: number,
  ambient: Color,
  palette: Palette,
  explode: number,
): void {
  const visible = weight > 0.002;
  layers.paint.visible = visible;
  if (layers.dressing !== dressing && visible) {
    const art = signArt(dressing, locale);
    layers.paint.material.map = art.paint;
    layers.core.material.map = art.core;
    layers.halo.material.map = art.halo;
    layers.paint.material.needsUpdate = true;
    layers.core.material.needsUpdate = true;
    layers.halo.material.needsUpdate = true;
    layers.dressing = dressing;
  }
  const style = SIGN_STYLE[dressing];
  const glows = visible && style !== 'painted';
  layers.core.visible = layers.halo.visible = glows;
  if (!visible) return;
  // Paint: opaque for the dressing being left; the incoming one fades in over it.
  layers.paint.material.opacity = layer === 0 ? 1 : weight;
  layers.paint.material.userData.ambient.value.copy(ambient);
  if (!glows) return;
  // Core: the lit letters (the neon canvas carries its own colours).
  if (style === 'neon') layers.core.material.color.setRGB(1, 1, 1);
  else layers.core.material.color.copy(LIT_CORE_COLOR);
  // In the explode the floating board is greyer and its letters glow softer, so they read on the light block.
  layers.core.material.color.multiplyScalar(lights * weight * (style === 'neon' ? 1 : 0.85) * (1 - 0.45 * explode));
  layers.halo.material.color.copy(palette.glow).multiplyScalar(lights * weight * SIGN_GLOW[style].halo);
}

/**
 * The sign on the shop's light layer: the dressing being left and the one
 * coming in cross-fade by `dressingMix` (spec §8.1: a material cross-fade
 * plus a sign swap). Up to six draw calls while mixing, three otherwise.
 */
export function Sign({ rig, locale }: { rig: RefObject<ShopRig | null>; locale: Locale }) {
  const layers = useRef<[SignLayers, SignLayers] | null>(null);

  useEffect(() => {
    const shop = rig.current;
    if (!shop) return;
    const parent = shop.front;
    const pair: [SignLayers, SignLayers] = [createLayers(shop, parent), createLayers(shop, parent)];
    // Only the sign on screen is drawn now; the others when the page is idle, not mid-scroll.
    signArt(shownDressing(stageState.frame), locale);
    const later = () => {
      for (const d of DRESSING_LIST) signArt(d, locale);
    };
    const idle = typeof window.requestIdleCallback === 'function';
    const handle = idle ? window.requestIdleCallback(later, { timeout: 4000 }) : window.setTimeout(later, 1500);
    layers.current = pair;
    return () => {
      if (idle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
      layers.current = null;
      for (const l of pair) {
        for (const mesh of [l.paint, l.core, l.halo]) {
          parent.remove(mesh);
          mesh.material.dispose();
        }
        l.halo.geometry.dispose();
      }
    };
  }, [rig, locale]);

  useFrame(() => {
    const pair = layers.current;
    const shop = rig.current;
    if (!pair || !shop) return;
    const f = stageState.frame;
    const ambient = shop.ambient.sign;
    const mixing = f.dressingTo !== f.dressing;
    show(pair[0], 0, f.dressing, locale, mixing ? 1 - f.dressingMix : 1, f.lights, ambient, shop.palettes[f.dressing], f.explode);
    show(pair[1], 1, f.dressingTo, locale, mixing ? f.dressingMix : 0, f.lights, ambient, shop.palettes[f.dressingTo], f.explode);
  });

  return null;
}

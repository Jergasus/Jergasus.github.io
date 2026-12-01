'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { BufferGeometry, Color, Mesh, Sprite, type Group, type SpriteMaterial } from 'three';
import { stageState } from '../state';
import { TIER_SETTINGS, type LiveTier } from '../tier';
import { radialMaterial, glowSprite, type RadialMaterial } from './glowMaterial';
import type { ShopRig } from './shopRig';
import { SIGN_GLOW, SIGN_STYLE } from './signArt';

/*
 * The light that is not baked (spec §7): emissive cards and additive sprites,
 * never post-processing.
 * - the kit's `layer_lights`, split by part: the two pendant lamps and the sign
 *   card come on with `lights`, the door spill on the pavement with `door`;
 * - a soft sprite in front of the window (the room's light, or the site's);
 * - a sprite at the open door, so the light reaches toward you (esc-6);
 * - on the full tier with a desktop pointer, a fake bloom: larger, fainter
 *   sprites around the sign and the door.
 */

const WARM = new Color('#ffb46a');
const FINE = '(hover: hover) and (pointer: fine)';

type LightPart = 'lamps' | 'card' | 'spill';

/** Splits `layer_lights` into its parts by where each triangle sits (README: lamps inside, card at the sign, spill on the pavement). */
function splitLights(source: BufferGeometry): Record<LightPart, BufferGeometry> {
  const index = source.getIndex()!;
  const pos = source.getAttribute('position');
  const lists: Record<LightPart, number[]> = { lamps: [], card: [], spill: [] };
  for (let i = 0; i < index.count; i += 3) {
    let y = 0;
    let z = 0;
    for (let k = 0; k < 3; k++) {
      const v = index.getX(i + k);
      y += pos.getY(v) / 3;
      z += pos.getZ(v) / 3;
    }
    const part: LightPart = y < 0.5 ? 'spill' : z > -1.25 ? 'card' : 'lamps';
    lists[part].push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  }
  const make = (list: number[]) => {
    const g = new BufferGeometry();
    for (const name of Object.keys(source.attributes)) g.setAttribute(name, source.getAttribute(name));
    g.setIndex(list);
    g.computeBoundingSphere();
    return g;
  };
  return { lamps: make(lists.lamps), card: make(lists.card), spill: make(lists.spill) };
}

interface GlowSet {
  parts: Record<LightPart, Mesh<BufferGeometry, RadialMaterial>>;
  window: Sprite;
  door: Sprite;
  bloom: { sign: Sprite; door: Sprite } | null;
  dispose: () => void;
}

function sprite(parent: Group, x: number, y: number, z: number, w: number, h: number): Sprite {
  const s = new Sprite(glowSprite());
  s.position.set(x, y, z);
  s.scale.set(w, h, 1);
  s.renderOrder = 4;
  parent.add(s);
  return s;
}

function createGlow(rig: ShopRig, bloom: boolean): GlowSet {
  const split = splitLights(rig.kit.nodes.get('layer_lights')!.geometry);
  const parts = {} as GlowSet['parts'];
  for (const name of ['lamps', 'card', 'spill'] as const) {
    const mesh = new Mesh(split[name], radialMaterial());
    mesh.name = `light-${name}`;
    mesh.renderOrder = 3;
    rig.front.add(mesh);
    parts[name] = mesh;
  }
  // The window glass spans x −1.66..0.36, y 1.03..2.24; the door opening sits around x 1.17.
  const pane = sprite(rig.front, -0.65, 1.63, -1.3, 3.4, 2.3);
  const door = sprite(rig.body, 1.17, 1.2, -1.05, 2.4, 3.2);
  const extra = bloom
    ? { sign: sprite(rig.front, 0, 2.99, -1.05, 6.4, 2.1), door: sprite(rig.body, 1.17, 0.9, -0.4, 6, 5) }
    : null;
  const sprites = [pane, door, ...(extra ? [extra.sign, extra.door] : [])];
  return {
    parts,
    window: pane,
    door,
    bloom: extra,
    dispose: () => {
      for (const mesh of Object.values(parts)) {
        mesh.removeFromParent();
        mesh.material.dispose();
        mesh.geometry.dispose();
      }
      for (const s of sprites) {
        s.removeFromParent();
        s.material.dispose();
      }
    },
  };
}

function tint(sprite: Sprite, color: Color, k: number): void {
  (sprite.material as SpriteMaterial).color.copy(color).multiplyScalar(k);
  sprite.visible = k > 0.002;
}

function light(mesh: Mesh<BufferGeometry, RadialMaterial>, color: Color, k: number): void {
  mesh.material.uniforms.uColor.value.copy(color).multiplyScalar(k);
  mesh.visible = k > 0.002;
}

/** A sign glow role (SIGN_GLOW), blended across a dressing cross-fade. */
function signGlow(role: 'card' | 'bloom', from: keyof typeof SIGN_GLOW, to: keyof typeof SIGN_GLOW, mix: number): number {
  return SIGN_GLOW[from][role] * (1 - mix) + SIGN_GLOW[to][role] * mix;
}

export function Glow({ rig, tier }: { rig: RefObject<ShopRig | null>; tier: LiveTier }) {
  const glow = useRef<GlowSet | null>(null);

  useEffect(() => {
    const shop = rig.current;
    if (!shop) return;
    const bloom = TIER_SETTINGS[tier].bloom && window.matchMedia(FINE).matches;
    const created = createGlow(shop, bloom);
    glow.current = created;
    return () => {
      glow.current = null;
      created.dispose();
    };
  }, [rig, tier]);

  useFrame(() => {
    const g = glow.current;
    const shop = rig.current;
    if (!g || !shop || !shop.root.visible) return;
    const f = stageState.frame;
    const p = shop.palette;
    const mix = f.dressingTo !== f.dressing ? f.dressingMix : 0;
    const from = SIGN_STYLE[f.dressing];
    const to = SIGN_STYLE[f.dressingTo];

    light(g.parts.lamps, WARM, 2.2 * f.lights);
    light(g.parts.card, p.glow, f.lights * signGlow('card', from, to, mix));
    light(g.parts.spill, WARM, 2.4 * f.door);

    // The window: the warm room behind clear glass (a site in the window is its own light: Screens.tsx).
    tint(g.window, WARM, f.screen ? 0 : 0.3 * f.lights * f.shutter * Math.max(0, 1 - f.explode / 0.3));
    tint(g.door, WARM, 0.8 * f.door);
    if (g.bloom) {
      tint(g.bloom.sign, p.glow, f.lights * signGlow('bloom', from, to, mix));
      tint(g.bloom.door, WARM, 0.32 * f.door);
    }
  });

  return null;
}

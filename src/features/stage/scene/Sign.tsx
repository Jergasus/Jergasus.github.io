'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { CanvasTexture, Color, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, type BufferGeometry, type Group } from 'three';
import { DRESSINGS } from '@/content/dressings';
import type { Dressing } from '@/content/showcase';
import type { Locale } from '@/i18n/routing';
import { shownDressing } from '../director';
import { stageState } from '../state';
import { bakedMaterial, type BakedMaterial } from './bakedMaterial';
import { additive } from './glowMaterial';
import type { Palette } from './palette';
import type { ShopRig } from './shopRig';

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

export type SignStyle = 'lit' | 'neon' | 'painted';
export const SIGN_STYLE: Record<Dressing, SignStyle> = {
  neutral: 'lit',
  'le-tigre-cakes': 'neon',
  'los-3-toboganes': 'painted',
};

/**
 * How much each style glows, by role, in one place (Glow.tsx reads it too):
 * `halo` the blurred letters, `card` the kit's soft sign card, `bloom` the
 * fake-bloom sprite (full tier), `blur` the halo's two blur radii (m). A lit
 * sign keeps its glow tight so its letters never smear into the board (esc-2);
 * the neon's is pink and close to the tubes (esc-3); a painted sign has none.
 */
export const SIGN_GLOW: Record<SignStyle, { halo: number; card: number; bloom: number; blur: readonly [number, number] }> = {
  lit: { halo: 0.05, card: 0.03, bloom: 0.025, blur: [0.02, 0.05] },
  neon: { halo: 0.5, card: 0.14, bloom: 0.06, blur: [0.015, 0.045] },
  painted: { halo: 0, card: 0, bloom: 0, blur: [0, 0] },
};
/** The emissive core of a lit sign: a warm white (esc-2). */
const LIT_CORE = new Color('#fff0dc');

/** sign_face is 3.44 × 0.24 m (README): the face canvas keeps that 14.3:1. */
const FACE = { w: 2048, h: 144, m: [3.44, 0.24] as const };
/** The halo spills past the board: a larger plane and a coarser canvas at the same px/m on both axes. */
const HALO_PLANE = { w: 3.44 * 1.16, h: 0.24 * 3.4 };
const HALO_CANVAS = { w: 1024, h: Math.round((1024 * HALO_PLANE.h) / HALO_PLANE.w) };

/**
 * The fonts, as CSS families. The display face is next/font's own family
 * (read from --ff-display). There is no self-hosted serif: the painted
 * Toboganes sign uses the system serif (Georgia and its equivalents).
 */
function family(font: 'display' | 'serif'): string {
  if (font === 'serif') return 'Georgia, "Times New Roman", "Noto Serif", serif';
  const display = getComputedStyle(document.documentElement).getPropertyValue('--ff-display').trim();
  return display || '"Helvetica Neue", Arial, sans-serif';
}

interface SignArt {
  /** The board as painted: the dressing's facade colour with the lettering on it (opaque, lit by the bake). */
  paint: CanvasTexture;
  /** The lit letters: white, or the coloured neon tubes. Additive. None for a painted sign. */
  core: CanvasTexture | null;
  /** White, blurred: the halo. None for a painted sign. */
  halo: CanvasTexture | null;
}

interface Lettering {
  text: string;
  font: string;
  size: number;
  spacing: number;
  style: SignStyle;
}

function lettering(dressing: Dressing, locale: Locale): Lettering {
  const spec = DRESSINGS[dressing].sign;
  const style = SIGN_STYLE[dressing];
  const weight = spec.font === 'serif' ? 700 : 800;
  // Sizes as a share of the board's height, matched to esc-2 (lit), esc-3 (neon) and esc-4 (serif).
  const share = style === 'painted' ? 0.82 : style === 'neon' ? 0.94 : 0.7;
  return {
    text: spec.text[locale],
    font: `${weight} {size}px ${family(spec.font)}`,
    size: FACE.h * share,
    spacing: style === 'painted' ? 0.02 : style === 'neon' ? 0.06 : 0.01,
    style,
  };
}

type Ctx = CanvasRenderingContext2D & { letterSpacing?: string };

/** Sets the font, shrinking it until the text fits `maxWidth`; returns the baseline that centres the caps. */
function fit(ctx: Ctx, l: Lettering, scale: number, maxWidth: number, height: number): number {
  let size = l.size * scale;
  for (let i = 0; i < 12; i++) {
    ctx.font = l.font.replace('{size}', size.toFixed(1));
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${(size * l.spacing).toFixed(1)}px`;
    if (ctx.measureText(l.text).width <= maxWidth) break;
    size *= 0.94;
  }
  const m = ctx.measureText(l.text);
  const ascent = m.actualBoundingBoxAscent || size * 0.72;
  const descent = m.actualBoundingBoxDescent || 0;
  return height / 2 + (ascent - descent) / 2;
}

function canvas(w: number, h: number): { el: HTMLCanvasElement; ctx: Ctx } {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  const ctx = el.getContext('2d')! as Ctx;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  return { el, ctx };
}

function texture(el: HTMLCanvasElement): CanvasTexture {
  const t = new CanvasTexture(el);
  t.colorSpace = SRGBColorSpace;
  // glTF UVs: v runs down the image, so the canvas must not be flipped.
  t.flipY = false;
  t.anisotropy = 4;
  return t;
}

function draw(dressing: Dressing, locale: Locale): SignArt {
  const l = lettering(dressing, locale);
  const spec = DRESSINGS[dressing];
  const neonStroke = (size: number) => Math.max(2, size * 0.032);
  const letters = (ctx: Ctx, baseline: number) => {
    if (l.style === 'neon') ctx.strokeText(l.text, FACE.w / 2, baseline);
    else ctx.fillText(l.text, FACE.w / 2, baseline);
  };

  // The paint: the board in the facade colour, the lettering in the sign colour (a neon's unlit tubes in the trim colour).
  const paint = canvas(FACE.w, FACE.h);
  const baseline = fit(paint.ctx, l, 1, FACE.w * 0.92, FACE.h);
  const size = parseFloat(paint.ctx.font.match(/([\d.]+)px/)![1]);
  paint.ctx.fillStyle = spec.facade;
  paint.ctx.fillRect(0, 0, FACE.w, FACE.h);
  paint.ctx.lineJoin = 'round';
  paint.ctx.lineWidth = neonStroke(size);
  paint.ctx.fillStyle = paint.ctx.strokeStyle = l.style === 'neon' ? spec.trim : spec.sign.color;
  letters(paint.ctx, baseline);

  // A painted sign does not glow: no core, no halo (2.1 MB of canvas not drawn).
  if (l.style === 'painted') return { paint: texture(paint.el), core: null, halo: null };

  // The core: white letters, or a neon tube (a close pink glow under a white core).
  const core = canvas(FACE.w, FACE.h);
  fit(core.ctx, l, 1, FACE.w * 0.92, FACE.h);
  core.ctx.lineJoin = 'round';
  if (l.style === 'neon') {
    core.ctx.shadowColor = spec.sign.glow;
    core.ctx.strokeStyle = spec.sign.glow;
    core.ctx.shadowBlur = size * 0.06;
    core.ctx.lineWidth = neonStroke(size) * 1.4;
    letters(core.ctx, baseline);
    core.ctx.shadowBlur = size * 0.015;
    core.ctx.shadowColor = '#ffffff';
    core.ctx.strokeStyle = '#ffffff';
    core.ctx.lineWidth = neonStroke(size) * 0.75;
    letters(core.ctx, baseline);
  } else {
    core.ctx.fillStyle = '#fff';
    letters(core.ctx, baseline);
  }

  // The halo: only the blurred shadow of the letters lands on the canvas (the text itself is drawn off it).
  const halo = canvas(HALO_CANVAS.w, HALO_CANVAS.h);
  const pxPerM = HALO_CANVAS.w / HALO_PLANE.w;
  const scale = pxPerM / (FACE.w / FACE.m[0]);
  const haloBase = fit(halo.ctx, l, scale, FACE.w * 0.92 * scale, HALO_CANVAS.h);
  const away = HALO_CANVAS.w * 4;
  halo.ctx.shadowOffsetX = away;
  halo.ctx.shadowColor = '#fff';
  halo.ctx.fillStyle = halo.ctx.strokeStyle = '#fff';
  halo.ctx.lineWidth = neonStroke(size * scale) * 2;
  for (const blur of SIGN_GLOW[l.style].blur) {
    halo.ctx.shadowBlur = blur * pxPerM;
    if (l.style === 'neon') halo.ctx.strokeText(l.text, HALO_CANVAS.w / 2 - away, haloBase);
    else halo.ctx.fillText(l.text, HALO_CANVAS.w / 2 - away, haloBase);
  }
  return { paint: texture(paint.el), core: texture(core.el), halo: texture(halo.el) };
}

const cache = new Map<string, SignArt>();

/**
 * The sign's textures for a dressing in a locale, drawn once per session and
 * on first need (fonts must be loaded: kit.ts waits for them).
 */
export function signArt(dressing: Dressing, locale: Locale): SignArt {
  const key = `${dressing}:${locale}`;
  let art = cache.get(key);
  if (!art) {
    art = draw(dressing, locale);
    cache.set(key, art);
  }
  return art;
}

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
  else layers.core.material.color.copy(LIT_CORE);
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

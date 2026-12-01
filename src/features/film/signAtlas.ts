/*
 * Where each sign of the plaza sits in its one atlas (scene/Hub.ts): a pure
 * packing, so its aspects can be checked against the GLB's sign meshes
 * (signAtlas.test.ts). Facade signs are full-width rows, blades half-width
 * cells two to a row; every cell keeps its sign's own aspect (its text is never
 * squeezed), and its UVs are inset a few px, by the same aspect, so filtering
 * and mips never bleed a neighbour into it.
 */

export const ATLAS_W = 1024;
const BLADE_W = 512;
/** The inset along v (px); along u it is this × the cell's aspect, so the inset cell keeps the aspect. */
const INSET = 4;

export interface AtlasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A cell's UVs (v runs down the image, as the glTF UVs with flipY off). */
export interface AtlasCell {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

export interface AtlasItem {
  /** The sign's width / height. */
  aspect: number;
  shape: 'face' | 'blade';
}

/** Packs signs: every facade sign a row of its own, then blades two to a row; the canvas a power of two tall. */
export function atlasLayout(items: readonly AtlasItem[]): { height: number; rects: AtlasRect[]; cells: AtlasCell[] } {
  const rects: AtlasRect[] = new Array(items.length);
  let y = 0;
  items.forEach((it, i) => {
    if (it.shape !== 'face') return;
    const h = Math.round(ATLAS_W / it.aspect);
    rects[i] = { x: 0, y, w: ATLAS_W, h };
    y += h;
  });
  let pending: number | null = null;
  items.forEach((it, i) => {
    if (it.shape !== 'blade') return;
    const h = Math.round(BLADE_W / it.aspect);
    if (pending === null) {
      rects[i] = { x: 0, y, w: BLADE_W, h };
      pending = i;
    } else {
      rects[i] = { x: BLADE_W, y, w: BLADE_W, h };
      y += Math.max(h, rects[pending].h);
      pending = null;
    }
  });
  if (pending !== null) y += rects[pending].h;
  const height = 2 ** Math.ceil(Math.log2(Math.max(y, 64)));
  const cells = rects.map((r, i) => {
    const ix = INSET * items[i].aspect;
    return { u0: (r.x + ix) / ATLAS_W, u1: (r.x + r.w - ix) / ATLAS_W, v0: (r.y + INSET) / height, v1: (r.y + r.h - INSET) / height };
  });
  return { height, rects, cells };
}

/** A cell's aspect in px (as drawn on the canvas). */
export const cellAspect = (c: AtlasCell, height: number): number => ((c.u1 - c.u0) * ATLAS_W) / ((c.v1 - c.v0) * height);

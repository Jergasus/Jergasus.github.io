/*
 * Hand-made textures for the ink world (spec §8i), drawn once on a canvas at load, so none is
 * downloaded: washi, a brush stroke, ink splatters, ink-wash cloud blots, the sumi-e tree atlas, a
 * brushed name and a red seal. All values are display values (the ink materials skip colour
 * management). Ported from the approved spike (art/realtime/ink/textures.js).
 */
import { CanvasTexture, ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, RepeatWrapping } from 'three';

import { brushStroke, drawTreeAtlas, reseed, rnd, TREE_ATLAS } from './brushwork';

export { brushStroke, reseed, rnd };

const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
};
const tex = (c: HTMLCanvasElement, repeat = false) => {
  const t = new CanvasTexture(c);
  t.colorSpace = NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
};

export const PAPER: [number, number, number] = [0.95, 0.915, 0.835];
export const INK: [number, number, number] = [0.075, 0.068, 0.062];

/** Washi, tileable: warm base, mottling, kozo fibres and a fine tooth. */
export function washi(size = 512, s = 3): [CanvasTexture, HTMLCanvasElement] {
  reseed(s);
  const [c, g] = canvas(size, size);
  g.fillStyle = `rgb(${PAPER.map((v) => Math.round(v * 255)).join(',')})`;
  g.fillRect(0, 0, size, size);
  // mottling: large soft blots, a hair darker and lighter
  for (let i = 0; i < 70; i++) {
    const x = rnd() * size, y = rnd() * size, r = 20 + rnd() * 90;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    const d = rnd() < 0.5 ? '120,100,70' : '255,250,240';
    grd.addColorStop(0, `rgba(${d},0.035)`);
    grd.addColorStop(1, `rgba(${d},0)`);
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      g.save();
      g.translate(ox, oy);
      g.fillStyle = grd;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
      g.restore();
    }
  }
  // fibres: long, thin, curved, slightly darker or lighter than the sheet
  for (let i = 0; i < 900; i++) {
    let x = rnd() * size, y = rnd() * size, a = rnd() * Math.PI;
    const len = 10 + rnd() * 60, curl = (rnd() - 0.5) * 0.08;
    g.strokeStyle = rnd() < 0.6 ? `rgba(110,90,60,${0.05 + rnd() * 0.08})` : `rgba(255,252,245,${0.1 + rnd() * 0.15})`;
    g.lineWidth = 0.4 + rnd() * 0.7;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < len; k += 2) {
      a += curl;
      x += Math.cos(a) * 2;
      y += Math.sin(a) * 2;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // tooth
  const img = g.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * 9;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  return [tex(c, true), c];
}

/**
 * One brush stroke along u (x) across v (y): a loaded start that pools, a body of bristles that
 * dry out toward the end and the edges, a small pool where the brush lifts. White ink in alpha.
 */
export function brush(w = 1024, h = 96, s = 7) {
  reseed(s);
  const [c, g] = canvas(w, h);
  g.fillStyle = '#fff';
  const prof = (u: number) => {
    const start = Math.exp(-((u - 0.02) ** 2) / 0.0018) * 0.25;
    const end = Math.exp(-((u - 0.975) ** 2) / 0.0007) * 0.12;
    return Math.min(1, 0.62 + 0.18 * Math.sin(u * 3.1) + start + end) * (u < 0.01 ? u / 0.01 : u > 0.995 ? (1 - u) / 0.005 : 1);
  };
  const bristles = 46;
  for (let b = 0; b < bristles; b++) {
    const off = (b / (bristles - 1) - 0.5) * 2;           // -1 .. 1 across
    const edge = Math.abs(off);
    let on = true;
    for (let x = 0; x < w; x += 2) {
      const u = x / w;
      const dryness = Math.max(0, u - 0.35) * 1.3 + edge * edge * 0.55;   // dries out along and at the edges
      if (rnd() < 0.04) on = rnd() > dryness * 0.9;
      if (!on) continue;
      const half = (prof(u) * h) / 2 - 2;
      const y = h / 2 + off * half + (rnd() - 0.5) * 1.2;
      g.globalAlpha = 0.55 + 0.45 * (1 - dryness * 0.6);
      g.fillRect(x, y - 1.3, 2.4, 2.6);
    }
  }
  // pooled ends: a denser core where the brush pressed and where it lifted
  g.globalAlpha = 0.85;
  for (const [u, r] of [[0.025, 0.42], [0.975, 0.3]] as const) {
    const grd = g.createRadialGradient(u * w, h / 2, 0, u * w, h / 2, r * h);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.8, 'rgba(255,255,255,0.9)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.ellipse(u * w, h / 2, r * h * 1.4, r * h, 0, 0, Math.PI * 2);
    g.fill();
  }
  const t = tex(c);
  t.wrapS = ClampToEdgeWrapping;
  return t;
}

/** An ink drop with satellite droplets, white in alpha. */
export function splat(size = 256, s = 11) {
  reseed(s);
  const [c, g] = canvas(size, size);
  g.fillStyle = '#fff';
  const cx = size / 2, cy = size / 2, r = size * 0.16;
  g.beginPath();
  for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.08) {
    const rr = r * (0.85 + 0.3 * rnd());
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.fill();
  for (let i = 0; i < 40; i++) {
    const a = rnd() * Math.PI * 2, d = r * (1.2 + rnd() * 2.4), rr = 1 + rnd() * r * 0.22;
    g.beginPath();
    g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rr * (1 - d / (size * 0.6)), 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 6; i++) {           // a few streaks thrown outward
    const a = rnd() * Math.PI * 2;
    g.lineWidth = 2 + rnd() * 3;
    g.strokeStyle = '#fff';
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    g.lineTo(cx + Math.cos(a) * r * (1.8 + rnd()), cy + Math.sin(a) * r * (1.8 + rnd()));
    g.stroke();
  }
  return tex(c);
}

/**
 * The mist's noise (Task 5d): a small tileable value noise, one octave a channel (4, 8, 16 and 32 cells across),
 * so one fetch is a four-octave fbm. The clouds' cards and the veil share it.
 */
export function mistNoise(size = 128, s = 5) {
  reseed(s);
  const data = new Uint8Array(size * size * 4);
  for (const [c, cells] of [[0, 4], [1, 8], [2, 16], [3, 32]] as const) {
    const lattice = Array.from({ length: cells * cells }, () => rnd());
    const at = (x: number, y: number) => lattice[((y + cells) % cells) * cells + ((x + cells) % cells)];
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, fy = (y / size) * cells;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        const tx = (fx - ix) ** 2 * (3 - 2 * (fx - ix)), ty = (fy - iy) ** 2 * (3 - 2 * (fy - iy));
        const v = (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
        data[(y * size + x) * 4 + c] = Math.round(v * 255);
      }
  }
  const t = new DataTexture(data, size, size, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Soft ink-wash blots with a darker, drier rim (for clouds and mist), white in alpha. */
export function wash(size = 512, s = 21, blots = 16) {
  reseed(s);
  const [c, g] = canvas(size, size);
  g.filter = 'blur(10px)';
  for (let i = 0; i < blots; i++) {
    const x = size * (0.15 + rnd() * 0.7), y = size * (0.3 + rnd() * 0.4), rx = size * (0.08 + rnd() * 0.16);
    g.fillStyle = `rgba(255,255,255,${0.35 + rnd() * 0.4})`;
    g.beginPath();
    g.ellipse(x, y, rx * 1.8, rx * 0.7, (rnd() - 0.5) * 0.3, 0, Math.PI * 2);
    g.fill();
  }
  g.filter = 'none';
  return tex(c);
}

/** The owner's name, brushed: several jittered passes, a wet bleed, then dry-brush breaks. */
export function brushedName(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number) {
  g.save();
  const fonts = `"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP","Songti SC","Georgia",serif`;
  g.font = `italic 600 ${px}px ${fonts}`;
  g.textBaseline = 'alphabetic';
  g.fillStyle = 'rgba(19,17,16,0.18)';
  g.filter = `blur(${px * 0.04}px)`;
  g.fillText(text, x, y);                               // the wet bleed into the fibres
  g.filter = 'none';
  for (let k = 0; k < 4; k++) {
    g.fillStyle = `rgba(19,17,16,${0.55})`;
    g.fillText(text, x + (rnd() - 0.5) * px * 0.03, y + (rnd() - 0.5) * px * 0.03);
  }
  // dry-brush: knock thin streaks out of the letters
  g.globalCompositeOperation = 'destination-out';
  const w = g.measureText(text).width;
  for (let i = 0; i < 90; i++) {
    const yy = y - px * 0.85 + rnd() * px;
    g.fillStyle = `rgba(0,0,0,${0.25 + rnd() * 0.5})`;
    g.fillRect(x + rnd() * w, yy, px * (0.2 + rnd() * 0.8), 1 + rnd() * 1.5);
  }
  g.restore();
}

/** A red seal: an irregular square with a carved torii pictogram (no text). */
export function seal(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save();
  g.translate(x, y);
  g.fillStyle = 'rgb(176,38,26)';
  g.beginPath();
  for (let k = 0; k < 4; k++) {
    for (let t = 0; t < 1; t += 0.1) {
      const corners: [number, number][] = [[0, 0], [s, 0], [s, s], [0, s], [0, 0]];
      const [ax, ay] = corners[k], [bx, by] = corners[k + 1];
      g.lineTo(ax + (bx - ax) * t + (rnd() - 0.5) * s * 0.03, ay + (by - ay) * t + (rnd() - 0.5) * s * 0.03);
    }
  }
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000';
  const R = (a: number, b: number, c: number, d: number) => g.fillRect(a * s, b * s, c * s, d * s);
  R(0.16, 0.2, 0.68, 0.09);          // kasagi
  R(0.24, 0.36, 0.52, 0.06);         // nuki
  R(0.3, 0.2, 0.08, 0.62);           // pillars
  R(0.62, 0.2, 0.08, 0.62);
  for (let i = 0; i < 60; i++) {     // worn stone: a few specks lost
    g.globalAlpha = 0.5;
    g.fillRect(rnd() * s, rnd() * s, 1.5, 1.5);
  }
  g.restore();
}

/** The sumi-e tree atlas (brushwork.ts), painted here on the main thread (where no worker can: world.ts). */
export function treeAtlas(s = 51) {
  const [c, g] = canvas(TREE_ATLAS.w, TREE_ATLAS.h);
  drawTreeAtlas(g, s);
  const t = tex(c);
  t.generateMipmaps = true;
  return t;
}

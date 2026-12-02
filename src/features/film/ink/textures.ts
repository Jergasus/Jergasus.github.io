/*
 * Hand-made textures for the ink world (spec §8i), drawn once on a canvas at load, so none is
 * downloaded: washi, a brush stroke, ink splatters, ink-wash cloud blots, the sumi-e tree atlas, a
 * brushed name and a red seal. All values are display values (the ink materials skip colour
 * management). Ported from the approved spike (art/realtime/ink/textures.js).
 */
import { CanvasTexture, ClampToEdgeWrapping, NoColorSpace, RepeatWrapping } from 'three';

let seed = 1;
export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
export const reseed = (s: number) => (seed = s);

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

/**
 * One brush stroke painted bristle by bristle from (x0, y0) to (x1, y1): w wide at the press,
 * tapering, ink pooling where the brush lands (or where it lifts, pool = 1), the bristles drying
 * out along the stroke (dry 0..1). Density in alpha (white).
 */
export function brushStroke(
  g: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  w: number,
  { dry = 0.4, pool = 0, a = 0.9, bend = 0 }: { dry?: number; pool?: number; a?: number; bend?: number } = {},
) {
  const L = Math.hypot(x1 - x0, y1 - y0);
  if (L < 1) return;
  const ux = (x1 - x0) / L, uy = (y1 - y0) / L, nx = -uy, ny = ux;
  const bristles = Math.max(4, Math.round(w * 1.4));
  const steps = Math.max(6, Math.round(L / 1.2));
  for (let b = 0; b < bristles; b++) {
    const off = (b / (bristles - 1) - 0.5) * 2;
    let on = true;
    const ba = a * (0.75 + 0.25 * rnd());
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const tp = pool ? 1 - t : t;                                  // 0 where the ink pools
      const width = w * (0.35 + 0.65 * Math.sin(Math.min(1, t * 1.15 + 0.08) * Math.PI) ** 0.7) * (1 + 0.35 * Math.exp(-tp * 9));
      if (Math.abs(off) > width / w) continue;                        // this bristle is outside the taper here
      const dryness = dry * (tp * 0.9 + Math.abs(off) * 0.6);
      if (rnd() < 0.08) on = rnd() > dryness;
      if (!on) continue;
      const cx = x0 + ux * L * t + nx * (bend * Math.sin(t * Math.PI));
      const cy = y0 + uy * L * t + ny * (bend * Math.sin(t * Math.PI));
      const px = cx + nx * off * w * 0.5, py = cy + ny * off * w * 0.5;
      g.fillStyle = `rgba(255,255,255,${ba * (1 - 0.35 * dryness)})`;
      g.fillRect(px - 0.9, py - 0.9, 1.8, 1.8);
    }
  }
}

/**
 * Sumi-e trees, painted stroke by stroke, in one 2048 x 1024 atlas (row 0 cedars, row 1
 * broadleaves, four of each): cedars as tiers of horizontal needle sprays (layered dry strokes
 * fanning down from each bough), broadleaves as clusters of elongated leaf dabs at varied sizes
 * and angles, ink pooling at one end, some dry; trunks in a few dry vertical strokes.
 */
export function treeAtlas(s = 51) {
  reseed(s);
  const W = 2048, H = 1024, cw = W / 4, ch = H / 2;
  const [c, g] = canvas(W, H);
  const trunk = (x0: number, y0: number, y1: number, w: number, lean = 0) => {
    for (let k = 0; k < 3; k++) {
      const ox = (k - 1) * w * 0.28;
      brushStroke(g, x0 + ox, y0, x0 + ox + lean, y1, w * (0.45 + rnd() * 0.25), { dry: 0.55, pool: 1, a: 0.85, bend: (rnd() - 0.5) * 6 });
    }
  };
  const leaf = (x: number, y: number, len: number, ang: number, wid: number, a: number) => {
    brushStroke(g, x, y, x + Math.cos(ang) * len, y + Math.sin(ang) * len, wid, { dry: 0.2 + rnd() * 0.5, pool: rnd() < 0.5 ? 1 : 0, a, bend: (rnd() - 0.5) * len * 0.25 });
  };
  for (let v = 0; v < 4; v++) {
    // ---- cedar: tiers of needle sprays down a straight trunk
    const x0 = v * cw + cw / 2;
    trunk(x0, ch - 4, ch * 0.08, cw * 0.05);
    const tiers = 7 + Math.floor(rnd() * 3);
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1);
      const y = ch * (0.06 + 0.74 * f);
      for (const side of [-1, 1]) {
        const reach = cw * (0.06 + 0.34 * f) * (0.8 + 0.4 * rnd());
        // the bough: one long, slightly drooping dry stroke out from the trunk
        brushStroke(g, x0, y - 2, x0 + side * reach, y + reach * 0.12, 5 + f * 4, { dry: 0.6, a: 0.8, bend: side * 4 });
        // the needle sprays: short strokes hanging off it, layered, darker near the trunk
        const n = 5 + Math.floor(f * 12);
        for (let k = 0; k < n; k++) {
          const u = rnd();
          const bx = x0 + side * reach * u, by = y + reach * 0.12 * u;
          const len = 10 + rnd() * (14 + f * 22);
          const ang = Math.PI / 2 + side * (0.6 + rnd() * 0.5);       // fanning down and out
          brushStroke(g, bx, by, bx + Math.cos(ang) * len * 0.35 * side * side, by + Math.sin(ang) * len * 0.45 + 2, 4 + rnd() * 6,
            { dry: 0.35 + rnd() * 0.4, pool: 0, a: 0.55 + (1 - u) * 0.35 });
          brushStroke(g, bx - side * len * 0.4, by + rnd() * 4, bx + side * len * 0.5, by + 3 + rnd() * 5, 3 + rnd() * 4,
            { dry: 0.5, a: 0.5 + rnd() * 0.3 });
        }
      }
    }
    // ---- broadleaf: a leaning trunk, limbs, clusters of elongated leaf dabs
    const bx = v * cw + cw / 2;
    const lean = (rnd() - 0.5) * cw * 0.14;
    trunk(bx, H - 4, ch + ch * 0.4, cw * 0.06, lean);
    const ends: [number, number][] = [];
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (k - 2) * 0.5 + (rnd() - 0.5) * 0.3;
      const L = ch * (0.18 + rnd() * 0.16);
      const sx = bx + lean, sy = ch + ch * 0.48;
      const ex = sx + Math.cos(a) * L, ey = sy + Math.sin(a) * L * 0.9;
      brushStroke(g, sx, sy, ex, ey, 4 + rnd() * 3, { dry: 0.5, pool: 1, a: 0.85, bend: (rnd() - 0.5) * 18 });
      ends.push([ex, ey]);
    }
    ends.push([bx + lean, ch + ch * 0.16]);
    for (const [cx, cy] of ends) {
      const R = cw * (0.1 + rnd() * 0.08);
      const dir = rnd() * Math.PI * 2;                              // a cluster's leaves share a lean
      for (let k = 0; k < 34; k++) {
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * R;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.7;
        const top = 0.5 + 0.5 * (cy - y) / R;                      // darker at the top of a cluster
        leaf(x, y, 12 + rnd() * 20, dir + (rnd() - 0.5) * 1.6, 6 + rnd() * 7, Math.min(0.95, 0.45 + 0.45 * top));
      }
    }
  }
  const t = tex(c);
  t.generateMipmaps = true;
  return t;
}

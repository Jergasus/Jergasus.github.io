/*
 * Hand-made textures, drawn once on a canvas at load (no downloads): washi, a brush stroke,
 * ink splatters, ink-wash cloud blots, a brushed name and a red seal. All values are display
 * values (the page renders without colour management, see main.js).
 */
import * as THREE from 'three';

let seed = 1;
export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
export const reseed = (s) => (seed = s);

const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
};
const tex = (c, repeat = false) => {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
};

export const PAPER = [0.95, 0.915, 0.835];
export const INK = [0.075, 0.068, 0.062];

/** Washi, tileable: warm base, mottling, kozo fibres and a fine tooth. */
export function washi(size = 512, s = 3) {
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
  const prof = (u) => {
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
  for (const [u, r] of [[0.025, 0.42], [0.975, 0.3]]) {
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
  t.wrapS = THREE.ClampToEdgeWrapping;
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
export function brushedName(g, text, x, y, px) {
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
export function seal(g, x, y, s) {
  g.save();
  g.translate(x, y);
  g.fillStyle = 'rgb(176,38,26)';
  g.beginPath();
  for (let k = 0; k < 4; k++) {
    for (let t = 0; t < 1; t += 0.1) {
      const corners = [[0, 0], [s, 0], [s, s], [0, s], [0, 0]];
      const [ax, ay] = corners[k], [bx, by] = corners[k + 1];
      g.lineTo(ax + (bx - ax) * t + (rnd() - 0.5) * s * 0.03, ay + (by - ay) * t + (rnd() - 0.5) * s * 0.03);
    }
  }
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000';
  const R = (a, b, c, d) => g.fillRect(a * s, b * s, c * s, d * s);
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
 * Sumi-e trees, painted with the brush, in one 2048 x 1024 atlas (row 0 cedars, row 1 broadleaves,
 * four of each). Mokkotsu ("boneless") painting: a pale wash for the mass first, then clusters of
 * small, irregular, darker dabs on top, and a dry-brush trunk. Ink density in alpha.
 */
export function treeAtlas(s = 51) {
  reseed(s);
  const W = 2048, H = 1024, cw = W / 4, ch = H / 2;
  const [c, g] = canvas(W, H);
  // a small dab: a ragged blob, solid in the middle, its density varied per dab
  const dab = (x, y, r, a, squash = 0.6, rot = 0) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.scale(1, squash);
    g.fillStyle = `rgba(255,255,255,${a})`;
    g.beginPath();
    const n = 9;
    for (let k = 0; k <= n; k++) {
      const t = (k / n) * Math.PI * 2;
      const rr = r * (0.75 + 0.45 * rnd());
      g.lineTo(Math.cos(t) * rr, Math.sin(t) * rr);
    }
    g.fill();
    g.restore();
  };
  const massWash = (x, y, rx, ry, a) => {          // the pale wash under a cluster, blurred
    g.save();
    g.filter = 'blur(14px)';
    g.fillStyle = `rgba(255,255,255,${a})`;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };
  const trunk = (x0, y0, y1, w, lean = 0) => {
    for (let k = 0; k < 6; k++) {
      g.strokeStyle = `rgba(255,255,255,${0.45 + rnd() * 0.45})`;
      g.lineWidth = w * (0.14 + rnd() * 0.22);
      const ox = (rnd() - 0.5) * w * 0.7;
      g.beginPath();
      g.moveTo(x0 + ox, y0);
      for (let y = y0; y > y1; y -= 10) {
        const f = (y0 - y) / (y0 - y1);
        if (rnd() < 0.05) { g.stroke(); g.beginPath(); g.moveTo(x0 + ox + lean * f, y - 8); }
        g.lineTo(x0 + ox + lean * f + (rnd() - 0.5) * 1.5, y);
      }
      g.stroke();
    }
  };
  for (let v = 0; v < 4; v++) {
    // cedar: tiers of drooping needle masses down a straight trunk
    const x0 = v * cw + cw / 2;
    trunk(x0, ch - 4, ch * 0.1, cw * 0.045);
    const tiers = 8 + Math.floor(rnd() * 3);
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1);
      const y = ch * (0.05 + 0.75 * f);
      for (const side of [-1, 1]) {
        const reach = cw * (0.05 + 0.36 * f) * (0.8 + 0.4 * rnd());
        const cx = x0 + side * reach * 0.55;
        massWash(cx, y + 6, reach * 0.65, 10 + f * 10, 0.3);
        const n = 10 + Math.floor(f * 24);
        for (let k = 0; k < n; k++) {
          const u = rnd();
          const xx = x0 + side * reach * u;
          const yy = y + u * u * 14 + (rnd() - 0.5) * (6 + f * 10);     // the bough droops toward its tip
          dab(xx, yy, 4 + rnd() * 5, 0.45 + rnd() * 0.5, 0.45, side * 0.25);
        }
      }
    }
    // broadleaf: a leaning trunk, a few limbs, clusters (a pale mass, small dark dabs on top)
    const bx = v * cw + cw / 2;
    const lean = (rnd() - 0.5) * cw * 0.12;
    trunk(bx, H - 4, ch + ch * 0.42, cw * 0.055, lean);
    const ends = [];
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (k - 2) * 0.48 + (rnd() - 0.5) * 0.3;
      const L = ch * (0.2 + rnd() * 0.16);
      const sx = bx + lean, sy = ch + ch * 0.5;
      const ex = sx + Math.cos(a) * L, ey = sy + Math.sin(a) * L * 0.9;
      g.lineWidth = 2 + rnd() * 3;
      g.beginPath();
      g.moveTo(sx, sy);
      g.quadraticCurveTo((sx + ex) / 2 + (rnd() - 0.5) * 24, (sy + ey) / 2 + 10, ex, ey);
      g.stroke();
      ends.push([ex, ey]);
    }
    ends.push([bx + lean, ch + ch * 0.18]);
    for (const [cx, cy] of ends) {
      const R = cw * (0.11 + rnd() * 0.08);
      massWash(cx, cy, R * 1.1, R * 0.7, 0.32);
      for (let k = 0; k < 70; k++) {
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * R;
        const yy = cy + Math.sin(a) * d * 0.65;
        const dense = 0.35 + 0.55 * (0.5 + 0.5 * (cy - yy) / R);      // darker toward the top of a cluster
        dab(cx + Math.cos(a) * d, yy, 3.5 + rnd() * 5, Math.min(0.95, dense * (0.7 + rnd() * 0.5)), 0.55, rnd() * Math.PI);
      }
    }
  }
  const t = tex(c);
  t.generateMipmaps = true;
  return t;
}

import type { Rect, Vista } from './encaje';

/**
 * The wind: one field of air for the whole site, that never starts again, and the petals it carries. No petal knows
 * where it is going. Each one has its weight, falls, glides, brakes when it faces the air and speeds up edge-on; the
 * only ones with a place are those called to write the name.
 *
 * A petal lives in a space with depth, seen from the point where the tree is: x and y in CSS px from the light of the
 * tree, and z towards the visitor. `s` is how large that makes it: 1 on the plane of the screen.
 */
export interface Aire {
  vista: Vista;
  /** The light of the tree on the screen and the size of the painting there; and places of the crown, in the painting. */
  arbol: { x: number; y: number; k: number };
  copa: ReadonlyArray<{ x: number; y: number }>;
  /** How hard it blows, 0 to 1, and which way: right, down, towards us. */
  rafaga: number;
  rumbo: readonly [number, number, number];
  /** How many petals there are when it is calm, and how many the gust tears from the crown, per second. */
  cuantos: number;
  nacen: number;
  bordes?: number;
  /** They come in from all round (aire.ts). */
  reparte?: boolean;
  /** How long the ones of the crown last, s, between these two (aire.ts). */
  vida?: readonly [number, number];
  /** What they go round, and how much (0 to 1). `plano`, a picture with nothing behind: they can also go by behind it. `pasan`, words that only hide them: pushed aside, they would pile up beside them. */
  cajas: ReadonlyArray<Rect & { f: number; plano?: boolean; pasan?: boolean }>;
  /** Everything is drawn to a point (less than 0) or blown away from it. */
  centro?: { x: number; y: number; q: number };
}
export interface Petalo { id: number; x: number; y: number; s: number; vx: number; vy: number; peso: number; edad: number; ve: number; clase: Clase }
/** Where one comes from says how the wind takes it: 0, it was in the air; 1, the tree lets it go; 2, it was the name, or a web. */
export type Clase = 0 | 1 | 2;
export interface Grano { x: number; y: number; o: number }

const F = 1000; // the eye, px behind the screen
const M = 64;   // the side of the table of eddies
/** What is this far or farther goes behind him and behind the webs. */
export const DETRAS = 0.92;
const recorta = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const suave = (a: number, b: number, x: number) => { const t = recorta((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** The same sequence every time: a frame can be drawn again exactly. */
export function dado(semilla: number) {
  let s = semilla >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Air that turns and never piles up: the curl of a smooth height, that repeats without a seam. x, y and the height. */
function remolinos(azar: () => number): Float32Array {
  const t = new Float32Array(M * M * 3), ondas = Array.from({ length: 14 }, () => {
    const a = azar() * 6.283, r = 1 + azar() * 3.4, kx = Math.round(Math.cos(a) * r), ky = Math.round(Math.sin(a) * r);
    return { kx, ky, f: azar() * 6.283, p: 1 / Math.max(1, Math.hypot(kx, ky)) };
  });
  let sv = 0, sh = 0;
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    let h = 0, dx = 0, dy = 0;
    for (const o of ondas) { const q = (6.283185 * (o.kx * i + o.ky * j)) / M + o.f; h += o.p * Math.sin(q); dx += o.p * o.kx * Math.cos(q); dy += o.p * o.ky * Math.cos(q); }
    const n = (j * M + i) * 3;
    t[n] = dy; t[n + 1] = -dx; t[n + 2] = h; sv += dx * dx + dy * dy; sh += h * h;
  }
  const v = Math.sqrt(sv / (M * M)), h = Math.sqrt(sh / (M * M));
  for (let n = 0; n < t.length; n += 3) { t[n] /= v; t[n + 1] /= v; t[n + 2] /= h; }
  return t;
}

/** What each petal is, one after another in one array. */
const enum K { x, y, z, vx, vy, vz, giro, vgiro, fase, vfase, tam, peso, a, edad, vida, ve, id, grano, celda, clase, largo }
/** The sheet of painted petals: which are crimson and which ivory. */
const ROJAS = [0, 2, 3, 5, 7, 8, 10], MARFIL = [1, 4, 6, 9, 11];

export class Viento {
  private p: Float32Array;
  private n = 0;
  private azar: () => number;
  private grande: Float32Array;
  private chico: Float32Array;
  private reloj = 0;
  private fuerza = 0;
  private r: [number, number, number] = [0.8, 0.2, 0.4];
  private deriva = [0, 0];
  private camara = [0, 0]; // how fast the tree goes on the screen, px/s
  private debe = { copa: 0, borde: 0, sobra: 0 };
  private ids = 0;
  private matas: number[];
  private llamados = new Map<number, number>(); // a grain of the name, and the petal that goes to it
  private aire: Pick<Aire, 'vista' | 'arbol'> = { vista: { ancho: 1440, alto: 900 }, arbol: { x: 0, y: 0, k: 0.48 } };

  constructor(readonly tope: number, semilla = 27) {
    this.p = new Float32Array(tope * K.largo);
    this.azar = dado(semilla);
    this.grande = remolinos(this.azar);
    this.chico = remolinos(this.azar);
    this.matas = Array.from({ length: 7 }, () => this.azar());
  }
  get vivos() { return this.n; }
  /** What it blows now, 0 to 1: it rises with the journey and dies down after it. */
  get sopla() { return this.fuerza; }
  vacia() { this.n = 0; this.llamados.clear(); }

  /** The unit of everything: on a small screen, the same wind in fewer px. */
  private get u() { return Math.sqrt(this.aire.vista.ancho * this.aire.vista.alto) / 1138; }
  /** And that of the petals: on a phone they are a little larger for its size. */
  private get hoja() { return this.u * (this.aire.vista.ancho < this.aire.vista.alto * 0.8 ? 1.3 : 1); }
  private escala(z: number) { return F / Math.max(60, F - z); }

  private pone(x: number, y: number, s: number, o: { tam: number; roja: boolean; vida?: number; v?: readonly [number, number, number]; ve?: number; clase?: Clase }): number {
    if (this.n >= this.tope) return -1;
    const i = this.n++, b = i * K.largo, { p, azar } = this, { arbol } = this.aire;
    p[b + K.x] = (x - arbol.x) / s; p[b + K.y] = (y - arbol.y) / s; p[b + K.z] = F - F / s;
    p[b + K.vx] = o.v?.[0] ?? 0; p[b + K.vy] = o.v?.[1] ?? 0; p[b + K.vz] = o.v?.[2] ?? 0;
    p[b + K.giro] = azar() * 6.283; p[b + K.vgiro] = (azar() - 0.5) * 2.4;
    p[b + K.fase] = azar() * 6.283; p[b + K.vfase] = 0.9 + 1.9 * azar();
    p[b + K.tam] = o.tam; p[b + K.a] = azar();
    p[b + K.peso] = recorta(o.tam / (13 * this.u) + 0.35 * (azar() - 0.5), 0.12, 1.3);
    p[b + K.edad] = 0; p[b + K.vida] = o.vida ?? 14 + 16 * azar(); p[b + K.ve] = o.ve ?? 0;
    p[b + K.id] = this.ids++; p[b + K.grano] = -1; p[b + K.clase] = o.clase ?? 0;
    const c = o.roja ? ROJAS : MARFIL;
    p[b + K.celda] = c[Math.floor(azar() * c.length * 0.9999)];
    return i;
  }
  /** One is born from something that was there (a letter, him, a press): on that very point, and still. */
  nace(o: { x: number; y: number; s?: number; tam: number; roja: boolean; vida?: number; v?: readonly [number, number, number]; ve?: number; clase?: Clase }) {
    return this.pone(o.x, o.y, o.s ?? 1, { ve: 0.55, ...o });
  }
  private muere(i: number) {
    const { p } = this, b = i * K.largo, u = --this.n;
    const g = p[b + K.grano];
    if (g >= 0) this.llamados.delete(g);
    if (u === i) return;
    p.copyWithin(b, u * K.largo, (u + 1) * K.largo);
    if (p[b + K.grano] >= 0) this.llamados.set(p[b + K.grano], i);
  }

  /** Many small, some in the middle, very few that pass near the eye. */
  private tamano() { const a = this.azar(), b = this.azar(); return this.hoja * (6 + 7.5 * a + 8 * b ** 6); }
  private mata() { const { azar } = this; return azar() < 0.72 ? this.matas[Math.floor(azar() * this.matas.length)] + (azar() + azar() - 1) * 0.11 : azar(); }

  private deLaCopa(a: Aire) {
    if (!a.copa.length) return;
    const { azar } = this, m = a.nacen > 0 ? azar() : this.mata();
    let mejor = a.copa[Math.floor(azar() * a.copa.length)], d = 9;
    for (let i = 0; i < 4; i++) { // when it is calm whole bunches go together; on a journey, all of the crown, and more the low branches
      const c = a.copa[Math.floor(azar() * a.copa.length)], q = Math.abs((c.x - 1200) / 2300 - m) - (c.y - 805) / 2600;
      if (q < d) { d = q; mejor = c; }
    }
    const x = a.arbol.x + (mejor.x - 2500) * a.arbol.k, y = a.arbol.y + (mejor.y - 805) * a.arbol.k;
    if (x < -60 || x > a.vista.ancho + 60 || y < -60 || y > a.vista.alto + 60) return;
    const s = (0.42 + 0.4 * azar()) * Math.sqrt(recorta(a.arbol.k / (0.48 * this.u), 0.45, 1.1));
    this.pone(x, y, s, { tam: this.tamano(), roja: azar() < 0.78, clase: 1, ...(a.vida && { vida: a.vida[0] + (a.vida[1] - a.vida[0]) * azar() }) });
  }
  private delBorde(a: Aire) {
    const { azar, r, fuerza: f } = this, { ancho, alto } = a.vista;
    const vx = r[0] * (30 + 900 * f), vy = r[1] * (30 + 900 * f) + 62 * (1 - f), atras = r[2] < 0 && f > 0.15;
    const w = [Math.max(0, vx) * alto + 9e3, Math.max(0, -vx) * alto + 9e3, Math.max(0, vy) * ancho + 6e3, Math.max(0, -vy) * ancho];
    if (atras) for (let i = 0; i < 4; i++) w[i] += 9e4 * f;
    if (a.reparte && a.bordes) return this.deTodas(a, vx, vy);
    let q = azar() * (w[0] + w[1] + w[2] + w[3]), l = 0;
    while (l < 3 && (q -= w[l]) > 0) l++;
    const e = azar(), s = atras ? (e < 0.93 ? 0.8 + 0.7 * azar() : 1.8 + 1.2 * azar()) : e < 0.42 ? 0.4 + 0.4 * azar() : e < 0.955 ? 0.8 + 0.55 * azar() : 1.8 + 1.3 * azar();
    const tam = this.tamano(), fuera = tam * s + 8 + 50 * azar(), m = recorta(a.bordes ? azar() : this.mata());
    const x = l === 0 ? -fuera : l === 1 ? ancho + fuera : m * ancho, y = l === 2 ? -fuera : l === 3 ? alto + fuera : m * alto;
    this.pone(x, y, s, { tam, roja: azar() < (s > 1.7 ? 0.92 : 0.62), v: [vx * 0.6, vy * 0.6, 0], ve: 1 });
  }

  /** From all round, each one from its own distance and with what it needs to get well inside: neither a front nor a strip along an edge. */
  private deTodas(a: Aire, vx: number, vy: number) {
    const { azar, camara: c } = this, { ancho, alto } = a.vista, s = azar() < 0.95 ? 0.55 + 0.9 * azar() : 1.8 + 1.2 * azar(), tam = this.tamano();
    const l = azar() * (ancho + alto) < alto ? (azar() < 0.42 ? 0 : 1) : azar() < 0.5 ? 2 : 3, fuera = tam * s + 6 + 80 * azar(), m = -0.1 + 1.2 * azar();
    const x = l === 0 ? -fuera : l === 1 ? ancho + fuera : m * ancho, y = l === 2 ? -fuera : l === 3 ? alto + fuera : m * alto;
    const hacia = (0.3 + 1.1 * azar()) * 700 * this.u, dx = ancho * (0.25 + 0.5 * azar()) - x, dy = alto * (0.25 + 0.5 * azar()) - y, d = Math.hypot(dx, dy);
    this.pone(x, y, s, { tam, roja: azar() < (s > 1.7 ? 0.92 : 0.62), v: [((dx / d) * hacia - c[0]) / s + vx * 0.25, ((dy / d) * hacia - c[1]) / s + vy * 0.25, 0], ve: 1 });
  }

  paso(dt: number, a: Aire) {
    if (dt <= 0) return;
    const { arbol: ya } = this.aire;
    for (let k = 0; k < 2; k++) { const q = (k ? a.arbol.y - ya.y : a.arbol.x - ya.x) / dt; this.camara[k] = Math.abs(q) < 3000 ? q : 0; }
    this.aire = a;
    this.reloj += dt;
    const { p, r, u, grande, chico, deriva, reloj } = this, { ancho, alto } = a.vista, { x: vx0, y: vy0 } = a.arbol;
    // it rises at once and dies down slowly, and it turns: it never changes its way at a blow
    this.fuerza += (a.rafaga - this.fuerza) * (1 - Math.exp(-dt / (a.rafaga > this.fuerza ? 0.09 : 0.42)));
    const f = this.fuerza, vira = 1 - Math.exp(-dt / 0.2);
    for (let k = 0; k < 3; k++) r[k] += (a.rumbo[k] - r[k]) * vira;
    const brisa = (22 + 1180 * f) * u, vaga = 0.5 * Math.sin(reloj * 0.13) + 0.3 * Math.sin(reloj * 0.31 + 2), sube = 0.3 * Math.sin(reloj * 0.19 + 1);
    const ax = r[0] * brisa + vaga * 26 * u, ay = r[1] * brisa + sube * 20 * u, az = r[2] * (14 + 1500 * f) + vaga * 12;
    deriva[0] += (ax * 0.55 + 7 * u) * dt; deriva[1] += ay * 0.55 * dt;
    for (let i = 0; i < this.matas.length; i++) this.matas[i] = (this.matas[i] + dt * (0.02 + 0.013 * i) * (i % 2 ? 1 : -1) + 1) % 1;

    // the ones that come
    const { debe } = this, faltan = a.cuantos - this.n;
    debe.copa += a.nacen * dt + (faltan > 0 && f < 0.3 ? Math.min(220, faltan * 0.2) * dt : 0);
    debe.borde += (a.bordes ?? 0) * dt + (faltan > 0 ? Math.min(700, faltan * (0.34 + 1.4 * f)) * dt : (a.cuantos / 26) * dt);
    for (; debe.copa >= 1; debe.copa--) this.deLaCopa(a);
    for (; debe.borde >= 1; debe.borde--) this.delBorde(a);
    // and the ones that are too many once it is calm: a few at a time
    debe.sobra = faltan < 0 && f < 0.45 ? debe.sobra - faltan * 0.95 * dt : 0;
    for (; debe.sobra >= 1 && this.n; debe.sobra--) { const b = Math.floor(this.azar() * this.n) * K.largo; p[b + K.vida] = Math.min(p[b + K.vida], p[b + K.edad]); }

    const eG = (30 + 330 * f) * u, eC = (17 + 210 * f) * u, lG = M / (1500 * u), lC = M / (430 * u), d0 = deriva[0], d1 = deriva[1], { cajas, centro } = a, nCajas = cajas.length;
    for (let i = this.n - 1; i >= 0; i--) {
      const b = i * K.largo, z = p[b + K.z], s = this.escala(z), x = p[b + K.x], y = p[b + K.y], peso = p[b + K.peso], suyo = p[b + K.a];
      const edad = (p[b + K.edad] += dt);
      const sx = vx0 + x * s, sy = vy0 + y * s, casa = p[b + K.grano] >= 0;
      // the air where it is: the way of the wind, in gusts that go by, and two sizes of eddies
      const gx = (x - d0) * lG, gy = (y - d1) * lG + z * 0.004, ix = Math.floor(gx), iy = Math.floor(gy), tx = gx - ix, ty = gy - iy;
      const fila = (iy & (M - 1)) * M, g = (fila + (ix & (M - 1))) * 3, g1 = (fila + ((ix + 1) & (M - 1))) * 3, g2 = (((iy + 1) & (M - 1)) * M + (ix & (M - 1))) * 3;
      const c = ((Math.floor((y - d1 * 1.3) * lC + reloj * 0.6) & (M - 1)) * M + (Math.floor((x - d0 * 1.3) * lC + z * 0.007) & (M - 1))) * 3;
      const p0 = 1 - tx - ty, racha = recorta(1 + 0.42 * (grande[g + 2] * p0 + grande[g1 + 2] * tx + grande[g2 + 2] * ty), 0.3, 1.8);
      let wx = ax * racha + eG * (grande[g] * p0 + grande[g1] * tx + grande[g2] * ty) + eC * chico[c];
      let wy = ay * racha + eG * (grande[g + 1] * p0 + grande[g1 + 1] * tx + grande[g2 + 1] * ty) + eC * chico[c + 1];
      let wz = az * racha + 40 * f * chico[c + 2];
      const clase = p[b + K.clase];
      if (clase && !centro && !casa) {
        if (clase === 1) { // the tree lets it go: it falls first, with its weight, and little by little it is the wind's
          const G = suave(0.25, 1.4 + 0.8 * suyo, edad), q0 = suave(0, 0.9, edad) * Math.min(1, f * 1.6) * u;
          wx = wx * (0.1 + 0.42 * G) + q0 * (38 + 70 * suyo);
          wy = wy * (0.08 + 0.3 * G) + q0 * (95 + 150 * peso + 60 * suyo);
          wz *= 0.1 + 0.42 * G;
        } else { // it was a letter: each one lets go in its moment, holds more or less to the wind and has a way of its own
          const r1 = (suyo * 7.13) % 1, r2 = (suyo * 13.7) % 1, r3 = (suyo * 29.3) % 1, G = suave(0.12 * r1, 0.35 + 0.75 * r1, edad), an = 6.283 * r3, q0 = suave(0.15, 1, edad) * Math.min(1, f * 1.7) * u;
          wx = wx * G * (0.74 + 0.46 * r2) + q0 * (46 + 70 * r1) * Math.cos(an);
          wy = wy * G * (0.74 + 0.46 * r3) + q0 * ((50 + 75 * r2) * Math.sin(an) + 34 * Math.sin(4.2 * edad + an));
          wz *= G * (0.35 + 0.8 * r1);
        }
      }
      if (centro) {
        const dx = sx - centro.x, dy = sy - centro.y, d = Math.hypot(dx, dy) + 1, q = (centro.q * 1900 * u) / (1 + d / (500 * u)) / s;
        wx += (dx / d) * q; wy += (dy / d) * q;
      }
      // it rolls over: it faces the air and brakes, or cuts it edge-on and goes
      const fase = (p[b + K.fase] += p[b + K.vfase] * (1 + 1.6 * f) * dt), cara = Math.abs(Math.cos(fase));
      p[b + K.giro] += p[b + K.vgiro] * (0.35 + 1.5 * f + 0.4 * (1 - cara)) * dt;
      const cae = u * (20 + 62 * peso) * (1.55 - cara), plana = u * 34 * Math.sin(2 * fase) * (1 - 0.5 * peso);
      const agarra = 1 - Math.exp(-dt * (0.75 + 2.3 * f + (1.5 + 4.2 * f) * cara) / (0.45 + 0.75 * peso));
      let vx = p[b + K.vx], vy = p[b + K.vy], vz = p[b + K.vz];
      vx += (wx + plana * Math.cos(suyo * 6.283) - vx) * agarra;
      vy += (wy + cae + plana * 0.35 - vy) * agarra;
      vz += (wz - vz) * agarra;
      let ve = 1;
      if (!casa) for (let n = 0; n < nCajas; n++) {
        const q = cajas[n];
        if (q.f <= 0.01 || (q.plano && s < DETRAS - 0.22)) continue; // also a little before it comes to the front: it never shows up over a picture
        const dx = Math.max(q.x - sx, sx - q.x - q.w), dy = Math.max(q.y - sy, sy - q.y - q.h), radio = p[b + K.tam] * s;
        const d = dx < 0 && dy < 0 ? Math.max(dx, dy) : Math.hypot(Math.max(dx, 0), Math.max(dy, 0)), m = (q.plano ? 110 : 64) * u + 1.1 * radio;
        if (d > m) continue;
        const cerca = recorta(1 - d / m, 0, 1.6);
        if (q.plano) vz -= cerca * q.f * 1500 * dt; // it lets itself fall behind the picture, and comes out under it
        else if (!q.pasan) vx += (sx < q.x + q.w / 2 ? -1 : 1) * cerca * q.f * 90 * u * dt; // the words: it only leans aside. Held up, they would make a row on the edge
        ve = Math.min(ve, 1 - q.f * (1 - suave(0.35 * radio, 0.35 * radio + 26 * u, d)));
      }
      if (s > 0.42 && f < 0.6) { // when it is calm the heart of the tree is seen
        const dl = Math.hypot(sx - vx0, (sy - vy0) * (sy > vy0 ? 0.6 : 1)) / a.arbol.k;
        if (dl < 820) ve = Math.min(ve, 1 - (1 - f / 0.6) * (1 - suave(380, 820, dl)) * 0.92);
      }
      // the large ones out of focus brush past by the edges, never over the middle
      if (s > 1.3) ve = Math.min(ve, 1 - suave(1.3, 1.75, s) * (1 - suave(0.62, 0.86, Math.max(Math.abs(sx / ancho - 0.5), Math.abs(sy / alto - 0.5)) * 2)));
      p[b + K.vx] = vx; p[b + K.vy] = vy; p[b + K.vz] = vz;
      p[b + K.x] = x + vx * dt; p[b + K.y] = y + vy * dt; p[b + K.z] = Math.max(-3400, z + vz * dt);
      const seVa = edad > p[b + K.vida] && !casa;
      if (seVa || s < 0.24) ve = 0;
      p[b + K.ve] += (ve - p[b + K.ve]) * (1 - Math.exp(-dt / (seVa ? 0.4 : s > 1.3 ? 0.05 : 0.17)));
      if (casa) continue;
      const lejos = p[b + K.tam] * s + 70, fuera = (sx < -lejos && vx <= 0) || (sx > ancho + lejos && vx >= 0) || (sy < -lejos && vy <= 0) || sy > alto + lejos;
      if (fuera || s > 6.5 || sx < -600 || sx > ancho + 600 || sy < -600 || (p[b + K.ve] < 0.02 && (seVa || s < 0.24))) this.muere(i);
    }
  }

  /** The air of a place, all at once, while nobody can see it, already thrown outwards: more of them towards the edges and by the tree. */
  puebla(a: Aire) {
    this.aire = a;
    const { azar } = this, { ancho, alto } = a.vista;
    for (let q = 0; this.n < a.cuantos && q < a.cuantos * 6; q++) {
      const x = azar() * ancho, y = azar() * alto, s = 0.45 + 0.8 * azar(), borde = Math.min(x, ancho - x) / ancho + Math.min(y, alto - y) / alto;
      if (a.cajas.some((c) => x > c.x - 20 && x < c.x + c.w + 20 && y > c.y - 20 && y < c.y + c.h + 20) || azar() > 1.15 - borde) continue;
      const c = a.centro ?? { x: ancho / 2, y: alto / 2, q: 0 }, d = Math.hypot(x - c.x, y - c.y) + 1, v = (a.centro ? 260 + 300 * azar() : 90 + 120 * azar()) * this.u;
      this.pone(x, y, s, { tam: this.tamano(), roja: azar() < 0.64, ve: 1, v: [((x - c.x) / d) * v, ((y - c.y) / d) * v, 0] });
    }
  }

  /**
   * The petals that write the name: each point of it calls an ivory one a second before its turn. The nearest in the
   * air, or another that comes with the wind. Returns the ones that have just arrived, which are ink from now on.
   */
  llama(granos: readonly Grano[], falta: (o: number) => number): { grano: number; x: number; y: number }[] {
    const { p, u, azar } = this, { x: vx0, y: vy0 } = this.aire.arbol, llegan: { grano: number; x: number; y: number }[] = [];
    for (let g = 0; g < granos.length; g++) {
      const c = granos[g], t = falta(c.o), viene = 0.95 + 0.4 * ((g * 0.618) % 1);
      if (t > viene || t < -0.3) continue;
      let i = this.llamados.get(g) ?? -1;
      if (i < 0) {
        if (t < 0.25) continue;
        let d = (460 * u) ** 2;
        for (let q = 0; q < 14 && this.n; q++) {
          const j = Math.floor(azar() * this.n), b = j * K.largo, s = this.escala(p[b + K.z]);
          if (p[b + K.grano] >= 0 || !MARFIL.includes(p[b + K.celda]) || s < 0.5 || s > 1.8) continue;
          const e = (vx0 + p[b + K.x] * s - c.x) ** 2 + (vy0 + p[b + K.y] * s - c.y) ** 2;
          if (e < d) { d = e; i = j; }
        }
        if (i < 0) { // from where the wind comes, all round
          const ang = -0.9 + 2.6 * azar(), l = (330 + 420 * azar()) * u;
          i = this.pone(c.x + Math.cos(ang) * l, c.y - Math.sin(ang) * l * 0.8, 0.8 + 0.6 * azar(), { tam: u * (4.6 + 2.6 * azar()), roja: false, v: [-r0(azar) * 260 * u, 60 * u, 0] });
          if (i < 0) continue;
        }
        p[i * K.largo + K.grano] = g;
        this.llamados.set(g, i);
      }
      const b = i * K.largo, s = this.escala(p[b + K.z]), hx = (c.x - vx0) / s, hy = (c.y - vy0) / s;
      if (t <= 0.017) { llegan.push({ grano: g, x: vx0 + p[b + K.x] * s, y: vy0 + p[b + K.y] * s }); this.muere(i); continue; }
      // the wind lets it go little by little: it comes in fast and lands softly
      const w = (1 - suave(0.3, 1.15, t)), k = Math.max(Math.min(1, w * 0.32 + 0.04), 1 - suave(0.06, 0.24, t)), v = 2.1 / Math.max(t, 0.034);
      p[b + K.vx] += ((hx - p[b + K.x]) * v - p[b + K.vx]) * k;
      p[b + K.vy] += ((hy - p[b + K.y]) * v - p[b + K.vy]) * k;
      p[b + K.vz] += ((0 - p[b + K.z]) * v - p[b + K.vz]) * k;
    }
    return llegan;
  }
  /** Nobody calls them any more: they are the wind's again. */
  libera() { for (const i of this.llamados.values()) this.p[i * K.largo + K.grano] = -1; this.llamados.clear(); }

  *todos(): Generator<Petalo> {
    const { p } = this, { x, y } = this.aire.arbol;
    for (let i = 0; i < this.n; i++) {
      const b = i * K.largo, s = this.escala(p[b + K.z]);
      yield { id: p[b + K.id], x: x + p[b + K.x] * s, y: y + p[b + K.y] * s, s, vx: p[b + K.vx] * s, vy: p[b + K.vy] * s, peso: p[b + K.peso], edad: p[b + K.edad], ve: p[b + K.ve], clase: p[b + K.clase] as Clase };
    }
  }
  /** What the shader needs of each one (estallido.ts, Hojas), from the farthest to the nearest. Returns how many are behind `corte`: also all the ones that cross `cabeza`, that go by behind it. */
  escribe(h: { n: number; d: Float32Array }, corte: number, cabeza?: Rect): number {
    const { p, n } = this, { x, y } = this.aire.arbol, cubos = 41, cuantos = new Int32Array(cubos + 1);
    // the ones behind take the first places: the last one of theirs is for those that would cross his head
    const ultimo = Math.max(0, Math.floor(Math.log2(corte / 0.2) * 8)) + 1;
    const cubo = (s: number, b: number) => {
      const c = Math.max(0, Math.min(cubos - 2, Math.floor(Math.log2(s / 0.2) * 8)));
      if (s < corte) return Math.min(c, ultimo - 1);
      if (cabeza) { const r = p[b + K.tam] * s, px = x + p[b + K.x] * s, py = y + p[b + K.y] * s; if (px > cabeza.x - r && px < cabeza.x + cabeza.w + r && py > cabeza.y - r && py < cabeza.y + cabeza.h + r) return ultimo; }
      return Math.max(c + 1, ultimo + 1);
    };
    for (let i = 0; i < n; i++) cuantos[cubo(this.escala(p[i * K.largo + K.z]), i * K.largo) + 1]++;
    for (let c = 0; c < cubos; c++) cuantos[c + 1] += cuantos[c];
    const detras = h.n + cuantos[ultimo + 1];
    for (let i = 0; i < n; i++) {
      const b = i * K.largo, s = this.escala(p[b + K.z]), o = (h.n + cuantos[cubo(s, b)]++) * 8, cab = p[b + K.fase], ve = p[b + K.ve];
      if (o + 8 > h.d.length) continue;
      h.d[o] = x + p[b + K.x] * s; h.d[o + 1] = y + p[b + K.y] * s; h.d[o + 2] = p[b + K.tam] * s * (0.35 + 0.65 * ve); h.d[o + 3] = s;
      h.d[o + 4] = p[b + K.giro]; h.d[o + 5] = Math.sin(cab); h.d[o + 6] = Math.sin(cab * 0.77 + p[b + K.a] * 6.283); h.d[o + 7] = p[b + K.celda] + 0.99 * recorta(ve);
    }
    h.n = Math.min(h.n + n, h.d.length / 8);
    return detras;
  }
}
const r0 = (azar: () => number) => 0.3 + 0.7 * azar();

import { marcoWeb, type Rect, type Vista } from './encaje';
import { dado } from './viento';

/**
 * The way into every web: an explosion. Everything is drawn to the centre of the web, faster and faster, and with no
 * pause it bursts from there: all the petals at once, at their full speed in the first frame, and the next web thrown
 * with them. Two soft brakes added together, so the speed always falls smoothly and never gets to zero. Always the same,
 * so it is a sum and not a wind.
 */
/** When it bursts: the suction lasts until then. */
export const GOLPE = 0.32;
/** When the visitor can go on, and when the last petal has gone. */
export const DURA_ESTALLIDO = 1.6;
export const FIN = 2.5;

/** What is drawn of each petal: x, y, half its side, how near it is; how it is turned, and two more angles (or, in the explosion, how long and how wide it is); and which one it is, with its opacity in the decimals. */
export class Hojas { n = 0; readonly d: Float32Array; constructor(tope: number) { this.d = new Float32Array(tope * 8); } }

/** How many burst, and how many of them were drawn in before. */
export const CUANTOS = (v: Vista) => (v.ancho / v.alto <= 4 / 5 ? { todos: 280, antes: 100 } : { todos: 520, antes: 170 });

const recorta = (x: number) => Math.min(1, Math.max(0, x));
const suave = (a: number, b: number, x: number) => { const t = recorta((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const ROJAS = [0, 2, 3, 5, 7, 8, 10], MARFIL = [1, 4, 6, 9, 11];

interface Hoja { u: number[]; th: number; dx: number; dy: number; dz: number; vel: number; tam: number; celda: number }
/** Most of them go sideways; the rest, towards the camera. Kept from the farthest to the nearest. */
const TODAS: Hoja[] = (() => {
  const azar = dado(23); // the one, of 400, with more petals that go by near the camera, on both screens
  return Array.from({ length: 520 }, () => {
    const u = Array.from({ length: 8 }, azar), lado = u[1] < 0.72, th = u[0] * 2 * Math.PI, ph = lado ? (u[2] - 0.5) * 0.7 : 0.35 + u[2];
    const c = u[5] < 0.74 ? ROJAS : MARFIL;
    return { u, th, dx: Math.cos(th) * Math.cos(ph), dy: Math.sin(th) * Math.cos(ph), dz: Math.sin(ph), vel: 0.35 + 1.5 * u[3] ** 1.6, tam: (9 + 26 * u[4] ** 3) * (lado ? 1 : 1.25), celda: c[Math.floor(u[6] * c.length * 0.999)] };
  });
})();
const ORDENADAS = new Map<number, Hoja[]>();
const orden = (n: number) => { let o = ORDENADAS.get(n); if (!o) ORDENADAS.set(n, (o = TODAS.slice(0, n).sort((a, b) => a.dz * a.vel - b.dz * b.vel))); return o; };

/** How much of the scene can be seen: it goes out with the suction and comes back after the blow. */
export function escena(t: number): number {
  if (t <= 0) return 1;
  return t < GOLPE ? 1 - 0.93 * (t / GOLPE) ** 2.2 : suave(0.05, 0.75, t - GOLPE);
}
/** The camera: it is drawn in, takes the blow and is pushed back; a second, softer brake takes it to its place. `q`, the size of the screen. */
export function camara(t: number, q: number): { s: number; dx: number; dy: number } {
  if (t < GOLPE) return { s: 1 - 0.1 * recorta(t / GOLPE) ** 2.2, dx: 0, dy: 0 };
  const T = t - GOLPE, a = 9 * Math.min(1, q + 0.1) * Math.exp(-T / 0.1);
  return { s: 1 + 0.07 * Math.exp(-T / 0.16) + 0.03 * Math.exp(-T / 0.42), dx: a * Math.sin(T * 95), dy: a * Math.cos(T * 78) };
}
/** The next web: its size, how much it is there, and the heat it still has. */
export function lanza(t: number): { z: number; hay: number; calor: number } {
  const T = Math.max(0, t - GOLPE);
  return { z: 1 - Math.exp(-T / 0.115) * Math.cos(T * 7.5) * 0.86, hay: suave(0.03, 0.24, T), calor: Math.exp(-T / 0.07) };
}
/** The gold light in the point: how strong it is and how far it gets, in px. */
export function brillo(t: number, q: number): { i: number; r: number }[] {
  if (t < GOLPE) { const e = recorta(t / GOLPE) ** 2.2; return [{ i: 0.15 * e + 0.9 * e ** 6, r: (38 + 30 * e) * q }, { i: 0, r: 1 }]; }
  const T = t - GOLPE;
  return [{ i: 1.15 * Math.exp(-T / 0.055), r: (160 + 2600 * T) * q }, { i: 0.3 * Math.exp(-T / 0.13), r: 380 * q }];
}
/** The size of the screen against the one it was drawn for (1280 x 800). */
export const talla = (v: Vista) => Math.hypot(v.ancho, v.alto) / 1509;

const avance = (T: number) => 0.62 * (1 - Math.exp(-11 * T)) + 0.62 * (1 - Math.exp(-2.1 * T)) + 0.22 * T + 0.1 * T * T;
const rapidez = (T: number) => 6.82 * Math.exp(-11 * T) + 1.302 * Math.exp(-2.1 * T) + 0.22 + 0.2 * T;

/** The petals `t` seconds into it. `letras`, the words they keep off once they slow down. `todas`, also the ones that cannot be seen, always in the same order: to measure them. */
export function estallido(t: number, v: Vista, letras: readonly Rect[], h: Hojas, todas = false) {
  if (t <= 0 || t >= FIN) return;
  const m = marcoWeb(v), cx = m.x + m.w / 2, cy = m.y + m.h / 2, q = talla(v), alto = v.ancho / v.alto <= 4 / 5, { todos, antes } = CUANTOS(v);
  const L = 640 * q, hoja = q * (alto ? 1.35 : 1), ax = alto ? 0.8 : 1.15, ay = alto ? 1.15 : 0.85;
  const pon = (x: number, y: number, lado: number, f: number, ang: number, est: number, ap: number, celda: number, ve: number) => {
    const r = 0.75 * lado * Math.max(1, est);
    if (h.n * 8 + 8 > h.d.length || (!todas && (ve <= 0.01 || x < -r || y < -r || x > v.ancho + r || y > v.alto + r))) return;
    h.d.set([x, y, lado / 2, f, ang, est, ap, celda + 0.99 * recorta(ve)], h.n++ * 8);
  };
  if (t < GOLPE) {
    const e = t / GOLPE;
    for (let i = 0; i < antes; i++) {
      const o = TODAS[i], { u } = o, d = 0.35 * u[7], p = recorta((e - d) / (1 - d)), r = (0.45 + 0.75 * u[3]) * 700 * q * (1 - p ** 2.6) + (6 + 16 * u[4]) * q * p, a = o.th + 1.5 * p * p;
      pon(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.75, o.tam * hoja * (1 - 0.45 * p) * 1.1, 1, a, 1 + (p < 1 ? 2.2 * p : 0), 0.75, o.celda, p * 5);
    }
    return;
  }
  const T = t - GOLPE;
  const sitio = (o: Hoja, s: number) => {
    const d = o.vel * avance(s), f = 1 / Math.max(0.05, 1 - o.dz * d * 0.95);
    return { x: cx + o.dx * ax * d * f * L + (26 * Math.sin(3.1 * s + 6.28 * o.u[7]) * s + 60 * s * s) * (0.5 + o.u[4]) * q, y: cy + o.dy * ay * d * f * L + 46 * s * s * q, f, lado: Math.min(560 * q, o.tam * f * 1.05 * hoja) };
  };
  /** 1 on a box, 0 when no part of the petal touches it. */
  const sobre = (b: Rect, p: { x: number; y: number; lado: number }) => 1 - suave(0, 40 * q, Math.max(b.x - p.x, p.x - b.x - b.w, b.y - p.y, p.y - b.y - b.h) - 0.42 * p.lado);
  const seVa = 1 - suave(1.05, FIN - GOLPE, T), webs = suave(0.42, 0.78, T), palabras = suave(0.6, 1.1, T);
  for (const o of orden(todos)) {
    const { u } = o, p = sitio(o, T);
    if (!todas && p.f > 16) continue; // it has gone past us
    let ve = seVa;
    // what is still over the web when it settles goes out there, for good
    if (webs > 0) ve *= 1 - webs * Math.max(sobre(m, p), sobre(m, sitio(o, 0.55)));
    if (palabras > 0) for (const b of letras) ve *= 1 - palabras * sobre(b, p);
    const ang = Math.atan2(o.dy * ay, o.dx * ax), va = T > 0.001 ? Math.atan2(p.y - cy, p.x - cx) : ang, est = 1 + Math.min(4.2, o.vel * rapidez(T) * 0.42);
    pon(p.x, p.y, p.lado, p.f, va + (u[7] - 0.5) * 4.2 * T * (1 - Math.exp(-6 * T)), est, Math.max(0.35 + 0.65 * Math.abs(Math.cos(T * 6 * (u[6] - 0.3) + u[2] * 3)), est > 1.5 ? 0.5 : 0.3), o.celda, ve * (p.f > 4.2 ? 0.85 : 1));
  }
}

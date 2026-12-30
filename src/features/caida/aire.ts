import { esAlto, type Vista } from './encaje';
import { esWeb, PARADAS } from './recorrido';

/** How the wind is at each place and on each journey: the only numbers to touch to have more or fewer petals. */
export interface Soplo {
  rumbo: [number, number, number]; nacen: number;
  /** And how many it brings from outside. */
  bordes?: number;
  /** They come in from all round and not only with the wind: with the camera going against it, they would all stop at one edge. */
  reparte?: boolean;
  /** How long the ones the tree lets go last, s: each its own, between these two. Without it, as long as they are in sight. */
  vida?: readonly [number, number];
}

/** Petals in the air when it is calm, on a computer and on a phone. */
const CALMA: Record<string, readonly [number, number]> = {
  titulo: [91, 60], 'quien-soy': [130, 50],
  webs: [1200, 510], contacto: [333, 66],
};
export function calma(v: Vista, i: number): number {
  const id = esWeb(i) ? 'webs' : PARADAS[i].id;
  return CALMA[id][esAlto(v) ? 1 : 0];
}

type P = readonly [number, number, number, number]; // when (0 to 1 of the journey), and the way: right, down, towards us
const tramo = (t: number, p: readonly P[]): [number, number, number] => {
  let i = 0;
  while (i < p.length - 2 && t > p[i + 1][0]) i++;
  const a = p[i], b = p[i + 1], k = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))), s = k * k * (3 - 2 * k);
  return [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s, a[3] + (b[3] - a[3]) * s];
};
/** How many come at `t`, from `d` to `h` of the journey, `n` for each second taken all together: they start with one, there are more and more, and then fewer and fewer. */
const poco = (t: number, d: number, h: number, n: number) => { const q = (t - d) / (h - d); return q <= 0 || q >= 1 ? 0 : (n / 0.557) * Math.sin(Math.PI * q ** 0.82) ** 1.5; };
/** The way of the wind from one place to another, `t` of the journey (0 to 1): it goes where the camera goes. */
export function soplo(v: Vista, de: number, a: number, t: number): Soplo {
  const k = esAlto(v) ? 0.42 : 1;
  const copa = (d: number, h: number, n: number) => ({ nacen: poco(t, d, h, n) });
  const borde = (d: number, h: number, n: number) => ({ nacen: 0, bordes: poco(t, d, h, n) });
  // out of the title: it lifts the name, opens it in a long loose trail and brings it down under the tree and past him
  if (de === 0) return { rumbo: tramo(t, esAlto(v) ? [[0, 0.38, -1.5, 0], [0.24, 0.4, -1.25, 0.15], [0.42, 0.26, -0.45, 0.6], [0.72, 0.16, 0.5, 0.9], [1, 0.34, 0.3, 0.45]] : [[0, 1.36, -1.36, 0], [0.2, 1.36, -0.83, 0.11], [0.35, 0.42, 0.23, 0.8], [0.7, 0.34, 0.55, 1.02], [1, 0.6, 0.23, 0.45]]), ...copa(0, 0.74, esAlto(v) ? 400 : 1100), ...(a === 1 && { vida: [1.1, 2.8] as const }) };
  if (a === 0) return { rumbo: tramo(t, [[0, -0.8, -0.1, -0.5], [0.5, -0.6, -0.2, -0.3], [1, -0.3, 0.25, 0.05]]), ...borde(0, 0.6, 430 * k), reparte: true };
  if (a === 1 && esWeb(de)) return { rumbo: tramo(t, [[0, -0.8, -0.45, 0.05], [0.6, -0.75, -0.25, -0.1], [1, -0.5, 0.15, 0]]), ...borde(0.1, 0.6, 330 * k) };
  if (a === 1) return { rumbo: tramo(t, [[0, -0.9, 0.05, -0.35], [0.6, -0.85, -0.12, -0.5], [1, -0.6, 0.1, -0.1]]), ...borde(0, 0.5, 495 * k) };
  // to the last stop: what was the web goes up to the crown
  return { rumbo: tramo(t, [[0, -0.55, -0.75, 0.05], [0.45, -0.35, -0.85, 0], [1, 0.2, -0.2, 0]]), ...copa(0.02, 0.7, 1000 * k) };
}

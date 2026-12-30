import { encajar, esAlto, esTelefono, LUZ, marcoWeb, PESTANAS, type Rect, type Vista } from './encaje';
import { DURA_ESTALLIDO, GOLPE } from './estallido';
import { curva, duraDe, esWeb, PARADAS, WEB0, WEBS } from './recorrido';

const recorta = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const suave = (a: number, b: number, x: number) => {
  const t = recorta((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * Everything that can move, as plain numbers: what is on the screen at any moment. A journey takes each of them from
 * where it is to where it has to be, so it can start anywhere, also in the middle of another one.
 */
export const N = {
  arbol: 0,    // the light of the tree on the screen (x, y), and the size of the canvas there (its logarithm)
  terraza: 3,  // the far corner of his balcony (right, bottom: the ones that never leave the edge of the screen), and its side (its logarithm)
  nombre: 6,   // 1, the name is there; 0, it has gone
  el: 7,       // 1, he is there; 0, he is not. In between, only the light round him: he and his balcony are always whole
  fuera: 8,    // 0 on the title and at the end, 1 anywhere else
  pie: 9,      // 1, the foot of the tree is lost in the mist
  lista: 10,   // 1, the names of the four webs are there
  texto: 11,   // the words of each stop
  web: 11 + PARADAS.length, // each web: -1 to come, 0 there, 1 gone; its centre and its sides
} as const;
const LARGO = N.web + WEBS.length * 5;
export type Estado = number[];

/** Where the light of the tree is at each stop, 0 to 1 of the screen, and its size: 1 is the title's. */
const ARBOL: Record<string, readonly [number, number, number]> = {
  'quien-soy': [0.2, 0.17, 0.86],
};
/** And at the four webs, always the same: from one to another nothing behind them moves. */
const ARBOL_WEBS = [0.215, 0.29, 0.47] as const;
const ARBOL_ALTO: Record<string, readonly [number, number, number]> = {
  'quien-soy': [0.42, 0.2, 0.92],
};

export interface Clave { arbol: { x: number; y: number; k: number }; terraza: { x: number; y: number; lado: number } }
/** The last stop is the title seen again: the whole tree, large, and him. */
const entero = (i: number) => i === 0 || PARADAS[i].id === 'contacto';
/** The tree, and him, as they are seen from a stop. */
export function clave(v: Vista, i: number): Clave {
  const { alto, e, titulo, terraza: t } = encajar(v);
  const k = e * (2200 / (2200 - t.z));
  const enTitulo = { x: v.ancho / 2 + (t.x - titulo.x) * k, y: v.alto / 2 + (t.y - titulo.y) * k, lado: t.lado * k };
  if (entero(i)) return { arbol: { x: v.ancho / 2 + (LUZ.x - titulo.x) * e, y: v.alto / 2 + (LUZ.y - titulo.y) * e, k: e }, terraza: enTitulo };
  // up close, always whole: on phones he stands on his words, under the tabs; on low wide screens, his head under the buttons
  const pie = v.alto - (v.datos ?? 380);
  const lado = alto ? Math.min(1.55 * v.ancho, (pie - PESTANAS) / 0.5) : Math.min(Math.max(0.68 * v.ancho, 0.98 * v.alto), 1.21 * v.alto, (1.14 * v.alto - 74) / 0.835);
  const cerca = { x: alto ? Math.max(0.46 * v.ancho - 0.365 * lado, v.ancho + 14 - lado) : v.ancho + 14 - lado, y: alto ? pie - 0.665 * lado : v.alto * 1.14 - lado, lado };
  const id = PARADAS[i].id;
  if (esTelefono(v) && esWeb(i)) { // the crown looks out over the web, with its light rising right behind the edge
    return { arbol: { x: v.ancho / 2, y: marcoWeb(v).y + 20, k: 6.6e-4 * v.ancho }, terraza: cerca };
  }
  if (alto && esWeb(i)) { // the whole crown between the tabs and the web
    const hueco = marcoWeb(v).y - PESTANAS;
    const talla = hueco / 1560;
    return { arbol: { x: v.ancho / 2, y: PESTANAS + 0.02 * hueco + (LUZ.y + 90) * talla, k: talla }, terraza: cerca };
  }
  const [x, y, talla] = esWeb(i) ? ARBOL_WEBS : (alto && ARBOL_ALTO[id]) || ARBOL[id];
  return { arbol: { x: x * v.ancho, y: y * v.alto, k: e * talla }, terraza: cerca };
}

/** Where each web shows at a stop, or null. */
export const marcos = (v: Vista, i: number): (Rect | null)[] => WEBS.map((_, w) => (i === WEB0 + w ? marcoWeb(v) : null));

/** Where his balcony is on the screen. */
export const terraza = (x: Estado) => { const lado = Math.exp(x[N.terraza + 2]); return { x: x[N.terraza] - lado, y: x[N.terraza + 1] - lado, lado }; };

/** How everything is when one stays there. */
export function reposo(v: Vista, i: number): Estado {
  const x: Estado = new Array<number>(LARGO).fill(0);
  const { arbol: a, terraza: t } = clave(v, i), m = marcoWeb(v);
  x[N.arbol] = a.x; x[N.arbol + 1] = a.y; x[N.arbol + 2] = Math.log(a.k);
  x[N.terraza] = t.x + t.lado; x[N.terraza + 1] = t.y + t.lado; x[N.terraza + 2] = Math.log(t.lado);
  x[N.nombre] = i === 0 ? 1 : 0;
  x[N.el] = i === 1 || entero(i) ? 1 : 0;
  x[N.fuera] = entero(i) ? 0 : 1;
  x[N.pie] = esAlto(v) && esWeb(i) ? 1 : 0;
  x[N.lista] = esWeb(i) ? 1 : 0;
  x[N.texto + i] = 1;
  WEBS.forEach((_, w) => {
    const q = N.web + w * 5;
    x[q] = Math.sign(i - WEB0 - w); // before it, still to come; after it, gone
    x[q + 1] = m.x + m.w / 2; x[q + 2] = m.y + m.h / 2; x[q + 3] = m.w; x[q + 4] = m.h;
  });
  return x;
}

/** When each thing goes and when it comes, 0 to 1 of the journey: what was there leaves, the camera travels, the place arrives and, last, its words. All of it on the same curve, one over another. */
const SALE = { texto: [0, 0.26], nombre: [0, 0.46], el: [0.02, 0.9], web: [0, 0.84] } as const;
const LLEGA = { texto: [0.58, 0.96], nombre: [0.42, 0.98], el: [0, 0.9] } as const;
type Tramo = readonly [number, number];

export interface Viaje { de: Estado; a: Estado; v: number[]; tramos: Tramo[]; dura: number; estalla: boolean }
/** The explosion is the way into every web, and of nothing else. */
export const estallan = (de: number, a: number) => esWeb(a) && de !== a;

/** His balcony behind the web, hidden by it whole: the far corner, near the far corner of the web. */
function detras(v: Vista, a: Estado, de: Estado) {
  const m = marcoWeb(v), lado = Math.min(0.8 * Math.exp(a[N.terraza + 2]), (m.h - 16) / 0.86, (m.w - 16) / 0.82);
  de[N.terraza] = m.x + m.w - 8; de[N.terraza + 1] = m.y + m.h - 8; de[N.terraza + 2] = Math.log(lado);
}

/**
 * A journey from what there is on the screen (and how fast it moves) to a stop. `ya`, the seconds of the explosion that
 * have already gone by: another place chosen during the suction goes on with the same one, that opens there.
 */
export function sal(v: Vista, desde: number, x: Estado, vel: number[], hasta: number, ya: number | null = null): Viaje {
  const a = reposo(v, hasta), de = [...x], estalla = ya !== null || estallan(desde, hasta), sentido = Math.sign(hasta - desde) || 1;
  const dura = estalla ? DURA_ESTALLIDO - (ya ?? 0) : duraDe(desde, hasta), tramos: Tramo[] = new Array<Tramo>(LARGO).fill([0, 1]);
  WEBS.forEach((_, w) => {
    const q = N.web + w * 5, era = Math.abs(x[q]) < 1;
    for (let k = 1; k < 5; k++) if (era && hasta !== WEB0 + w) a[q + k] = de[q + k]; // it leaves from where it is
    if (hasta === WEB0 + w) { if (!era) { de[q] = -sentido; for (let k = 1; k < 5; k++) de[q + k] = a[q + k]; } } else a[q] = era ? 1 : de[q]; // it always goes from the side of the crown
    tramos[q] = SALE.web;
  });
  for (let q = N.texto; q < N.web; q++) tramos[q] = a[q] > de[q] ? (de[q] > 0.02 ? [0, 0.5] : LLEGA.texto) : SALE.texto;
  for (const c of ['nombre', 'el'] as const) tramos[N[c]] = a[N[c]] > 0.5 ? (de[N[c]] > 0.02 ? [0, 0.9] : LLEGA[c]) : SALE[c];
  tramos[N.lista] = a[N.lista] > de[N.lista] ? (de[N.lista] > 0.02 ? [0, 0.5] : LLEGA.texto) : SALE.texto;
  if (estalla) { // one place leaves the screen to the other in the blow, when everything is dark; the name has time to break into petals
    const golpe = recorta((GOLPE - (ya ?? 0)) / dura);
    tramos.fill([golpe - 1e-4, golpe - 5e-5]);
    if (a[N.nombre] < de[N.nombre]) tramos[N.nombre] = [0, golpe * 0.95];
  }
  // coming from a web, he and his balcony are already there, behind it, and the camera takes them to their place
  if (a[N.el] > 0.5 && de[N.el] <= 0) {
    detras(v, a, de);
    if (!estalla) tramos[N.terraza] = [0, 0.5]; // its far end leaves the screen first: it is never seen cut
  } else if (a[N.el] < 0.5) for (let k = 0; k < 3; k++) a[N.terraza + k] = de[N.terraza + k];
  const quieta = (k: number) => de[k] === a[k];
  return { de, a, v: vel.map((w, k) => (quieta(k) || (estalla && k >= N.nombre) ? 0 : w)), tramos, dura, estalla };
}

/** What there is on the screen t seconds after leaving. */
export function en(j: Viaje, t: number): Estado {
  const T = recorta(t / j.dura);
  // the speed it had, let go little by little: a change of mind has no jolt
  const suelta = T * (1 - T) ** 3 * j.dura;
  return j.de.map((d, k) => {
    const [t0, t1] = j.tramos[k];
    const x = d + (j.a[k] - d) * curva((T - t0) / (t1 - t0));
    if (!j.v[k]) return x;
    const y = x + j.v[k] * suelta;
    return k >= N.nombre && (k < N.web || (k - N.web) % 5 === 0) ? recorta(y, Math.min(d, j.a[k], k >= N.web ? -1 : 0), 1) : y;
  });
}
/** The second of the journey when something that only grows gets to `valor`. */
export function cuando(j: Viaje, k: number, valor: number): number {
  let a = 0, b = j.dura;
  for (let i = 0; i < 16; i++) { const m = (a + b) / 2; if (en(j, m)[k] < valor) a = m; else b = m; }
  return b;
}
export function rapidez(j: Viaje, t: number): number[] {
  const h = 1e-3, a = en(j, Math.max(0, t - h)), b = en(j, t);
  return b.map((x, k) => (t < h ? 0 : (x - a[k]) / h));
}

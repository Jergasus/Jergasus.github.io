import { esAlto, esTelefono, formato, marcoWeb, type Rect, type Vista } from '../encaje';
import { Dedo, Rueda, type Paso } from '../gestos';
import { curva, esWeb, PARADAS, paradaDe, RESPIRO, WEB0, WEBS } from '../recorrido';
import { calma, soplo as soploDe } from '../aire';
import { camara, escena, FIN, GOLPE, talla } from '../estallido';
import { claveDe, donde, type Lugares } from '../sitio';
import { cuando, en, marcos, N, rapidez, reposo, sal, suave, terraza, type Estado, type Viaje } from '../viaje';
import type { Grano } from '../viento';
import { Rafaga } from '../rafaga';
import { Mundo, type Capas, type Cuadro } from './mundo';

/**
 * The whole page: the entrance, and seven stops. One gesture, one stop; a press on the menu, one journey straight there.
 * Every journey runs on the clock, so it is always the same, and a frame can be drawn again exactly (window.__paso, for
 * the tests and the films).
 */
declare global {
  interface Window {
    __paso?: boolean;
    __caida?: {
      avanza(dt: number): void; estado(): Record<string, unknown>; ve(id: string): void;
      pon(o: { parada?: string; entrada?: number }): void;
      video(i: number, t: number): Promise<void>; rafaga(t: number | null): Promise<void>; cubre(): number;
    };
  }
}

/** The frames come from the tests, one by one. Only in their build: the one that goes out has no hooks. */
const PASO = process.env.NEXT_PUBLIC_E2E === '1' && Boolean(window.__paso);
const $ = <T extends Element>(q: string, en: ParentNode = document) => en.querySelector(q) as T;
const salida = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const quieto = matchMedia('(prefers-reduced-motion: reduce)');

const cuerpo = document.body;
const palabras = $<HTMLElement>('main');
const lienzo = $<HTMLCanvasElement>('#mundo');
const nombre = $<HTMLElement>('h1');
const tildes = [...nombre.querySelectorAll<HTMLElement>('.petalo')];
const menu = [...document.querySelectorAll<HTMLAnchorElement>('.titulo nav a')];
const sala = $<HTMLElement>('.sala');
const escenario = $<HTMLElement>('.escenario');
const pista = $<HTMLElement>('.pista');
const marco = $<HTMLElement>('.marco');
/** The other two languages, on the title. */
const idiomas = $<HTMLElement>('main > .idiomas');
const velo = $<HTMLElement>('.velo');
const voz = $<HTMLElement>('.voz');
const marca = [...document.querySelectorAll<HTMLElement>('.cuenta a')];
/** The names of the four webs, and the one that is open among them: large, with its words. */
const lista = $<HTMLElement>('.nombres');
const suyas = [...lista.querySelectorAll<HTMLElement>('li')];
let abierta = -1;
/** Every block of words, the stop it belongs to (the list, to the first of the webs), and its number in the state. */
const bloques = [...document.querySelectorAll<HTMLElement>('[data-parada]')].map((el) => { const i = paradaDe(el.dataset.parada as string); return { el, i, k: N.texto + i, a: -1 }; });
bloques.push({ el: lista, i: WEB0, k: N.lista, a: -1 });
const deAqui = (b: { i: number; el: HTMLElement }) => (b.el === lista ? esWeb(aqui) : b.i === aqui);
const destelloEl = $<HTMLElement>('#destello');

/** The entrance's own clock, s: when the accents land and when the light comes. Seen once, the next one is short. */
const visto = (() => { try { const v = sessionStorage.getItem('caida'); sessionStorage.setItem('caida', '1'); return Boolean(v); } catch { return false; } })();
const E = visto ? { cae: [-3, -3], dura: 1, luz: 0.05, enciende: 1.1 } : { cae: [0.25, 0.55], dura: 1.15, luz: 1.3, enciende: 2.1 };
const FIN_ENTRADA = E.luz + E.enciende;

let mundo: Mundo | null = null;
let rafaga: Rafaga | null = null;
let sinMundo = false; // no WebGL: the same pictures, still
let tiempo = 8; // the world's clock starts with petals already in the air
let entrada = 0;
/** Where we are, or where we are going; the journey there; and everything that is on the screen now. */
let aqui = 0;
let viaje: (Viaje & { t: number }) | null = null;
let x: Estado = [];
let respiro = 0;   // seconds until the next gesture counts
let viento = 0;    // how hard the wind of the journey blows, and which way
let sentido = 1;
let desde = 0;     // the stop the last journey left from
let luego = -1;    // a web chosen when the explosion was already opening on another: the next one
let enfoca = false; // the focus goes with the visitor to the title of the new web
/** The explosion, until its last petal has gone; what still flies of the one before; and whether it is still the way we travel. */
let estalla: { t: number } | null = null;
let resto: { t: number } | null = null;
const enGolpe = () => estalla !== null && viaje?.estalla === true;
let nombreVa = true; // the name goes, or it comes back: always from its first letter to the last
let llegaLetra: number[] = []; // coming back, the second of the journey when the front gets to each 1/64 of the name
let soplo = 0.4;
let pulsa: Cuadro['pulsa'] = null;
let raton = { x: 0, y: 0 };
let ratonQuiere = { x: 0, y: 0 };
let destello: { x: number; y: number; t: number } | null = null;
let prisa = false; // someone pressed something: no more entrance
let posadas = 0;   // seconds since the accents landed
let dpr = 1;
let sucio = true;  // with less motion there is no clock: a picture is drawn when something changes

// -------------------------------------------------------------------- the pictures

async function pide(url: string): Promise<HTMLImageElement> {
  const i = new Image();
  i.decoding = 'async';
  i.src = url;
  await i.decode();
  return i;
}
async function capas(movil: boolean): Promise<Capas> {
  const m = movil ? '-movil' : '';
  const [petalos, arbol, mapa, terraza, yo, reja, lejano] = await Promise.all([`petalos${m}.webp`, `arbol${m}.avif`, 'mapa.webp', `terraza${m}.avif`, `yo-entero${m}.avif`, `reja${m}.webp`, `lejano${m}.avif`].map((f) => pide(`/caida/img/${f}`)));
  return { petalos, arbol, mapa, terraza, yo, reja, lejano };
}
/** Without WebGL: the same picture, still. */
function estampa() {
  sinMundo = true;
  cuerpo.classList.add('quieta');
  document.querySelectorAll<HTMLImageElement>('.escena img[data-src]').forEach(trae);
  // he and his balcony, together: never him alone in the air while the railing is on its way
  const balcon = $<HTMLElement>('.terraza');
  balcon.style.visibility = 'hidden';
  void Promise.all([...balcon.querySelectorAll('img')].map((i) => i.decode().catch(() => {}))).then(() => { balcon.style.visibility = ''; });
}
function trae(i: HTMLImageElement) {
  if (i.src) return;
  for (const s of i.parentElement?.querySelectorAll('source') ?? []) if (s.dataset.srcset) s.srcset = s.dataset.srcset;
  i.src = i.dataset.src as string;
}

// -------------------------------------------------------------------- measures

const vista = (): Vista => ({ ancho: sala.clientWidth, alto: sala.clientHeight, datos: pieDatos });

/** How far along the name a point of the screen is, 0 to 1. */
const enNombre = (px: number) => { const r = nombre.getBoundingClientRect(); return (px - r.left) / Math.max(1, r.width); };
/** How far its front has got: a little more than the whole name, so that the last accent has time to land. */
const frente = () => (nombreVa ? (1 - x[N.nombre]) * 1.12 : x[N.nombre] * 1.3) - 0.04;
/** The points the name is made of, for the petals it turns into, from its first letter (0) to its last (1). */
function granos(): Grano[] {
  const r = nombre.getBoundingClientRect();
  const cs = getComputedStyle(nombre);
  const c = document.createElement('canvas');
  const px = parseFloat(cs.fontSize);
  c.width = Math.ceil(r.width + px);
  c.height = Math.ceil(px * 1.7);
  const x2 = c.getContext('2d', { willReadFrequently: true });
  if (!x2) return [];
  x2.font = `${cs.fontWeight} ${px}px ${cs.fontFamily}`;
  if ('letterSpacing' in x2) x2.letterSpacing = cs.letterSpacing;
  const m = x2.measureText('Jesús García');
  const base = px * 0.3 + m.fontBoundingBoxAscent;
  x2.fillText('Jesús García', 0, base);
  const arriba = r.top + (r.height - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 - px * 0.3;
  const d = x2.getImageData(0, 0, c.width, c.height).data;
  const paso = Math.max(3, px / 21);
  const p: Grano[] = [];
  for (let y = 0; y < c.height; y += paso) for (let x = (Math.round(y / paso) % 2) * paso * 0.5; x < c.width; x += paso) {
    if (d[((y | 0) * c.width + (x | 0)) * 4 + 3] > 110) p.push({ x: r.left + x, y: arriba + y, o: enNombre(r.left + x) + 0.035 * (((x * 0.37 + y * 0.71) % 1) - 0.5) });
  }
  return p;
}

/** The place of the webs: one sum for the page and for the world. */
function enmarca() {
  // on phones he stands on his words: what they take is measured
  pieDatos = quien.offsetHeight + (parseFloat(getComputedStyle(quien).bottom) || 0) + 6;
  const v = vista(), pon = (el: HTMLElement, r: Rect) => { Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }); };
  pon(marco, marcoWeb(v));
  // on phones the names go in a row under the web
  lista.style.top = esAlto(v) ? `${marcoWeb(v).y + marcoWeb(v).h + (esTelefono(v) ? 10 : 12)}px` : '';
  altos = PARADAS.map((_, i) => bloques.find((b) => b.i === i)?.el.offsetTop ?? 0);
  ponCuenta();
  // when the words do not fit (a small screen, or an enlarged one) they move inside their own box
  for (const b of cajas()) b.classList.toggle('largo', b.scrollHeight > b.clientHeight + 2);
}
const cajas = () => document.querySelectorAll<HTMLElement>('.caja');
/**
 * On a phone the dots stand over the scene, on the margin of the words and right above them: never between a line and
 * the edge. As far apart as the shortest of the three scenes lets them be; where not even 24 px each fit, they are not there.
 */
let altos: number[] = [];
function ponCuenta() {
  if (!esTelefono(vista())) { sala.classList.remove('sin-cuenta'); return; }
  const paso = Math.min(30, Math.max(24, (quien.offsetTop - 16) / marca.length)), y = altos[luego >= 0 ? luego : aqui] - 8 - paso * marca.length;
  sala.style.setProperty('--paso', `${paso.toFixed(1)}px`);
  if (!esWeb(aqui)) { sala.style.setProperty('--cuenta', `${y.toFixed(1)}px`); sala.classList.toggle('sin-cuenta', y < 0); }
}
let cajasLetras: Rect[] = [];
const quien = $<HTMLElement>('[data-parada="quien-soy"]');
const datos = $<HTMLElement>('.datos');
let pieDatos = 380;
function mideLetras() {
  const movida = palabras.style.transform;
  palabras.style.transform = ''; // where they are when the camera is still
  cajasLetras = bloques.map(({ el }) => {
    const r = [el, ...(el === lista && abierta >= 0 ? [$('.obra', suyas[abierta])] : [])].map((q) => q.getBoundingClientRect());
    const x0 = Math.min(...r.map((q) => q.left)), y0 = Math.min(...r.map((q) => q.top));
    // the strip between the words and the edge of the screen is theirs too: petals would pile up in it
    const v = vista(), x1 = Math.max(...r.map((q) => q.right)), y1 = Math.max(...r.map((q) => q.bottom)), a = x0 < 0.12 * v.ancho ? -60 : x0, b = x1 > 0.88 * v.ancho ? v.ancho + 60 : x1;
    return { x: a, y: y0, w: b - a, h: (y1 > v.alto - 110 ? v.alto + 60 : y1) - y0 };
  });
  palabras.style.transform = movida;
}
function mide() {
  enmarca();
  mideLetras();
  x = viaje ? x : reposo(vista(), aqui);
  if (!mundo) return;
  const v = vista();
  const tope = Math.sqrt((esAlto(v) ? 2.4e6 : 5.2e6) / (v.ancho * v.alto));
  dpr = Math.max(0.75, Math.min(devicePixelRatio || 1, 2, tope) * mundo.calidad);
  mundo.mide(v, { dpr, fondo: Math.max(v.alto, escenario.clientHeight), nombre: granos() });
  sucio = true;
}

// -------------------------------------------------------------------- the words, on the clock

/** On a journey the accents go with their letter, as two more petals, and come back falling, as the first time. */
const sueltas = [false, false];
function viajanTildes() {
  const f = frente();
  tildes.forEach((p, i) => {
    const o = [0.31, 0.88][i];
    if (nombreVa) {
      const va = f > o;
      if (va && !sueltas[i] && mundo && viaje) {
        const r = nombre.getBoundingClientRect(), px = parseFloat(getComputedStyle(nombre).fontSize), b = p.offsetParent === nombre ? { left: r.left, top: r.top } : (p.offsetParent as HTMLElement).getBoundingClientRect();
        mundo.suelta({ x: b.left + p.offsetLeft + p.offsetWidth / 2, y: b.top + p.offsetTop + p.offsetHeight / 2, tam: px * 0.15, roja: true, vida: 20, ve: 1 });
      }
      sueltas[i] = va;
      p.style.opacity = va ? '0' : '';
      return;
    }
    sueltas[i] = false;
    const t = Math.min(1, Math.max(0, (f - o) / 0.36 + 0.02)), falta = t >= 1 ? 0 : 1 - salida(t) * 0.35 - t * 0.65;
    p.style.opacity = String(suave(0.02, 0.2, t));
    p.style.transform = `translate3d(${((Math.sin(t * 8.4 + i * 1.7) * 1.15 + (i ? 0.7 : -0.5)) * falta).toFixed(4)}em, ${(-falta * 1.6).toFixed(4)}em, 0) rotate3d(${0.6 + i * 0.3}, 0.7, 0.25, ${(falta * 560).toFixed(1)}deg) scale(${(1 + falta * 0.6).toFixed(3)})`;
  });
}
function pintaTildes(dt: number) {
  posadas = entrada >= E.cae[1] + E.dura ? posadas + dt : 0;
  tildes.forEach((p, i) => {
    const t = Math.max(0, (entrada - E.cae[i]) / E.dura);
    const falta = t >= 1 ? 0 : 1 - salida(t) * 0.35 - t * 0.65;
    // it comes down turning; it settles with a small rock, and then it hardly moves
    const vaiven = Math.sin(t * 8.4 + i * 1.7) * falta;
    const tras = Math.max(0, entrada - E.cae[i] - E.dura) + posadas;
    const mece = t < 1 ? 0 : 11 * Math.exp(-3.4 * tras) * Math.sin(tras * 10) * (i ? -1 : 1) + 1.1 * Math.sin(tras * 0.9 + i * 2) * suave(0.8, 2.5, tras);
    p.style.opacity = t >= 0.14 ? '' : String(suave(0, 0.14, t));
    p.style.transform = `translate3d(${(vaiven * 1.15 + falta * (i ? 0.7 : -0.5)).toFixed(4)}em, ${(-falta * 3.1).toFixed(4)}em, 0) rotate3d(${0.6 + i * 0.3}, 0.7, 0.25, ${(falta * 560).toFixed(1)}deg) rotate(${mece.toFixed(2)}deg) scale(${(1 + falta * 0.8).toFixed(3)})`;
  });
}
const luzAhora = () => {
  const t = Math.min(1, Math.max(0, (entrada - E.luz) / E.enciende));
  return t * (2 - t) * 0.35 + t * t * (3 - 2 * t) * 0.65;
};

/** A short gold spark where you press. */
function pintaDestello() {
  const k = destello ? destello.t / 0.26 : 1;
  destelloEl.style.visibility = k < 1 ? 'visible' : 'hidden';
  if (!destello || k >= 1) { destello = null; return; }
  destelloEl.style.transform = `translate3d(${destello.x}px, ${destello.y}px, 0) rotate(${(-14 + 20 * k).toFixed(1)}deg) scale(${(0.35 + 0.75 * salida(k)).toFixed(3)})`;
  destelloEl.style.opacity = String(1 - k * k);
}

/** The petal of the hint falls slowly beside its word. */
function pintaPista() {
  const ya = aqui === 0 && !viaje && entrada >= FIN_ENTRADA - 0.3;
  pista.classList.toggle('ya', ya);
  if (!ya) return;
  const t = (tiempo % 3.4) / 3.4, alto = esAlto(vista()) ? 15 : 34; // on phones it has a small place of its own
  pista.style.setProperty('--cae', `translate(${(5 * Math.sin(t * 7)).toFixed(2)}px, ${(alto * (t - 1)).toFixed(2)}px) rotate(${(34 * Math.sin(t * 7 + 1)).toFixed(1)}deg)`);
  pista.style.setProperty('--ve', (suave(0, 0.18, t) * (1 - suave(0.8, 1, t))).toFixed(3));
}

/** The words are in the scene too: the explosion draws them in, puts them out and pushes them. */
function pintaEscena() {
  if (!estalla || !mundo) { if (palabras.style.transform) { palabras.style.transform = palabras.style.willChange = ''; sala.style.removeProperty('--escena'); } return; }
  const v = vista(), m = marcoWeb(v), { s, dx, dy } = camara(estalla.t, talla(v));
  palabras.style.willChange = 'transform';
  palabras.style.transformOrigin = `${m.x + m.w / 2}px ${m.y + m.h / 2}px`;
  palabras.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${s.toFixed(5)})`;
  sala.style.setProperty('--escena', escena(estalla.t).toFixed(3));
}
function ponLista() {
  const w = aqui - WEB0;
  if (!esWeb(aqui) || w === abierta || (enGolpe() && estalla!.t < GOLPE && x[N.lista] > 0.02)) return;
  abierta = w;
  const suyo = $<HTMLElement>('a', suyas[w]), tenia = document.activeElement === suyo;
  suyas.forEach((li, i) => {
    li.classList.toggle('aqui', i === w);
    if (i === w) $('a', li).setAttribute('aria-current', 'true'); else $('a', li).removeAttribute('aria-current');
  });
  for (const c of cajas()) c.classList.toggle('largo', c.scrollHeight > c.clientHeight + 2);
  mideLetras();
  // reached with the Tab key, its name goes out of sight as it opens: the focus is not lost, it goes to its title
  if (enfoca || (tenia && !suyo.getClientRects().length)) titular(aqui).focus({ preventScroll: true });
  enfoca = false;
}
let comido = -1;
/** His facts come once he is there and the petals have settled: how much, 0 to 1. They go with everything else. */
let posado = 0;
function pintaDatos(dt: number) {
  const llego = aqui === 1 && (!viaje || viaje.t > viaje.dura - 0.35);
  if (llego || sinMundo || quieto.matches) posado = quieto.matches || sinMundo ? 1 : Math.min(1, posado + dt / 0.75); else if (x[N.texto + 1] < 0.02) posado = 0;
  const a = suave(0, 1, posado);
  datos.style.opacity = a >= 1 ? '' : a.toFixed(3);
  datos.style.transform = a >= 1 ? '' : `translate3d(0, ${((1 - a) * 12).toFixed(1)}px, 0)`;
}
let dichas = -1;
function pintaPalabras() {
  // the name goes letter by letter, and what goes flies: its petals are born on the same edge
  const n = x[N.nombre] + (nombreVa ? 0 : 2);
  if (n !== comido) {
    comido = n;
    const f = frente(), entero = x[N.nombre] >= 1, nada = x[N.nombre] <= 0, r = nombre.getBoundingClientRect(), z = 0.05 * r.width, s = r.width / Math.max(1, nombre.offsetWidth);
    for (const l of nombre.querySelectorAll<HTMLElement>('.letras')) {
      const a = f * r.width - (l.getBoundingClientRect().left - r.left), px = (q: number) => `${(q / s).toFixed(1)}px`;
      const m = entero || nada ? '' : `linear-gradient(90deg, ${nombreVa ? `transparent ${px(a)}, #000 ${px(a + z)}` : `#000 ${px(a - z)}, transparent ${px(a)}`})`;
      l.style.setProperty('mask-image', m); l.style.setProperty('-webkit-mask-image', m);
    }
    nombre.style.visibility = nada ? 'hidden' : '';
  }
  ponLista();
  for (const b of bloques) {
    const a = x[b.k];
    if (a === b.a) continue;
    // still there for who listens to the page or goes through it with the keyboard: only out of sight
    const partes = b.i === 0 ? [...b.el.querySelectorAll<HTMLElement>('.frase, nav'), idiomas] : [b.el];
    for (const p of partes) {
      p.style.opacity = String(a);
      if (p === idiomas) p.style.visibility = a <= 0 ? 'hidden' : '';
      else if (b.i === 0) p.style.pointerEvents = a > 0.5 ? '' : 'none'; // out of sight, it is not in the way of what is pressed in the other places
      p.style.transform = a >= 1 || quieto.matches ? '' : `translate3d(0, ${((1 - a) * 14).toFixed(1)}px, 0)`;
    }
    if ((a > 0.5) !== (b.a > 0.5) || b.a < 0) b.el.classList.toggle('vista', a > 0.5);
    b.a = a;
    if (b.i === 0) sala.style.setProperty('--titulo', a.toFixed(3));
  }
  const d = Math.max(0, ...bloques.map((b) => (esWeb(b.i) ? 0 : b.a)));
  if (d !== dichas) sala.style.setProperty('--dichas', (dichas = d).toFixed(3)); // on a phone the dots come and go with the words they stand over
}
/** What says where we are: at once, when leaving. The places in between are never named. */
function nombra() {
  const va = luego >= 0 ? luego : aqui;
  marca.forEach((m, i) => { m.classList.toggle('aqui', i === va); if (i === va) m.setAttribute('aria-current', 'true'); else m.removeAttribute('aria-current'); });
  ponCuenta();
  suyas.forEach((li, i) => li.classList.toggle('va', i === va - WEB0)); // the name you press answers at once
}
const titular = (i: number) => (i === 0 ? nombre : esWeb(i) ? $<HTMLElement>('h3', suyas[i - WEB0]) : $<HTMLElement>(`[data-parada="${PARADAS[i].id}"] :is(h2, h3)`));

// -------------------------------------------------------------------- the webs

/** Each web's still, and the video of the one that shows. */
const videos: (HTMLVideoElement | null)[] = WEBS.map(() => null);
const pedidas = WEBS.map(() => false);
/** Everything still, on purpose or because this browser cannot say when a frame of a video has been painted. */
const ahorra = Boolean((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) || !('requestVideoFrameCallback' in HTMLVideoElement.prototype);
async function pideWeb(i: number) {
  if (pedidas[i] || !mundo) return;
  pedidas[i] = true;
  // decoded apart, so that no frame of a journey waits for it
  const foto = await fetch(`/caida/webs/${WEBS[i]}-${formato(vista())}.avif`).then((r) => r.blob()).then((b) => createImageBitmap(b)).catch(() => null);
  if (!foto) { setTimeout(() => { pedidas[i] = false; }, 4000); return; } // no signal: again in a while
  if (mundo && !mundo.hayWeb(i)) { mundo.ponWeb(i, foto, foto.width, foto.height); sucio = true; }
  foto.close();
}
/** A muted video whose frames go to the world, only when there is a new one. */
function cine(src: string, pon: (v: HTMLVideoElement) => void): HTMLVideoElement {
  const v = document.createElement('video');
  v.muted = v.loop = v.playsInline = true;
  v.preload = 'auto';
  v.src = src;
  if (PASO) return v;
  const cuadro = () => { if (mundo && v.videoWidth && !v.paused) pon(v); v.requestVideoFrameCallback(cuadro); };
  v.requestVideoFrameCallback(cuadro);
  return v;
}
function ponVideo(i: number): HTMLVideoElement {
  return (videos[i] = cine(`/caida/webs/${WEBS[i]}-${formato(vista())}.mp4`, (v) => { if (corre === i) mundo?.ponCine(i, v, v.videoWidth, v.videoHeight); }));
}
/** The web that shows, or that will when we arrive: only its video is loaded. */
const activa = () => (esWeb(aqui) ? aqui - WEB0 : -1);
/** The one whose video is running. */
let corre = -1;
/**
 * Each web arrives with its cover, still, and its video starts from the beginning (a second of that same cover) when the
 * journey is over and it is seen clean. Once it cannot be seen, it is its cover again.
 */
function cuidaWebs() {
  if (!mundo) return;
  const a = activa();
  if (a >= 0) void pideWeb(a);
  if (!viaje && a >= 0) WEBS.forEach((_, i) => void pideWeb(i)); // their names are there to be pressed
  else if (!viaje && esWeb(aqui + 1)) void pideWeb(aqui + 1 - WEB0);
  if (corre >= 0 && Math.abs(x[N.web + corre * 5]) >= 1) { const v = videos[corre]; mundo.quitaCine(corre); if (v && !PASO) { v.pause(); v.currentTime = 0; } corre = -1; }
  if (PASO || ahorra || quieto.matches) return;
  if (a >= 0 && !videos[a]) ponVideo(a);
  if (a >= 0 && !viaje && luego < 0 && corre !== a && mundo.hayWeb(a)) corre = a;
  videos.forEach((v, i) => {
    if (!v) return;
    if (i === corre && !document.hidden) { if (v.paused) void v.play().catch(() => {}); } // low power: its cover stays
    else if (!v.paused) v.pause();
  });
}

/**
 * The gust, only at «Quién soy». Its video is loaded when nothing of the page is waiting any more, wherever one is, so
 * that it is there on arriving. If one leaves in the middle of a gust and he stays in sight, it goes out half way there.
 */
function cuidaRafaga(dt: number) {
  if (!mundo || !rafaga) return;
  if (!PASO) {
    if (entrada >= FIN_ENTRADA && document.readyState === 'complete') rafaga.carga();
    rafaga.pasa(dt, { seVe: x[N.el] > 0.02, llegado: aqui === 1 && !viaje && entrada >= FIN_ENTRADA, sigue: aqui === 1 || (viaje !== null && viaje.t < viaje.dura / 2) });
  }
  mundo.cuantaRafaga = rafaga.cuanto;
}

// -------------------------------------------------------------------- the journeys

/** To a stop, from wherever we are, also in the middle of another journey. */
function ve(i: number) {
  luego = -1;
  if (i === aqui) { nombra(); return; }
  const web = esWeb(i);
  // it is opening on one web and another is chosen: as soon as it has opened
  if (web && enGolpe() && estalla!.t >= GOLPE) { luego = i; nombra(); return; }
  const ya = enGolpe() && estalla!.t < GOLPE ? estalla!.t : null;
  const antes = aqui;
  sentido = Math.sign(i - aqui) || sentido;
  aqui = i;
  recuerda();
  nombra();
  cuidaWebs();
  for (const c of cajas()) c.scrollTop = 0;
  if (quieto.matches || sinMundo) { funde(); return; }
  const vel = viaje ? rapidez(viaje, viaje.t) : x.map(() => 0);
  viaje = { ...sal(vista(), antes, x, vel, i, ya), t: 0 };
  desde = antes;
  if (web && ya === null) { if (estalla) resto = estalla; estalla = { t: 0 }; }
  // half gone, it goes on the way it was going, or undoes it
  if (x[N.nombre] >= 1) nombreVa = true; else if (x[N.nombre] <= 0) nombreVa = false;
  const j = viaje;
  llegaLetra = !nombreVa && i === 0 && !j.estalla ? Array.from({ length: 65 }, (_, q) => cuando(j, N.nombre, (q / 64 + 0.04) / 1.3)) : [];
}
function llega() {
  viaje = null;
  llegaLetra = [];
  x = reposo(vista(), aqui);
  respiro = RESPIRO;
  mideLetras();
  cuenta();
  if (luego >= 0) ve(luego);
}
const cuenta = () => { voz.textContent = (voz.dataset.dice as string).replace('{stop}', titular(aqui).textContent as string).replace('{n}', String(aqui + 1)).replace('{total}', String(PARADAS.length)); };
/** The same stops with less motion: one picture fades into the next. */
let fundiendo = 0;
function funde() {
  velo.classList.add('ya');
  clearTimeout(fundiendo);
  respiro = 9;
  fundiendo = window.setTimeout(() => {
    x = reposo(vista(), aqui);
    mundo?.ambienta(cuadro());
    pintaTodo();
    velo.classList.remove('ya');
    respiro = 0;
    cuenta();
  }, 180);
}
const libre = () => !viaje && respiro <= 0;
/** The focus goes to the title of the new place: that of a web, when it can be seen. */
function lleva(i: number) { if (esWeb(i) && i - WEB0 !== abierta) enfoca = true; else titular(i).focus({ preventScroll: true }); }
/** One stop forwards or backwards. */
function pasa(p: Paso) {
  if (!p) return;
  const i = Math.min(PARADAS.length - 1, Math.max(0, aqui + p));
  if (i === aqui) return;
  const dentro = (document.activeElement as HTMLElement | null)?.closest('[data-parada], .nombres');
  ve(i);
  if (dentro) lleva(i);
}

/**
 * The address: only the menu, the names of the webs and the links change it. The gestures and the keys do not, because
 * every time it changes the browser puts the system's arrow back; where they lead is kept apart (sitio.ts).
 */
const CAJON = `caida-lugares:${location.pathname}`; // each language keeps its own
const lugares: Lugares = (() => { try { return JSON.parse(sessionStorage.getItem(CAJON) ?? '{}') as Lugares; } catch { return {}; } })();
let clave = claveDe(history.state, location.hash);
function recuerda() {
  lugares[clave] = PARADAS[aqui].id;
  try { sessionStorage.setItem(CAJON, JSON.stringify(lugares)); } catch { /* private browsing: it only lasts as long as the page */ }
}
let claves = 0;
const nuevaClave = () => `${Date.now().toString(36)}-${claves++}`;
function apunta(url: string) {
  // the entry we leave gets a key, so that going back leads to where we were in it, and not to its address
  if (claveDe(history.state, '') === '') { clave = nuevaClave(); history.replaceState({ caida: clave }, ''); recuerda(); }
  clave = nuevaClave();
  history.pushState({ caida: clave }, '', url);
  sujetaFlecha();
}
/**
 * The safety net of the arrow: for a second and a half after the address changes, two pictures of the same arrow, that
 * only differ in one pixel that cannot be seen, take turns in every frame, so the browser has to put it again.
 */
let sujeta = 0;
function sujetaFlecha() {
  if (!matchMedia('(any-hover: hover) and (any-pointer: fine)').matches) return;
  const raiz = document.documentElement, ya = sujeta > 0;
  sujeta = performance.now() + 1500;
  if (ya) return;
  const turno = () => {
    if (performance.now() < sujeta) { raiz.classList.toggle('otra'); requestAnimationFrame(turno); } else { sujeta = 0; raiz.classList.remove('otra'); }
  };
  requestAnimationFrame(turno);
}

// -------------------------------------------------------------------- the clock

function pintaTodo() {
  pintaEscena();
  pintaPalabras();
  if (quieto.matches || sinMundo) pintaDatos(0);
  pintaPista();
  if (sinMundo) {
    $<HTMLElement>('.escena').style.opacity = x[N.fuera] === 0 ? '' : aqui === 1 ? (esAlto(vista()) ? '0.5' : '') : '0.32';
    const van = marcos(vista(), aqui);
    document.querySelectorAll<HTMLImageElement>('.marco img').forEach((m) => {
      const w = (WEBS as readonly string[]).indexOf(m.dataset.obra as string), r = van[w];
      if (r) { trae(m); const f = marcoWeb(vista()); Object.assign(m.style, { left: `${r.x - f.x}px`, top: `${r.y - f.y}px`, width: `${r.w}px`, height: `${r.h}px` }); }
      m.style.opacity = r ? '1' : '0';
    });
  }
  if (!mundo) return;
  mundo.dibuja(cuadro());
}
/** What the world has to know of this moment. */
function cuadro(): Cuadro {
  const v = vista(), T = viaje ? viaje.t / viaje.dura : 1, x0 = viaje?.t ?? 0;
  const aire = viaje && desde !== aqui && !enGolpe() ? soploDe(v, desde, aqui, T) : { rumbo: ultimo, nacen: 0 };
  ultimo = aire.rumbo;
  // no petal crosses the words: neither the ones that come nor, while they go, the ones that were there
  const letras = bloques.flatMap((b, i) => {
    const suya = deAqui(b), f = b.i === 0 ? (suya ? suave(0.8, 1, T) : 0) : Math.max(x[b.k], suya ? suave(0.35, 0.7, T) : 0);
    return f > 0.02 && cajasLetras[i] ? [{ ...cajasLetras[i], f, pasan: b.i < WEB0 }] : [];
  });
  const falta = llegaLetra.length ? (o: number) => { const q = Math.min(63.99, Math.max(0, o * 64)), i = Math.floor(q); return llegaLetra[i] + (llegaLetra[i + 1] - llegaLetra[i]) * (q - i) - x0; } : null;
  return {
    tiempo, luz: luzAhora(), x, viento, soplo, raton, pulsa, letras, estalla, resto,
    aire: { ...aire, rafaga: enGolpe() ? 0 : viento, cuantos: calma(v, aqui) },
    nombre: { va: nombreVa, frente: x[N.nombre] >= 1 ? (nombreVa ? -1 : 9) : x[N.nombre] <= 0 ? (nombreVa ? 9 : -1) : frente(), falta },
  };
}
let ultimo: [number, number, number] = [0.8, 0.25, 0.3];
function avanza(dt: number) {
  tiempo += dt;
  if (entrada < FIN_ENTRADA) {
    // the light waits for the world; the name and its accents do not
    const tope = mundo ? FIN_ENTRADA : E.luz;
    entrada = mundo && prisa ? FIN_ENTRADA : Math.min(tope, entrada + dt);
  }
  if (x[N.nombre] >= 1 && !viaje) pintaTildes(dt); else viajanTildes();
  if (estalla && (estalla.t += dt) >= FIN) estalla = null;
  if (resto && (resto.t += dt) >= FIN) resto = null;
  if (destello) destello.t += dt;
  if (pulsa) { pulsa.t += dt; if (pulsa.t > 3) pulsa = null; }
  respiro = Math.max(0, respiro - dt);
  let sopla = 0;
  if (viaje) {
    viaje.t += dt;
    if (viaje.t >= viaje.dura) llega();
    else {
      x = en(viaje, viaje.t);
      const T = viaje.t / viaje.dura;
      // the blow shakes the crown at once, and it calms down
      sopla = !enGolpe() ? (curva(T + 1e-3) - curva(T - 1e-3)) / 2e-3 / 1.78 : estalla!.t < GOLPE ? 0 : Math.exp((GOLPE - estalla!.t) / 0.3);
    }
  }
  viento += (sopla - viento) * (1 - Math.exp(-dt / 0.07));
  // the breeze never stops; a journey makes it a gust, forwards or backwards
  soplo += dt * (0.022 + 0.3 * viento * sentido);
  const k = 1 - Math.exp(-dt * 3.2);
  raton = { x: raton.x + (ratonQuiere.x - raton.x) * k, y: raton.y + (ratonQuiere.y - raton.y) * k };
  cuidaRafaga(dt);
  mundo?.avanza(dt, cuadro());
  pintaDestello();
  pintaDatos(dt);
  cuidaWebs();
  pintaTodo();
}

let antes = 0;
let lentos = 0;
let vistos = 0;
function bucle(ahora: number) {
  requestAnimationFrame(bucle);
  const dt = (ahora - antes) / 1000;
  antes = ahora;
  if (document.hidden || dt <= 0) return;
  if (quieto.matches) rafaga?.para(); // less motion, asked for in the middle of a gust
  if (quieto.matches && mundo?.cuantaRafaga) { mundo.cuantaRafaga = 0; sucio = true; }
  if (quieto.matches) { if (sucio) { sucio = false; cuidaWebs(); pintaTodo(); } return; }
  avanza(Math.min(dt, 0.1));
  // if this device cannot keep up, fewer pixels and fewer petals; never in the middle of a journey
  if (!mundo || entrada < FIN_ENTRADA || dt > 0.2) return;
  vistos++;
  if (dt > 0.0205) lentos++;
  if (vistos >= 75) {
    if (lentos > 26 && !viaje && mundo.calidad > 0.5) { mundo.calidad *= 0.82; mide(); }
    vistos = lentos = 0;
  }
}

// -------------------------------------------------------------------- what the visitor does

/** Any touch or key ends the entrance at once. */
function salta() { prisa = true; if (mundo && entrada < FIN_ENTRADA) { entrada = FIN_ENTRADA; pintaTildes(0); } }
const ampliada = () => (visualViewport?.scale ?? 1) > 1.01;
visualViewport?.addEventListener('resize', () => cuerpo.parentElement?.classList.toggle('ampliada', ampliada()));

/** The box of words we are in, when it still has something to show that way. */
function cabe(d: number): HTMLElement | null {
  const b = esWeb(aqui) ? suyas[aqui - WEB0] : bloques.find((q) => q.i === aqui)?.el;
  const c = b?.matches('.caja') ? b : b?.querySelector<HTMLElement>('.caja');
  if (!c || c.scrollHeight <= c.clientHeight + 2) return null;
  return d > 0 ? (c.scrollTop + c.clientHeight < c.scrollHeight - 1 ? c : null) : c.scrollTop > 0 ? c : null;
}
const rueda = new Rueda();
addEventListener('wheel', (e) => {
  if (e.ctrlKey || e.metaKey || ampliada()) return; // to enlarge the page, or to move over it
  e.preventDefault();
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  const d = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? vista().alto : 1);
  const c = libre() ? cabe(d) : null;
  if (c) c.scrollTop += d;
  const p = rueda.llega(e.timeStamp, d, libre() && !c);
  if (p) { salta(); pasa(p); }
}, { passive: false });

const dedo = new Dedo();
addEventListener('touchstart', (e) => {
  if (e.touches.length > 1 || ampliada()) { dedo.suelta(); return; }
  dedo.empieza(e.touches[0].clientX, e.touches[0].clientY, libre());
  toque = e.touches[0].clientY;
}, { passive: true });
let toque = 0;
addEventListener('touchmove', (e) => {
  if (e.touches.length > 1 || ampliada()) { dedo.suelta(); return; }
  const { clientX, clientY } = e.touches[0];
  if ((e.target as Element).closest('.largo') && cabe(toque - clientY)) { dedo.suelta(); return; } // the words move first
  if (e.cancelable) e.preventDefault();
  const p = dedo.mueve(clientX, clientY);
  if (p) { salta(); pasa(p); }
}, { passive: false });

const TECLAS: Record<string, Paso> = { ArrowDown: 1, ArrowRight: 1, PageDown: 1, ' ': 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1 };
addEventListener('keydown', (e) => {
  if (['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) return;
  salta();
  if (e.key === 'Escape') return;
  const en2 = e.target as Element;
  if (e.ctrlKey || e.metaKey || e.altKey || en2.closest('input, textarea, select') || (e.key === ' ' && en2.closest('button'))) return;
  const punta = e.key === 'Home' ? 0 : e.key === 'End' ? PARADAS.length - 1 : -1;
  const p = e.key === ' ' && e.shiftKey ? -1 : TECLAS[e.key];
  if (!p && punta < 0) return;
  e.preventDefault();
  if (e.repeat || !libre()) return;
  if (punta >= 0) { ve(punta); return; }
  const c = cabe(p);
  if (c) c.scrollBy({ top: p * c.clientHeight * 0.8 }); else pasa(p);
});

document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
  if (!a || a.matches('[data-contact]')) return;
  const i = paradaDe(a.hash);
  if (i < 0) return;
  e.preventDefault();
  if (i === aqui && luego < 0) return;
  salta();
  apunta(i === 0 ? location.pathname + location.search : a.hash);
  ve(i);
  lleva(i);
});
addEventListener('popstate', () => {
  clave = claveDe(history.state, location.hash);
  salta();
  ve(donde({ como: 'atras', clave, hash: location.hash, lugares }));
  recuerda();
  sujetaFlecha();
});
const señala = (a: HTMLAnchorElement) => menu.forEach((o) => o.classList.toggle('aqui', o === a));
menu.forEach((a) => {
  a.addEventListener('pointerenter', () => señala(a));
  a.addEventListener('focus', () => señala(a));
});

// with the keyboard or a screen reader, what takes the focus is brought into sight
document.addEventListener('focusin', (e) => {
  const b = bloques.find((q) => q.el.contains(e.target as Node));
  if (!b || deAqui(b)) return;
  const i = b.el === lista ? WEB0 + Math.max(0, suyas.findIndex((li) => li.contains(e.target as Node))) : b.i;
  salta();
  ve(i);
});
for (const z of [escenario, sala]) z.addEventListener('scroll', () => { z.scrollTop = z.scrollLeft = 0; });
document.addEventListener('visibilitychange', () => { if (document.hidden) rafaga?.espera(); });
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const v = vista();
  ratonQuiere = { x: (e.clientX / v.ancho) * 2 - 1, y: (e.clientY / v.alto) * 2 - 1 };
}, { passive: true });
addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  salta();
  const sobre = e.target as Element;
  if (quieto.matches) return;
  destello = { x: e.clientX, y: e.clientY, t: 0 };
  // petals, only over nothing: not on the words, the buttons, the webs or him
  const { clientX: px, clientY: py } = e, v = vista();
  const enCaja = (r: Rect | null) => r !== null && px > r.x - 8 && px < r.x + r.w + 8 && py > r.y - 8 && py < r.y + r.h + 8;
  const k = Math.exp(x[N.arbol + 2]), { lado, ...b } = terraza(x);
  const el = x[N.el] > 0.1 && enCaja({ x: b.x + 0.22 * lado, y: b.y + 0.16 * lado, w: 0.3 * lado, h: 0.5 * lado });
  const lleno = Boolean(sobre.closest('a, button, h1, h2, h3, p, dl, ol')) || el || marcos(v, aqui).some(enCaja);
  const copa = !lleno && Math.hypot((px - x[N.arbol]) / k / 1240, (py - x[N.arbol + 1]) / k / 660) < 1;
  if (lleno) return;
  pulsa = { x: px, y: py, t: 0, copa };
  for (let i = 0; i < 4; i++) { const a = -2.5 + i * 0.78 + 0.3 * Math.sin(px + i * 9), q = 150 + 60 * Math.sin(py + i * 5); mundo?.suelta({ x: px, y: py, tam: 5.4 + (i % 3), roja: i !== 2, vida: 0.3, ve: 0.9, v: [Math.cos(a) * q, Math.sin(a) * q, 0] }); }
});
// -------------------------------------------------------------------- it begins

async function empieza() {
  history.scrollRestoration = 'manual';
  cuerpo.classList.add('lista');
  const como = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
  aqui = donde({ como: como === 'reload' || como === 'back_forward' ? 'recarga' : 'abre', clave, hash: location.hash, lugares });
  recuerda();
  if (aqui > 0) entrada = FIN_ENTRADA - (quieto.matches ? 0 : 0.9); // the light comes, and one is there
  x = reposo(vista(), aqui);
  nombra();
  enmarca();
  pintaTildes(0);
  pintaTodo();
  if (quieto.matches) { entrada = FIN_ENTRADA; pintaTildes(9); }
  if (!PASO) requestAnimationFrame((t) => { antes = t; requestAnimationFrame(bucle); });
  document.documentElement.classList.add('anda'); // from here on the page is ours: nothing that breaks later takes it to pieces (Documento.tsx)
  let w = vista().ancho, h = vista().alto, f = escenario.clientHeight;
  addEventListener('resize', () => {
    const v = vista();
    if (v.ancho === w && v.alto === h && escenario.clientHeight === f) return;
    w = v.ancho; h = v.alto; f = escenario.clientHeight;
    requestAnimationFrame(() => { if (viaje) llega(); comido = -1; mide(); if (sinMundo) pintaTodo(); });
  });
  try {
    const movil = esAlto(vista());
    const [c] = await Promise.all([capas(movil), document.fonts.ready]);
    mundo = new Mundo(lienzo, c, { movil, captura: PASO });
    if (!ahorra) rafaga = new Rafaga(`/caida/img/rafaga${movil ? '-movil' : ''}.mp4`, (v) => mundo?.ponRafaga(v));
    mide();
    if (aqui > 0 || quieto.matches) mundo.ambienta({ ...cuadro(), luz: 1 });
    lienzo.addEventListener('webglcontextlost', () => { mundo = null; rafaga?.para(); lienzo.hidden = true; estampa(); if (viaje) llega(); pintaTodo(); });
    cuerpo.classList.add('viva');
  } catch (e) {
    console.warn('caida: still picture instead', e);
    entrada = FIN_ENTRADA;
    pintaTildes(9);
    lienzo.hidden = true;
    estampa();
    mide();
    if (viaje) llega();
    pintaTodo();
  }
}
if (process.env.NEXT_PUBLIC_E2E === '1') window.__caida = {
  avanza,
  estado: () => ({ viva: Boolean(mundo), entrada, parada: PARADAS[aqui].id, i: aqui, abierta, luego, viaja: Boolean(viaje), t: viaje?.t ?? null, libre: libre(), x, viento, petalos: mundo?.viento.vivos, estalla: estalla?.t ?? null, dpr, calidad: mundo?.calidad, pedidas: WEBS.filter((_, i) => pedidas[i]), videos: WEBS.filter((_, i) => videos[i]), corre, cine: corre >= 0 ? videos[corre]?.currentTime : null, rafaga: rafaga?.estado ?? null, caja: terraza(x) }),
  ve: (id) => ve(paradaDe(id)),
  pon: (o) => {
    if (o.entrada !== undefined) { entrada = o.entrada; pintaTildes(9); }
    if (o.parada !== undefined) { aqui = paradaDe(o.parada); viaje = null; llegaLetra = []; luego = -1; estalla = resto = null; viento = 0; x = reposo(vista(), aqui); nombra(); cuidaWebs(); nombreVa = true; mundo?.ambienta(cuadro()); pintaTodo(); }
  },
  // a frame of a web, for the films
  video: async (i, t) => {
    const v = videos[i] ?? ponVideo(i);
    if (v.readyState < 2) await new Promise((r) => { v.addEventListener('loadeddata', r, { once: true }); });
    v.currentTime = t % v.duration;
    await new Promise((r) => { v.addEventListener('seeked', r, { once: true }); });
    corre = i;
    mundo?.ponCine(i, v, v.videoWidth, v.videoHeight);
  },
  // a moment of the gust, or none, for the films
  rafaga: async (t) => { await rafaga?.fija(t); if (mundo) mundo.cuantaRafaga = rafaga?.cuanto ?? 0; pintaTodo(); },
  cubre: () => { if (!mundo) return 0; mundo.soloPetalos = true; pintaTodo(); const c = mundo.cubierto(); mundo.soloPetalos = false; return c; },
};
void empieza();

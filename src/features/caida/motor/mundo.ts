import type { WebId } from '@/content/webs';
import { encajar, esTelefono, marcoWeb, type Encaje, type Rect, type Vista } from '../encaje';
import { brillo, camara, DURA_ESTALLIDO, escena, estallido, GOLPE, Hojas, lanza, talla } from '../estallido';
import { WEBS } from '../recorrido';
import { N, suave, type Estado, terraza } from '../viaje';
import { dado, DETRAS, Viento, type Aire, type Grano } from '../viento';
import { BRILLO_F, CUADRO_F, EL_F, HOJA_F, HOJA_V, PANTALLA_V, PLANO_V, TERRAZA_F, WEB_F, WEB_V } from './shaders';

/**
 * The painted tree, alive: the picture in one full screen pass, the webs in their place, and the petals of the wind.
 * Plain WebGL2: the scene is a few programs, and a 3D library would weigh more than all its pictures on a phone.
 */
export interface Capas { arbol: TexImageSource; lejano: TexImageSource; mapa: TexImageSource; terraza: TexImageSource; yo: TexImageSource; reja: TexImageSource; petalos: TexImageSource }
export interface Cuadro {
  /** Seconds of the world's clock, and 0 to 1 of the light that wakes the tree. */
  tiempo: number;
  luz: number;
  /** Where everything is (viaje.ts), and how hard the wind of the journey shakes the crown, 0 to 1. */
  x: Estado;
  viento: number;
  /** The wind, added up. */
  soplo: number;
  /** The pointer, -1 to 1 from the centre. */
  raton: { x: number; y: number };
  /** A press: where, in CSS px, how long ago, and whether it was on the crown and lets petals go. */
  pulsa: { x: number; y: number; t: number; copa: boolean } | null;
  /** The wind here and now, and the words it goes round, in CSS px, each with how much it is there. */
  aire: Pick<Aire, 'rafaga' | 'rumbo' | 'cuantos' | 'nacen' | 'bordes' | 'vida' | 'reparte'>;
  letras: Aire['cajas'];
  /** The name: whether it is going (or coming), how far the front has got (0 to 1 and a little more) and, coming, the seconds left for each point. */
  nombre: { va: boolean; frente: number; falta: ((o: number) => number) | null };
  /** The explosion into a web: its seconds; and what still flies of the one before. */
  estalla: { t: number } | null;
  resto: { t: number } | null;
}
/** Where the part of a web that shows begins, when the frame is lower than its picture: 0 its top, 1 its foot. */
const ALINEA: Partial<Record<WebId, number>> = { 'le-tigre-cakes': 1, sakurai: 1 };
const ALINEA_TELEFONO: Partial<Record<WebId, number>> = { 'le-tigre-cakes': 0.4 };
/** Which part of the canvas each picture holds (edicion/exportar.mjs). */
const ZONAS = {
  ancho: { arbol: [0, 0, 3440, 2810], lejano: [400, -700, 4000, 3000] },
  movil: { arbol: [1690, 0, 1750, 2810], lejano: [400, -700, 4000, 3000] },
} as const;
/** Him, inside the square of the balcony: still, with the bars that pass in front of him already cut out (yo.test.ts). */
const YO = [280 / 1280, 210 / 1280, 400 / 1280, 640 / 1280] as const;
/** The most petals there can be, the wind's and the explosions'; and how many a web turns into. */
const TOPE = { ancho: { viento: 5200, estallido: 1040, web: 640 }, movil: { viento: 2800, estallido: 560, web: 260 } } as const;
class Programa {
  readonly p: WebGLProgram;
  private u = new Map<string, WebGLUniformLocation | null>();
  constructor(private gl: WebGL2RenderingContext, v: string, f: string) {
    const p = gl.createProgram();
    for (const [tipo, texto] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) {
      const s = gl.createShader(tipo) as WebGLShader;
      gl.shaderSource(s, texto);
      gl.compileShader(s);
      gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    }
    gl.bindAttribLocation(p, 0, 'aQ');
    gl.bindAttribLocation(p, 1, 'aP');
    gl.bindAttribLocation(p, 2, 'aG');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'program');
    this.p = p;
  }
  usa(valores: Record<string, number | readonly number[]>) {
    const gl = this.gl;
    gl.useProgram(this.p);
    for (const n in valores) {
      if (!this.u.has(n)) this.u.set(n, gl.getUniformLocation(this.p, n));
      const l = this.u.get(n) as WebGLUniformLocation | null;
      if (!l) continue;
      const x = valores[n];
      if (typeof x === 'number') gl.uniform1f(l, x);
      else if (x.length === 2) gl.uniform2f(l, x[0], x[1]);
      else if (x.length === 3) gl.uniform3f(l, x[0], x[1], x[2]);
      else gl.uniform4f(l, x[0], x[1], x[2], x[3]);
    }
  }
  texturas(t: Record<string, WebGLTexture>) {
    const gl = this.gl;
    let i = 0;
    for (const n in t) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t[n]);
      if (!this.u.has(n)) this.u.set(n, gl.getUniformLocation(this.p, n));
      gl.uniform1i(this.u.get(n) ?? null, i++);
    }
  }
}

export class Mundo {
  private gl: WebGL2RenderingContext;
  private vista: Vista = { ancho: 1, alto: 1 };
  private encaje: Encaje = encajar({ ancho: 1, alto: 1 });
  private movil: boolean;
  private p: Record<'cuadro' | 'brillo' | 'hoja' | 'terraza' | 'el' | 'web', Programa>;
  private t: Record<'arbol' | 'lejano' | 'mapa' | 'terraza' | 'yo' | 'reja' | 'petalos' | 'ruido', WebGLTexture>;
  private mallas: { pantalla: WebGLVertexArrayObject; hojas: WebGLVertexArrayObject };
  private webs: ({ t: WebGLTexture; w: number; h: number } | null)[] = WEBS.map(() => null);
  /** The video of the web that is there: apart from the stills, that are always whole. */
  private cine: { t: WebGLTexture; w: number; h: number; i: number } | null = null;
  /** The gust on him: the frame of its video that is seen, and how much of it over his still picture, 0 to 1. */
  private rafaga: WebGLTexture | null = null;
  cuantaRafaga = 0;
  private bufHojas: WebGLBuffer;
  private anchos = { arbol: 1, lejano: 1, yo: 1 };
  private celdaPx = 256;
  private indices = 0;
  private ruidoBytes = new Uint8Array(0);
  readonly viento: Viento;
  private hojas: Hojas;
  /** Places of the crown with petals; the points a web is torn at, in the order the front gets to them, and how many have gone; and those of the name, with whether each one is still ink. */
  private copa: { x: number; y: number }[];
  private hilos: Grano[] = [];
  private rotos = 0;
  private granos: Grano[] = [];
  private tinta = new Uint8Array(0);
  /** The height of the canvas: on phones, more than the picture's, under Safari's bar. */
  private fondo = 1;
  /** The share of what this device can take: 1, and less when it cannot keep up. */
  calidad = 1;
  /** Only the petals, on black: to measure how much they cover. */
  soloPetalos = false;

  constructor(readonly lienzo: HTMLCanvasElement, capas: Capas, o: { movil: boolean; captura?: boolean }) {
    const gl = lienzo.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: o.captura ?? false });
    if (!gl) throw new Error('no WebGL2');
    this.gl = gl;
    this.movil = o.movil;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.p = { cuadro: new Programa(gl, PANTALLA_V, CUADRO_F), brillo: new Programa(gl, PANTALLA_V, BRILLO_F), hoja: new Programa(gl, HOJA_V, HOJA_F), terraza: new Programa(gl, PLANO_V, TERRAZA_F), el: new Programa(gl, PLANO_V, EL_F), web: new Programa(gl, WEB_V, WEB_F) };
    this.anchos = { arbol: (capas.arbol as HTMLImageElement).naturalWidth, lejano: (capas.lejano as HTMLImageElement).naturalWidth, yo: (capas.yo as HTMLImageElement).naturalWidth };
    this.celdaPx = (capas.petalos as HTMLImageElement).naturalWidth / 4;
    this.t = {
      arbol: this.imagen(capas.arbol, true), lejano: this.imagen(capas.lejano, true), mapa: this.imagen(capas.mapa, false),
      terraza: this.imagen(capas.terraza, true), yo: this.imagen(capas.yo, true), reja: this.imagen(capas.reja, true), petalos: this.imagen(capas.petalos, true),
      ruido: this.ruido(),
    };
    const tope = TOPE[this.movil ? 'movil' : 'ancho'];
    this.viento = new Viento(tope.viento);
    this.hojas = new Hojas(tope.viento + tope.estallido);
    this.bufHojas = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufHojas);
    gl.bufferData(gl.ARRAY_BUFFER, this.hojas.d.byteLength, gl.DYNAMIC_DRAW);
    const [cuadrado, iCuadrado] = this.malla(1);
    const [petalo, iPetalo] = this.malla(2);
    this.indices = iPetalo.n;
    this.mallas = { pantalla: this.vao(cuadrado, iCuadrado.b, null), hojas: this.vao(petalo, iPetalo.b, this.bufHojas) };
    this.copa = this.siembra(capas.mapa);
  }

  /** A web's still. */
  ponWeb(i: number, f: TexImageSource, w: number, h: number) { if (!this.webs[i]) this.webs[i] = { t: this.imagen(f, !this.movil), w, h }; }
  hayWeb(i: number) { return this.webs[i] !== null; }
  /** A new frame of its video; and back to its still. */
  ponCine(i: number, f: TexImageSource, w: number, h: number) {
    if (!this.cine) this.cine = { t: this.imagen(f, !this.movil), w, h, i }; else this.pisa(this.cine.t, f, !this.movil);
    Object.assign(this.cine, { w, h, i });
  }
  quitaCine(i: number) { if (this.cine?.i === i) this.cine.i = -1; }
  /** A new frame of the gust. */
  ponRafaga(f: TexImageSource) { if (this.rafaga) this.pisa(this.rafaga, f, true); else this.rafaga = this.imagen(f, true); }
  private pisa(t: WebGLTexture, f: TexImageSource, mip: boolean) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  }

  private imagen(i: TexImageSource, mip: boolean): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, i);
    this.filtro(mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR, gl.LINEAR, gl.CLAMP_TO_EDGE);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  }
  private filtro(min: number, mag: number, borde: number) {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, borde);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, borde);
  }

  /** Soft noise that repeats without a seam. */
  private ruido(): WebGLTexture {
    const gl = this.gl;
    const N = 256;
    const suma = new Float32Array(N * N);
    const azar = dado(7);
    for (let c = 4, peso = 1; c <= 64; c *= 2, peso *= 0.5) {
      const v = Float32Array.from({ length: c * c }, azar);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fx = (x / N) * c, fy = (y / N) * c;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const sx = suave(0, 1, fx - x0), sy = suave(0, 1, fy - y0);
        const g = (i: number, j: number) => v[((y0 + j) % c) * c + ((x0 + i) % c)];
        suma[y * N + x] += peso * ((g(0, 0) * (1 - sx) + g(1, 0) * sx) * (1 - sy) + (g(0, 1) * (1 - sx) + g(1, 1) * sx) * sy);
      }
    }
    const b = new Uint8Array(N * N);
    for (let i = 0; i < b.length; i++) b[i] = Math.max(0, Math.min(255, ((suma[i] / 1.94 - 0.5) * 1.7 + 0.5) * 255));
    this.ruidoBytes = b;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, b);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    this.filtro(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR, gl.REPEAT);
    gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  }

  private malla(n: number): [Float32Array, { b: Uint16Array; n: number }] {
    const v: number[] = [];
    const i: number[] = [];
    for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) v.push((x / n) * 2 - 1, (y / n) * 2 - 1);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const a = y * (n + 1) + x;
      i.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1);
    }
    return [new Float32Array(v), { b: new Uint16Array(i), n: i.length }];
  }
  private vao(v: Float32Array, i: Uint16Array, hojas: WebGLBuffer | null): WebGLVertexArrayObject {
    const gl = this.gl;
    const a = gl.createVertexArray();
    gl.bindVertexArray(a);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, i, gl.STATIC_DRAW);
    if (hojas) {
      gl.bindBuffer(gl.ARRAY_BUFFER, hojas);
      for (const n of [1, 2]) { gl.enableVertexAttribArray(n); gl.vertexAttribPointer(n, 4, gl.FLOAT, false, 32, (n - 1) * 16); gl.vertexAttribDivisor(n, 1); }
    }
    gl.bindVertexArray(null);
    return a;
  }

  private lee(i: TexImageSource, w: number, h: number): Uint8ClampedArray {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x2 = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    x2.drawImage(i as CanvasImageSource, 0, 0, w, h);
    return x2.getImageData(0, 0, w, h).data;
  }
  /** The points a web is torn at, 0 to 1 of its sides, and when the front gets to each one: the same sum as its picture (shaders.ts, WEB_F). */
  private hila(alto: boolean): Grano[] {
    const azar = dado(27), r = (x: number, y: number) => this.ruidoBytes[((y * 256) & 255) * 256 + ((x * 256) & 255)] / 255 - 0.5;
    return Array.from({ length: TOPE[this.movil ? 'movil' : 'ancho'].web }, () => {
      const x = azar(), y = azar(), a = (alto ? y * 0.86 + x * 0.14 : x * 0.72 + y * 0.28) + 0.3 * r(x * 0.55, y * 0.42) + 0.1 * r(x * 2.7, y * 2.1);
      return { x, y, o: (a + 0.34) / 1.46 };
    }).sort((a, b) => a.o - b.o);
  }
  /** Where there are petals in the crown, in px of the painting: more of them where they hang over the air. */
  private siembra(mapa: TexImageSource): { x: number; y: number }[] {
    const w = 344, h = 281, m = this.lee(mapa, w, h), azar = dado(5), out: { x: number; y: number }[] = [];
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const q = m[(y * w + x) * 4], abajo = m[(Math.min(h - 1, y + 9) * w + x) * 4];
      if (q > 58 && azar() < (abajo < 90 ? 1 : 0.55)) out.push({ x: (x + azar()) * 10, y: (y + azar()) * 10 });
    }
    return out;
  }

  /** The size of the screen, and the points the name is made of (CSS px). */
  mide(vista: Vista, o: { dpr: number; fondo: number; nombre: readonly Grano[] }) {
    this.vista = vista;
    this.encaje = encajar(vista);
    this.fondo = o.fondo;
    this.lienzo.width = Math.round(vista.ancho * o.dpr);
    this.lienzo.height = Math.round(o.fondo * o.dpr);
    this.granos = [...o.nombre];
    this.tinta = new Uint8Array(this.granos.length).fill(2); // nobody knows yet
    this.viento.libera();
    this.hilos = this.hila(this.encaje.alto);
  }

  /** The world goes on `dt` seconds: the wind, what comes loose in it and what it brings. */
  avanza(dt: number, c: Cuadro) {
    const { x } = c, { vista: v, viento: w } = this, u = Math.sqrt(v.ancho * v.alto) / 1138, k = Math.exp(x[N.arbol + 2]);
    const cajas: (Rect & { f: number; plano?: boolean; pasan?: boolean })[] = [...c.letras];
    WEBS.forEach((_, i) => {
      const q = N.web + i * 5, f = 1 - suave(0, 0.08, Math.abs(x[q]));
      if (f > 0) cajas.push({ x: x[q + 1] - x[q + 3] / 2, y: x[q + 2] - x[q + 4] / 2, w: x[q + 3], h: x[q + 4], f: c.estalla && c.estalla.t < GOLPE ? 0 : f, plano: true });
    });
    const { lado, ...b } = this.suCaja(c);
    if (x[N.el] > 0.05) cajas.push({ x: b.x + 0.24 * lado, y: b.y + 0.15 * lado, w: 0.25 * lado, h: 0.5 * lado, f: x[N.el] * (1 - Math.min(1, 1.6 * w.sopla)) });
    // the explosion draws the air of the place to its point, and then blows the new one away from it
    const e = c.estalla?.t ?? 9, tira = e < GOLPE ? -2.6 * (e / GOLPE) ** 1.5 : e < DURA_ESTALLIDO ? 0.8 * Math.exp((GOLPE - e) / 0.35) * (1 - suave(1, DURA_ESTALLIDO, e)) : 0, m = marcoWeb(v);
    const poco = 0.5 + 0.5 * this.calidad;
    const aire: Aire = {
      ...c.aire, cuantos: c.luz > 0.6 ? c.aire.cuantos * poco : 0, nacen: c.aire.nacen * poco, vista: v, arbol: { x: x[N.arbol], y: x[N.arbol + 1], k }, copa: this.copa, cajas,
      ...(tira && { centro: { x: m.x + m.w / 2, y: m.y + m.h / 2, q: tira } }),
    };
    w.paso(dt, aire);
    // in the blow, when everything is dark, the air of the next place takes the place of the old one
    if (e >= GOLPE && e - dt < GOLPE) { w.vacia(); w.puebla(aire); }
    this.sueltaNombre(c.nombre, u);
    this.rasga(c, u);
  }
  /** Where his balcony is, a little nearer than the rest: it moves with the pointer. */
  private suCaja({ x, raton }: Pick<Cuadro, 'x' | 'raton'>) {
    const { lado, ...b } = terraza(x), cerca = Math.min(1, Math.max(0, (lado / this.encaje.e - 500) / 500)) * x[N.el];
    return { x: b.x - raton.x * 5 * (1 + cerca), y: b.y - raton.y * 3 * (1 + cerca), lado, cerca };
  }
  /** A web leaves with the wind: each point of the front that goes over it is a petal from then on. */
  private rasga({ x, estalla }: Cuadro, u: number) {
    const i = estalla ? -1 : WEBS.findIndex((_, w) => x[N.web + w * 5] > 0 && x[N.web + w * 5] < 1);
    if (i < 0) { this.rotos = 0; return; }
    const [fase, cx, cy, w, h] = x.slice(N.web + i * 5), { hilos } = this;
    for (; this.rotos < hilos.length && hilos[this.rotos].o <= fase; this.rotos++) {
      const q = hilos[this.rotos], n = this.rotos, r = (n * 0.618) % 1, s = 0.85 + 0.4 * ((n * 0.754) % 1);
      this.viento.nace({ x: cx + (q.x - 0.5) * w, y: cy + (q.y - 0.5) * h, s, tam: (u * (5.6 + 6.4 * r ** 1.5)) / s, roja: n % 2 === 0, ve: 0.9, clase: 2, v: [-60 * u, -50 * u, 0] });
    }
  }
  /** Each point of the name is ink until the front gets to it; then, a petal of the wind. And back. */
  private sueltaNombre(n: Cuadro['nombre'], u: number) {
    const { granos, tinta, viento: w } = this, esta = (o: number) => (n.va ? o > n.frente : o < n.frente);
    if (n.falta) for (const g of w.llama(granos, n.falta)) tinta[g.grano] = 1; else w.libera();
    for (let i = 0; i < granos.length; i++) {
      const si = esta(granos[i].o);
      if (tinta[i] === 1 && !si && !(n.falta && n.falta(granos[i].o) < 0.05)) {
        const s = 0.8 + 0.45 * ((i * 0.754) % 1);
        w.nace({ x: granos[i].x, y: granos[i].y, s, tam: (u * (5.6 + 5.6 * ((i * 0.618) % 1) ** 1.6)) / s, roja: false, ve: 0.8, clase: 2 });
      }
      tinta[i] = si ? 1 : n.falta && tinta[i] === 1 ? 1 : 0;
    }
  }
  /** A few petals from a press, or an accent of the name: where, how large (px) and how fast. */
  suelta(o: Parameters<Viento['nace']>[0]) { this.viento.nace(o); }
  /** To be somewhere without having got there: the air of the place, already going. */
  ambienta(c: Cuadro, s = 7) { this.viento.vacia(); for (let i = 0; i < s * 20; i++) this.avanza(0.05, c); }

  dibuja(c: Cuadro) {
    const gl = this.gl;
    const { x, luz } = c, { vista: v, encaje: en } = this;
    const alto = en.alto, zona = ZONAS[this.movil ? 'movil' : 'ancho'];
    // the explosion: the camera, and how much of the scene can be seen
    const e = c.estalla?.t ?? 9, golpe = e >= GOLPE, m = marcoWeb(v), centro = [m.x + m.w / 2, m.y + m.h / 2], q0 = talla(v);
    const cam = c.estalla ? camara(e, q0) : { s: 1, dx: 0, dy: 0 }, ve = c.estalla ? escena(e) : 1;
    const X = (px: number) => centro[0] + (px - centro[0]) * cam.s + cam.dx, Y = (py: number) => centro[1] + (py - centro[1]) * cam.s + cam.dy;
    const k0 = Math.exp(x[N.arbol + 2]), k = k0 * cam.s, lejos = en.e / k0, tx = X(x[N.arbol]), ty = Y(x[N.arbol + 1]);
    const { lado, cerca, x: cx, y: cy } = this.suCaja(c), caja = [cx, cy, lado];
    const copa = c.pulsa?.copa ? { x: (c.pulsa.x - x[N.arbol]) / k0 + 2500, y: (c.pulsa.y - x[N.arbol + 1]) / k0 + 805 } : null;
    const comun = {
      uTree: [tx, ty, k, lejos], uVista: [v.ancho, this.fondo], uMedio: v.alto / 2, uSoplo: c.soplo, uTiempo: c.tiempo,
      uAgita: 1.1 * c.viento + 0.5 * suave(1.02, 2.2, lejos), uGolpe: copa && c.pulsa ? [copa.x, copa.y, 1, c.pulsa.t] : [0, 0, 0, 0], uDpr: this.lienzo.width / v.ancho, uCam: [cam.s, X(0), Y(0)],
    };
    gl.viewport(0, 0, this.lienzo.width, this.lienzo.height);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.mallas.pantalla);
    // the petals, all of them, from the farthest to the nearest, and over them the burst
    const { hojas } = this;
    hojas.n = 0;
    const detras = this.viento.escribe(hojas, DETRAS, x[N.el] > 0.05 ? { x: caja[0] + 0.27 * lado, y: caja[1] + 0.13 * lado, w: 0.19 * lado, h: 0.2 * lado } : undefined), delante = hojas.n;
    const letras = c.letras.filter((b) => b.f > 0.5);
    if (c.resto) estallido(c.resto.t, v, letras, hojas);
    if (c.estalla) estallido(e, v, letras, hojas);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufHojas);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, hojas.d, 0, hojas.n * 8);
    const vuelan = (de: number, a: number, metralla = false) => {
      if (a <= de) return;
      gl.bindVertexArray(this.mallas.hojas);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufHojas);
      for (const n of [1, 2]) gl.vertexAttribPointer(n, 4, gl.FLOAT, false, 32, de * 32 + (n - 1) * 16);
      this.p.hoja.usa({ ...comun, uCeldaPx: this.celdaPx, uLuz: luz, uVe: metralla ? 1 : ve, uMetralla: metralla ? 1 : 0, ...(metralla && { uCam: [1, cam.dx, cam.dy] }) });
      this.p.hoja.texturas({ uPetalos: this.t.petalos });
      gl.drawElementsInstanced(gl.TRIANGLES, this.indices, gl.UNSIGNED_SHORT, 0, a - de);
      gl.bindVertexArray(this.mallas.pantalla);
    };
    const una = WEBS.findIndex((_, i) => Math.abs(x[N.web + i * 5]) < 1);
    const luzWeb = una < 0 ? 0 : 1 - suave(0, 0.8, Math.abs(x[N.web + una * 5]));
    if (this.soloPetalos) { gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); } else {
      const fuera = x[N.fuera];
      this.p.cuadro.usa({ ...comun, uZona: zona.arbol, uLejania: suave(0.02, 0.4, fuera), uFuera: suave(0, 0.5, fuera), uSinPie: x[N.pie], uLuz: luz, uSombra: 1 - ve, uLejos: 0.5 * cerca, uNivel: [this.nivel('arbol', k), this.nivel('lejano', k)], uHalo: [X(caja[0] + 0.36 * lado), Y(caja[1] + 0.33 * lado), lado * 0.62 * cam.s, lado * 0.52 * cam.s], uHaloF: luz * x[N.el], uMarco: [X(centro[0]), Y(centro[1]), (m.w / 2) * cam.s, (m.h / 2) * cam.s], uMarcoF: luz * luzWeb });
      this.p.cuadro.texturas({ uArbol: this.t.arbol, uLejano: this.t.lejano, uMapa: this.t.mapa, uRuido: this.t.ruido });
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }
    if (luz <= 0) return;
    gl.enable(gl.BLEND);
    vuelan(0, detras);

    // he and his balcony, always whole: behind the web that leaves, and there when it opens
    if (!this.soloPetalos && x[N.el] > 0) {
      // his picture is cut at the foot and on the right: that shows when it does not stand on the edge of the screen
      const pie = alto ? 1 : Math.max(suave(0, 30, v.alto - Y(caja[1] + lado)), c.estalla && !golpe ? suave(0, 0.5, e / GOLPE) : 0);
      const plano = { ...comun, uCaja: caja, uLuz: luz, uPie: pie, uCorta: suave(0, 24, v.ancho - X(caja[0] + lado)), uBrillo: ve };
      this.p.terraza.usa({ ...plano, uTrozo: [0, 0, 1, 1] });
      this.p.terraza.texturas({ uImagen: this.t.terraza });
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
      // the still picture and the video at the same sharpness, whatever his size
      const uNivel = Math.max(0, Math.log2(this.anchos.yo / (YO[2] * lado * (this.lienzo.width / this.vista.ancho))));
      this.p.el.usa({ ...plano, uTrozo: YO, uNivel, uCuanto: this.rafaga ? this.cuantaRafaga : 0 });
      this.p.el.texturas({ uImagen: this.t.yo, uReja: this.t.reja, uVideo: this.rafaga ?? this.t.yo });
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }

    // the web, in its place, over everything: the explosion throws it from the point, and it leaves in petals
    const { z, hay, calor } = c.estalla && golpe ? lanza(e) : { z: 1, hay: 1, calor: 0 };
    WEBS.forEach((w, i) => {
      const q = N.web + i * 5, foto = this.cine?.i === i ? this.cine : this.webs[i], fase = x[q];
      if (!foto || Math.abs(fase) >= 1) return;
      const ancho = x[q + 3], h = x[q + 4];
      const corte = [Math.min(1, (ancho / h) * (foto.h / foto.w)), Math.min(1, (foto.w / foto.h) * (h / ancho))];
      const t = (1 - 0.03 * Math.abs(fase)) * z, medios = [(ancho / 2) * t, (h / 2) * t], negro = this.soloPetalos ? 0 : 1;
      this.p.web.usa({ ...comun, ...(golpe && { uCam: [1, cam.dx, cam.dy] }), uWeb: [x[q + 1], x[q + 2], ...medios], uLados: medios, uCorte: corte, uDonde: [0, (1 - corte[1]) * ((esTelefono(v) ? ALINEA_TELEFONO : ALINEA)[w] ?? 0)], uFase: fase, uAlto: alto ? 1 : 0, uBrillo: negro * (golpe ? 1 : ve), uHay: hay, uCalor: negro * calor });
      this.p.web.texturas({ uImagen: foto.t, uRuido: this.t.ruido });
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    });
    vuelan(detras, delante);
    // the light of the point is behind what bursts from it, and in front of what falls into it
    if (golpe) this.brilla(comun, c, centro, q0);
    vuelan(delante, hojas.n, true);
    if (!golpe) this.brilla(comun, c, centro, q0);
  }
  private brilla(comun: Record<string, number | readonly number[]>, c: Cuadro, centro: readonly number[], q: number) {
    const [a, b] = c.estalla ? brillo(c.estalla.t, q) : [];
    if (this.soloPetalos || !a || a.i + b.i < 0.004) return;
    this.p.brillo.usa({ ...comun, uLuces: [a.i, a.r, b.i, b.r], uCentro: centro });
    this.gl.drawElements(this.gl.TRIANGLES, 6, this.gl.UNSIGNED_SHORT, 0);
  }

  /** The share of the screen under petals, 0 to 1, in the last picture drawn with `soloPetalos`. */
  cubierto(): number {
    const gl = this.gl, w = this.lienzo.width, h = this.lienzo.height;
    const b = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
    let n = 0;
    for (let i = 0; i < b.length; i += 4) if (b[i] + b[i + 1] + b[i + 2] > 36) n++;
    return n / (w * h);
  }

  private nivel(cual: 'arbol' | 'lejano', k: number): number {
    const zona = ZONAS[this.movil ? 'movil' : 'ancho'][cual];
    return Math.max(0, Math.log2(this.anchos[cual] / zona[2] / (k * (this.lienzo.width / this.vista.ancho))));
  }
}

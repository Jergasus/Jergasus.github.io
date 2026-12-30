/**
 * «La caída»: how the painted canvas sits on the screen. Everything in the scene is measured in pixels of the big
 * canvas (3440 x 2810); `e` is what one of them takes on screen, in CSS px, on the plane of the picture (z = 0).
 * x goes right, y down and z towards the visitor.
 */
/** `datos`, on phones: what his words take from the foot of the screen in «Quién soy». */
export interface Vista { ancho: number; alto: number; datos?: number }
export interface Punto { x: number; y: number; z: number }

export const LIENZO = { ancho: 3440, alto: 2810 } as const;
/** The camera's distance to the picture on the title. */
export const D = 2200;
/** Where the light is, behind the crown, and the trunk's axis. */
export const LUZ = { x: 2500, y: 805 } as const;
export const TRONCO = 2515;
/** The terrace stands nearer than the tree. */
export const Z_TERRAZA = 360;
/** What the painting leaves to the words at the foot of a phone, on the title and at the end, in CSS px (caida.css, `--arriba`). */
export const PIE = 312;

export const esAlto = (v: Vista) => v.ancho / v.alto <= 4 / 5;
/** A phone held upright, not a tablet: at the four webs, the web rules (owner, 2026-12-28). The same line as in caida.css. */
export const esTelefono = (v: Vista) => esAlto(v) && v.ancho < 600;

export interface Encaje {
  alto: boolean;
  e: number;
  D: number;
  /** The camera on the title. */
  titulo: Punto;
  /** The square picture of the balcony, in the scene: its top left corner and its side. */
  terraza: Punto & { lado: number };
}

export function encajar(v: Vista): Encaje {
  const alto = esAlto(v);
  const e = alto ? v.ancho / 1500 : Math.max(v.ancho / 3000, v.alto / 1875);
  const arriba = alto ? Math.min(0, v.alto - PIE - 1925 * e) : -300 * e;
  const izquierda = alto ? 0.46 * v.ancho - TRONCO * e : v.ancho - LIENZO.ancho * e;
  const titulo = { x: (v.ancho / 2 - izquierda) / e, y: (v.alto / 2 - arriba) / e, z: D };
  // on the title, in screen px: the approved square; on phones 20 % smaller, standing on the same line
  const lado = (alto ? 745 * 0.8 : 482) * e;
  const derecha = v.ancho;
  const suelo = alto ? arriba + (1235 + 745 * 0.72) * e + lado * 0.28 : v.alto;
  const k = (e * D) / (D - Z_TERRAZA);
  const mundo = (sx: number, sy: number) => ({ x: titulo.x + (sx - v.ancho / 2) / k, y: titulo.y + (sy - v.alto / 2) / k });
  return { alto, e, D, titulo, terraza: { ...mundo(derecha - lado, suelo - lado), z: Z_TERRAZA, lado: lado / k } };
}

/** What the tabs of the top take on a phone, and there the four names and the words of a web, in CSS px. */
export const PESTANAS = 62;
export const NOMBRES = 48;
export const LETRAS = 194;
export interface Rect { x: number; y: number; w: number; h: number }
/** On a phone: the margin of the web; what goes under it (its names, its words and the edge); and the strip above it, where the crown looks out. */
export const MARGEN = 16;
/** A line more where the words are narrow (caida.css, the same 359.9 px). */
export const bajoWeb = (v: Vista) => (v.ancho < 360 ? 219 : 197);
const copa = (v: Vista) => Math.min(60, Math.max(36, 0.068 * v.alto));
/** The sides of the pictures of the webs that a phone shows: the frame is never taller than them. */
export const RETRATO = 800 / 1110;
/** Which of its pictures and films a screen shows: `<id>-ancho`, `<id>-movil` (an upright tablet) or `<id>-telefono`. */
export const formato = (v: Vista) => (esTelefono(v) ? 'telefono' : esAlto(v) ? 'movil' : 'ancho');
/** Where every web shows. On phones, as large as it can be; on an upright tablet, two thirds of the width, and above it room for the whole crown. */
export function marcoWeb(v: Vista): Rect {
  if (esTelefono(v)) {
    const w = v.ancho - 2 * MARGEN, pie = v.alto - bajoWeb(v), h = Math.min(w / RETRATO, pie - copa(v));
    return { x: MARGEN, y: pie - h, w, h };
  }
  if (!esAlto(v)) {
    const bajo = v.alto < 480, w = Math.min((bajo ? 0.46 : 0.6) * v.ancho, (v.alto - (bajo ? 116 : 215)) * 1.6), h = w / 1.6;
    return { x: v.ancho - w - Math.min(110, Math.max(28, 0.05 * v.ancho)), y: bajo ? 84 : v.alto / 2 + 12 - h / 2, w, h };
  }
  const w = Math.min(0.69 * v.ancho, 460);
  const pie = v.alto - 16 - LETRAS - NOMBRES - 12;
  const h = Math.min(w / 0.72, pie - PESTANAS - Math.max(62, 0.13 * v.alto));
  return { x: (v.ancho - w) / 2, y: pie - h, w, h };
}

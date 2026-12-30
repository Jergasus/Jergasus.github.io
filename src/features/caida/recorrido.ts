import { webs, type WebId } from '@/content/webs';

/**
 * The way through the site: seven stops, and between any two of them one journey that always lasts the same. A film that
 * the visitor moves on, one gesture at a time.
 */
export type Parte = 'inicio' | 'quien-soy' | 'mis-webs' | 'contacto';
/** The webs, in their order: a stop each (content/webs.ts). */
export const WEBS: readonly WebId[] = webs.map((w) => w.id);

export interface Parada { id: string; parte: Parte }
export const PARADAS: readonly Parada[] = [
  { id: 'titulo', parte: 'inicio' },
  { id: 'quien-soy', parte: 'quien-soy' },
  ...WEBS.map((id): Parada => ({ id, parte: 'mis-webs' })),
  { id: 'contacto', parte: 'contacto' },
];
/** The stop of the first web; the others come after it. */
export const WEB0 = 2;
export const esWeb = (i: number) => i >= WEB0 && i < WEB0 + WEBS.length;
export const parada = (i: number): Parada => PARADAS[Math.min(PARADAS.length - 1, Math.max(0, i))];
/** The stops there were, and the one where each of them is now. */
const ANTIGUAS: Record<string, string> = { 'tu-negocio': 'contacto', pasos: 'contacto', retrato: 'quien-soy' };
/** The stop an address leads to: its own, or the first one of its part. -1 when there is none. */
export function paradaDe(donde: string): number {
  const escrita = donde.replace(/^#/, ''), id = ANTIGUAS[escrita] ?? escrita;
  if (!id) return 0;
  const i = PARADAS.findIndex((p) => p.id === id);
  return i >= 0 ? i : PARADAS.findIndex((p) => p.parte === id);
}

/** Seconds of a journey, near or far, and of the breath before the next gesture counts. */
export const DURA = 2.8;
export const RESPIRO = 0.18;
/** To the title and out of it, longer: the name takes its time to go in petals, and to come back. */
export const duraDe = (de: number, a: number) => (de === 0 || a === 0 ? 3.7 : DURA);

const recorta = (x: number) => Math.min(1, Math.max(0, x));
/** The one curve of the site: the push of the wind. It answers at once, softly, and takes twice as long to settle. */
export function curva(t: number): number {
  const x = recorta(t);
  return x * x * (6 - 8 * x + 3 * x * x);
}

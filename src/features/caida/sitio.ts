import { paradaDe } from './recorrido';

/**
 * Where one was. The gestures never touch the address (when it changes, the browser puts the system's arrow back): the
 * stop of each entry of the history is kept apart, by its key.
 */
export type Lugares = Record<string, string>;
export const claveDe = (estado: unknown, hash: string): string => {
  const c = (estado as { caida?: unknown } | null)?.caida;
  return typeof c === 'string' ? c : hash;
};
/** `abre`, a link or a typed address: it rules. `recarga`: where one was. `atras`, also forwards: the place one left there. */
export function donde(o: { como: 'abre' | 'recarga' | 'atras'; clave: string; hash: string; lugares: Lugares }): number {
  const suya = Math.max(0, paradaDe(o.hash)), escrita = o.como === 'atras' && o.clave.startsWith('#');
  if (o.como === 'abre' || escrita) return suya;
  const suyo = o.lugares[o.clave], i = suyo ? paradaDe(suyo) : -1;
  return i >= 0 ? i : suya;
}

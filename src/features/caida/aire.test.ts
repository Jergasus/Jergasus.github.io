import { describe, expect, it } from 'vitest';
import { calma, soplo } from './aire';
import { DURA, duraDe, PARADAS } from './recorrido';

const V = { ancho: 1440, alto: 900 }, M = { ancho: 375, alto: 812 };
const total = (v: typeof V, de: number, a: number) => { let n = 0; for (let t = 0; t < 1; t += 0.002) { const s = soplo(v, de, a, t); n += (s.nacen + (s.bordes ?? 0)) * 0.002 * duraDe(de, a); } return n; };
/** How long the wave of petals lasts, of the whole journey: `poco` gives n for each second of it. */
const ESCALA = (a: number, b: number) => (a === 0 && b === 1 ? 0.74 : 0.6);
describe('how many petals there are', () => {
  it('a third of the ones of 7dc2432, or fewer', () => {
    expect(total(V, 0, 1)).toBeLessThanOrEqual(0.335 * 10600 * 0.47 * DURA);
    expect(total(M, 0, 1)).toBeLessThanOrEqual(0.335 * 3700 * 0.47 * DURA);
    expect(total(V, 1, 0)).toBeLessThanOrEqual(0.335 * 3200 * 0.42 * DURA);
    expect(total(V, 5, 6)).toBeLessThanOrEqual(0.335 * 4200 * 0.58 * DURA);
    expect(total(V, 0, 1)).toBeGreaterThan(1000);
    const n = (v: typeof V, a: number, b: number) => Math.round(total(v, a, b) / duraDe(a, b));
    for (const [v, a, b, son] of [[V, 0, 1, 1100], [M, 0, 1, 400], [V, 1, 0, 430], [V, 5, 0, 430], [V, 6, 0, 430], [M, 1, 0, 181]] as const) expect(Math.abs(n(v, a, b) / son / ESCALA(a, b) - 1), `${a} to ${b}`).toBeLessThan(0.04);
  });
  it('few when it is calm', () => {
    expect([calma(V, 2), calma(M, 2), calma(V, 1), calma(M, 1)]).toEqual([1200, 510, 130, 50]);
    PARADAS.forEach((_, i) => { if (i < 2 || i > 5) expect(calma(V, i)).toBeLessThanOrEqual(455); });
  });
  it('only on the way to who I am, the ones of the tree have a short life, each its own', () => {
    for (const v of [V, M]) { expect(soplo(v, 0, 1, 0.3).vida).toEqual([1.1, 2.8]); for (const [a, b] of [[0, 6], [5, 6], [1, 0], [2, 1]]) expect(soplo(v, a, b, 0.3).vida).toBeUndefined(); }
  });
  it('none comes in at a blow: every journey brings them little by little, and little by little they are over', () => {
    for (const v of [V, M]) for (const [de, a] of [[0, 1], [1, 0], [5, 6], [1, 6], [2, 1], [6, 0], [0, 6]] as const) {
      const s = Array.from({ length: 401 }, (_, i) => { const q = soplo(v, de, a, i / 400); return q.nacen + (q.bordes ?? 0); }), mas = Math.max(...s);
      expect(s[0]).toBe(0); expect(s[400]).toBe(0); expect(mas).toBeGreaterThan(0);
      s.forEach((n, i) => { if (i) expect(Math.abs(n - s[i - 1]) / mas, `${de} to ${a}, ${i / 400}`).toBeLessThan(0.03); });
    }
  });
});

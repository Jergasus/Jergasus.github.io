import { describe, expect, it } from 'vitest';
import { curva, DURA, duraDe, esWeb, parada, PARADAS, paradaDe, RESPIRO, WEB0, WEBS } from './recorrido';

describe('the seven stops', () => {
  it('are the ones of the brief, in their order', () => {
    expect(PARADAS.map((p) => p.id)).toEqual(['titulo', 'quien-soy', 'le-tigre-cakes', 'sakurai', 'jv-tournaments', 'questday', 'contacto']);
  });
  it('give each of the four webs its own, one after another', () => {
    expect(WEBS).toEqual(['le-tigre-cakes', 'sakurai', 'jv-tournaments', 'questday']);
    WEBS.forEach((w, i) => expect(paradaDe(w)).toBe(WEB0 + i));
    expect(PARADAS.map((_, i) => esWeb(i))).toEqual([false, false, true, true, true, true, false]);
  });
  it('are found by the address of the menu', () => {
    expect(parada(paradaDe('#mis-webs')).id).toBe('le-tigre-cakes');
    expect(parada(paradaDe('#quien-soy')).id).toBe('quien-soy');
    expect(parada(paradaDe('sakurai')).id).toBe('sakurai');
    expect(paradaDe('#inicio')).toBe(0);
    expect(paradaDe('')).toBe(0);
    // the addresses that no longer have a stop of their own
    for (const [vieja, hoy] of [['#tu-negocio', 'contacto'], ['#pasos', 'contacto'], ['#retrato', 'quien-soy']]) expect(parada(paradaDe(vieja)).id).toBe(hoy);
    for (const no of ['#no-existe', '#cuatro-mas', '#rally-voley', '#los-3-toboganes', '#demo-3d']) expect(paradaDe(no)).toBe(-1);
  });
});

describe('the curve of every journey', () => {
  it('goes from one end to the other and never back', () => {
    expect(curva(0)).toBe(0);
    expect(curva(1)).toBeCloseTo(1, 12);
    expect(curva(-1)).toBe(0);
    expect(curva(2)).toBeCloseTo(1, 12);
    for (let t = 0.01; t <= 1; t += 0.01) expect(curva(t)).toBeGreaterThan(curva(t - 0.01));
  });
  it('starts and stops with no speed, and brakes more softly than it starts', () => {
    const v = (t: number) => (curva(t + 1e-4) - curva(t - 1e-4)) / 2e-4;
    expect((curva(1e-4) - curva(0)) / 1e-4).toBeLessThan(0.002);
    expect(v(0.998)).toBeLessThan(0.001);
    expect(v(0.9)).toBeLessThan(v(0.1));
  });
  it('has moved something you can see before 100 ms', () => {
    // a journey carries the tree some 500 px: more than one of them
    expect(curva(0.1 / DURA) * 500).toBeGreaterThan(2);
  });
  it('lasts between 2.5 and 3 seconds, and the breath after it is short', () => {
    expect(DURA).toBeGreaterThanOrEqual(2.5);
    expect(DURA).toBeLessThanOrEqual(3);
    // the name takes its time to go, and to come back
    expect([duraDe(0, 1), duraDe(1, 0), duraDe(6, 0), duraDe(5, 6), duraDe(2, 1)]).toEqual([3.7, 3.7, 3.7, DURA, DURA]);
    expect(RESPIRO).toBeLessThanOrEqual(0.25);
  });
});

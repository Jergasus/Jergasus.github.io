import { describe, expect, it } from 'vitest';
import { bajoWeb, encajar, formato, marcoWeb, PESTANAS, RETRATO } from './encaje';
import { duraDe, esWeb, PARADAS, WEB0, WEBS } from './recorrido';
import { DURA_ESTALLIDO, GOLPE } from './estallido';
import { clave, en, estallan, N, rapidez, reposo, sal, type Estado, type Viaje } from './viaje';

const V = { ancho: 1440, alto: 900 }, M = { ancho: 375, alto: 812 };
/** With Safari's bars on the screen (375x667, also without them). */
const TELEFONOS = [[320, 568], [375, 553], [375, 667], [375, 812], [390, 664], [393, 659], [412, 784], [430, 740]] as const;
const quieta = (x: Estado) => x.map(() => 0);
const de = (a: number, b: number, v = V) => { const x = reposo(v, a); return sal(v, a, x, quieta(x), b); };
const pasos = (j: Viaje, n = 56) => Array.from({ length: n + 1 }, (_, i) => en(j, (i / n) * j.dura));
const web = (x: Estado, w: number) => x[N.web + w * 5];
const hay = (x: Estado, w: number) => Math.abs(web(x, w)) < 1;

describe('a journey', () => {
  it('starts on what there is and ends exactly at its place, from any stop to any other', () => {
    for (const v of [V, M]) for (let a = 0; a < PARADAS.length; a++) for (let b = 0; b < PARADAS.length; b++) {
      if (a === b) continue;
      const j = de(a, b, v), fin = en(j, 9), r = reposo(v, b);
      expect(j.dura).toBeCloseTo(esWeb(b) ? DURA_ESTALLIDO : duraDe(a, b), 9);
      for (const k of [0, 1, 2, N.nombre, N.el, N.fuera, N.lista]) { expect(en(j, 0)[k]).toBeCloseTo(reposo(v, a)[k], 9); expect(fin[k]).toBeCloseTo(r[k], 9); }
      PARADAS.forEach((_, i) => expect(fin[N.texto + i]).toBeCloseTo(i === b ? 1 : 0, 9));
      WEBS.forEach((_, w) => expect(hay(fin, w)).toBe(b === WEB0 + w));
    }
  });
  it('shows nothing of the places in between', () => {
    for (const [d, h] of [[0, 6], [6, 1], [1, 6], [2, 5], [6, 0], [5, 2]]) for (const x of pasos(de(d, h))) {
      WEBS.forEach((_, w) => { if (WEB0 + w !== d && WEB0 + w !== h) expect(hay(x, w)).toBe(false); });
      PARADAS.forEach((_, i) => { if (i !== d && i !== h) expect(x[N.texto + i]).toBe(0); });
    }
  });
  it('he takes most of the journey to come, and to go', () => {
    for (const [a, b] of [[3, 1], [5, 6]]) {
      const dentro = pasos(de(a, b), 100).map((x) => x[N.el]).filter((x) => x > 0.01 && x < 0.99).length;
      expect(dentro, `${a} to ${b}`).toBeGreaterThan(55);
    }
  });
  it('the last stop is the title again: the whole tree, large, and him', () => {
    for (const v of [V, M]) { const a = reposo(v, 0), b = reposo(v, PARADAS.length - 1); for (let k = 0; k < N.nombre; k++) expect(b[k]).toBeCloseTo(a[k], 9); expect([b[N.el], b[N.fuera]]).toEqual([1, 0]); }
  });
  it('who I am: he is whole and in sight, and his words do not touch him', () => {
    for (const [ancho, alto, datos] of [[375, 812, 380], [375, 667, 372], [320, 568, 330], [390, 844, 380], [768, 1024, 400], [1440, 900, 0], [1920, 1080, 0], [1024, 500, 0], [812, 375, 0]]) {
      const { terraza: t } = clave({ ancho, alto, datos }, 1), arriba = t.y + 0.165 * t.lado, abajo = t.y + 0.664 * t.lado, x0 = t.x + 0.24 * t.lado, x1 = t.x + 0.5 * t.lado;
      expect(arriba, `${ancho}x${alto}`).toBeGreaterThanOrEqual(alto > ancho ? PESTANAS - 1 : 73);
      expect(abajo).toBeLessThanOrEqual(alto - datos + 1);
      expect(x0).toBeGreaterThan(0); expect(x1).toBeLessThan(ancho);
      if (!datos) expect(x0).toBeGreaterThan(0.44 * ancho);
      else expect(abajo - arriba).toBeGreaterThan(110);
    }
    expect(encajar(V).alto).toBe(false);
  });
  it('the tree never moves from one web to another, and does at every other step', () => {
    for (const v of [V, M]) for (let i = WEB0 + 1; esWeb(i); i++) expect(clave(v, i).arbol).toEqual(clave(v, WEB0).arbol);
    const { arbol: a } = clave(V, WEB0); expect([a.x / 1440, a.y / 900, a.k / encajar(V).e].map((n) => +n.toFixed(4))).toEqual([0.215, 0.29, 0.47]);
    expect(clave(M, WEB0).arbol.x).toBe(375 / 2);
    for (const v of [V, M]) for (let b = 0; b < WEBS.length; b++) for (let c = 0; c < WEBS.length; c++) if (b !== c) for (const x of pasos(de(WEB0 + b, WEB0 + c, v))) for (const k of [0, 1, 2]) expect(x[k]).toBe(reposo(v, WEB0)[k]);
    for (const v of [V, M]) for (const i of [1, WEB0, PARADAS.length - 1]) {
      const a = clave(v, i - 1).arbol, b = clave(v, i).arbol;
      expect(Math.hypot(a.x - b.x, a.y - b.y) + 300 * Math.abs(Math.log(a.k / b.k)), `${v.ancho} ${PARADAS[i].id}`).toBeGreaterThan(v === V ? 40 : 18);
    }
  });
});

describe('the explosion', () => {
  it('is the way into every web, from anywhere, and of nothing else', () => {
    for (let a = 0; a < PARADAS.length; a++) for (let b = 0; b < PARADAS.length; b++) if (a !== b) expect(estallan(a, b)).toBe(esWeb(b));
  });
  it('one place leaves the screen to the other in the blow: nothing of the old one after it, and all of the new one', () => {
    for (const v of [V, M]) for (let a = 0; a < PARADAS.length; a++) for (let w = 0; w < WEBS.length; w++) {
      const b = WEB0 + w; if (a === b) continue;
      const j = de(a, b, v), antes = en(j, GOLPE - 0.01), luego = en(j, GOLPE), r = reposo(v, b);
      expect(antes[N.texto + a]).toBe(1); expect(hay(antes, w)).toBe(false);
      for (let k = 0; k < N.texto; k++) if (k < N.terraza || k >= N.nombre) expect(luego[k], `${a} to ${b}, number ${k}`).toBeCloseTo(r[k], 9);
      PARADAS.forEach((_, i) => expect(luego[N.texto + i]).toBe(i === b ? 1 : 0));
      WEBS.forEach((_, o) => expect(hay(luego, o)).toBe(o === w));
    }
  });
  it('from the title, the name has broken into petals before the blow', () => {
    const j = de(0, WEB0), n = [0.05, 0.12, 0.2, 0.31].map((t) => en(j, t)[N.nombre]);
    expect(n[0]).toBeLessThan(1); expect(n[1]).toBeLessThan(n[0]); expect(n[2]).toBeLessThan(n[1]); expect(n[3]).toBe(0);
  });
  it('the list of the four stays between webs, and only it', () => {
    expect(pasos(de(WEB0, WEB0 + 2)).every((x) => x[N.lista] === 1)).toBe(true);
    expect(reposo(V, WEB0 + 4)[N.lista]).toBe(0);
  });
  it('another place chosen during the suction: the same explosion, and it opens there', () => {
    for (const b of [WEB0 + 3, PARADAS.length - 1, 1]) {
      const j = de(WEB0, WEB0 + 1), t = 0.2, x = en(j, t), k = sal(V, WEB0 + 1, x, rapidez(j, t), b, t), luego = en(k, GOLPE - t);
      expect(k.dura).toBeCloseTo(DURA_ESTALLIDO - t, 9);
      expect(en(k, 0)[0]).toBeCloseTo(x[0], 9);
      expect(web(en(k, GOLPE - t - 0.02), 0)).toBe(0);
      expect([0, 1, 2, 3].map((w) => hay(luego, w))).toEqual([0, 1, 2, 3].map((w) => WEB0 + w === b));
      expect(luego[N.texto + b]).toBe(1);
    }
  });
});

describe('a change of mind on the way', () => {
  it('goes to the new place without a jump and without a jolt', () => {
    for (const t of [0.3, 0.9, 1.4, 2.2]) for (const b of [1, 2, 6]) {
      const j = de(0, b === 6 ? 1 : 6), x = en(j, t), v = rapidez(j, t), k = sal(V, b === 6 ? 1 : 6, x, v, b);
      const ya = en(k, 0), luego = en(k, 0.016);
      for (let q = 0; q < N.texto; q++) {
        expect(ya[q]).toBeCloseTo(x[q], 9);
        if (!k.estalla || q < N.nombre) expect(Math.abs((luego[q] - ya[q]) / 0.016 - v[q]), `t ${t} number ${q}`).toBeLessThan(q < 2 || q === 3 || q === 4 ? 60 : 0.5);
      }
      const fin = en(k, 9), r = reposo(V, b);
      for (const q of [0, 1, 2, N.el, N.nombre, N.lista]) expect(fin[q]).toBeCloseTo(r[q], 9);
      if (b === 2) expect(web(fin, 0)).toBe(0);
    }
  });
});

describe('the frames', () => {
  it('fit on every screen, with their words', () => {
    for (const v of [V, M, { ancho: 320, alto: 568 }, { ancho: 360, alto: 640 }, { ancho: 390, alto: 664 }, { ancho: 768, alto: 1024 }, { ancho: 1280, alto: 640 }, { ancho: 812, alto: 375 }, { ancho: 1920, alto: 1080 }]) {
      for (const r of [marcoWeb(v)]) {
        expect(r.x, `${v.ancho}`).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(v.ancho);
        expect(r.y).toBeGreaterThanOrEqual(36);
        expect(r.y + r.h).toBeLessThanOrEqual(v.alto + 1);
        expect(r.h).toBeGreaterThan(150);
      }
    }
  });
  it('are the phone: all the width but its margins, and all the height its words and the strip of the crown leave', () => {
    for (const [ancho, alto] of TELEFONOS) {
      const v = { ancho, alto }, m = marcoWeb(v);
      expect(m.x).toBe(16); expect(m.w).toBe(ancho - 32);
      expect(m.y + m.h).toBe(alto - bajoWeb(v));
      expect(m.h / m.w, 'never taller than its picture').toBeLessThanOrEqual(1 / RETRATO + 1e-9);
      if (m.h < m.w / RETRATO - 1e-6) expect(m.y).toBeLessThanOrEqual(60);
      expect(formato(v)).toBe('telefono');
    }
  });
  it('an upright tablet and a computer keep theirs', () => {
    expect(marcoWeb({ ancho: 768, alto: 1024 })).toEqual({ x: 154, y: 195.12, w: 460, h: 558.88 });
    expect(marcoWeb({ ancho: 1440, alto: 900 })).toEqual({ x: 504, y: 192, w: 864, h: 540 });
    expect([formato({ ancho: 768, alto: 1024 }), formato({ ancho: 600, alto: 960 }), formato({ ancho: 1440, alto: 900 }), formato({ ancho: 812, alto: 375 })]).toEqual(['movil', 'movil', 'ancho', 'ancho']);
  });
  it('on a phone the light of the tree rises right behind the edge of the web', () => {
    for (const [ancho, alto] of TELEFONOS) { const v = { ancho, alto }, a = clave(v, 3).arbol, m = marcoWeb(v); expect(a.x).toBe(ancho / 2); expect(a.y).toBeGreaterThan(m.y); expect(a.y).toBeLessThan(m.y + 40); }
  });
});

describe('leaving the webs', () => {
  const pantallas = [V, M, ...TELEFONOS.map(([ancho, alto]) => ({ ancho, alto }))];
  const salidas = [[2, 1], [3, 1], [5, 1], [5, 6], [2, 6], [2, 0], [5, 0]] as const;
  it('has him and his balcony behind the web from the start, hidden by it whole', () => {
    for (const v of pantallas) for (const [a, b] of salidas) {
      const x = en(de(a, b, v), 0), m = marcoWeb(v), [fx, fy, l] = x.slice(N.terraza, N.terraza + 3), lado = Math.exp(l);
      expect(fx).toBeLessThanOrEqual(m.x + m.w); expect(fy).toBeLessThanOrEqual(m.y + m.h);
      expect(fx - 0.82 * lado, `${a} to ${b}`).toBeGreaterThanOrEqual(m.x); expect(fy - 0.86 * lado).toBeGreaterThanOrEqual(m.y);
    }
  });
  it('and he never comes in later: he is there as soon as there is a hole to be seen through', () => {
    for (const v of pantallas) for (const [a, b] of salidas) for (const x of pasos(de(a, b, v))) if (x[N.web + (a - WEB0) * 5] > 0.02) expect(x[N.el], `${a} to ${b}`).toBeGreaterThan(0); // from then on he is drawn whole
  });
  it('takes the web away from the side of the crown, whichever it is', () => {
    for (const [a, b] of salidas) { const f = pasos(de(a, b)).map((x) => web(x, a - WEB0)); expect(f.at(-1)).toBe(1); f.forEach((q, i) => i && expect(q).toBeGreaterThanOrEqual(f[i - 1])); }
  });
  it('and the far end of the balcony is out of the screen before the web is half gone', () => {
    for (const v of pantallas) for (const [a, b] of salidas) for (const x of pasos(de(a, b, v))) if (web(x, a - WEB0) > 0.6 && web(x, a - WEB0) < 1) expect(x[N.terraza], `${a} to ${b} ${v.ancho}`).toBeGreaterThan(v.ancho - 5);
  });
});

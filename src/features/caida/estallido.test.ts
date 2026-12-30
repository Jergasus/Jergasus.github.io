import { describe, expect, it } from 'vitest';
import { marcoWeb } from './encaje';
import { brillo, camara, CUANTOS, DURA_ESTALLIDO, escena, estallido, FIN, GOLPE, Hojas, lanza } from './estallido';

const vistas = [{ ancho: 1440, alto: 900 }, { ancho: 375, alto: 812 }, { ancho: 1024, alto: 500 }];
type Hoja = { x: number; y: number; r: number; est: number; ang: number; ve: number };
const hojas = (t: number, v = vistas[0]) => {
  const h = new Hojas(1200); estallido(t, v, [], h);
  return Array.from({ length: h.n }, (_, i): Hoja => { const d = h.d.subarray(i * 8, i * 8 + 8); return { x: d[0], y: d[1], r: d[2], ang: d[4], est: d[5], ve: (d[7] % 1) / 0.99 }; });
};
const medio = (v = vistas[0]) => { const m = marcoWeb(v); return { x: m.x + m.w / 2, y: m.y + m.h / 2 }; };
const lejos = (p: Hoja[], c: { x: number; y: number }) => p.reduce((s, q) => s + Math.hypot(q.x - c.x, q.y - c.y), 0) / Math.max(1, p.length);
const cuadros = (a: number, b: number) => Array.from({ length: Math.round((b - a) * 60) }, (_, i) => a + i / 60);

describe('the explosion', () => {
  it('lasts 1.6 s, and a third of a second of it is the suction', () => { expect(DURA_ESTALLIDO).toBe(1.6); expect(GOLPE).toBe(0.32); });

  for (const v of vistas) describe(`at ${v.ancho}`, () => {
    const c = medio(v), diag = Math.hypot(v.ancho, v.alto);
    it('is born in the centre of the web, all of it at once', () => {
      const p = hojas(GOLPE, v);
      expect(p.length).toBe(CUANTOS(v).todos);
      for (const q of p) expect(Math.hypot(q.x - c.x, q.y - c.y)).toBeLessThan(0.001);
    });
    it('before it, they run to that point faster and faster, pointing at it', () => {
      const d = cuadros(0.12, GOLPE).map((t) => lejos(hojas(t, v), c)), pasos = d.slice(1).map((x, i) => d[i] - x);
      expect(d[d.length - 1]).toBeLessThan(d[0] * 0.45);
      expect(pasos[pasos.length - 1]).toBeGreaterThan(pasos[0] * 2);
      for (const q of hojas(0.25, v)) { const a = Math.atan2((q.y - c.y) / 0.75, q.x - c.x); expect(Math.abs(Math.sin(q.ang - a))).toBeLessThan(0.02); }
    });
    it('is never faster than in its first frame, brakes without a blow and never stops', () => {
      const uno = (t: number) => { const h = new Hojas(1200); estallido(t, v, [], h, true); return h; };
      const vel = cuadros(GOLPE, FIN - 0.05).map((t) => {
        const a = uno(t), b = uno(t + 1 / 60); let s = 0, n = 0;
        for (let i = 0; i < CUANTOS(v).todos; i++) if (a.d[i * 8 + 3] < 2.2 && b.d[i * 8 + 3] < 2.2) { s += Math.hypot(b.d[i * 8] - a.d[i * 8], b.d[i * 8 + 1] - a.d[i * 8 + 1]) * 60 / diag; n++; }
        return s / n;
      });
      expect(Math.max(...vel)).toBe(vel[0]);
      vel.slice(1).forEach((x, i) => { expect(x).toBeGreaterThan(0.72 * vel[i]); expect(x).toBeLessThan(1.02 * vel[i]); });
      expect(Math.min(...vel)).toBeGreaterThan(0.08);
    });
    it('while they go fast they are shrapnel: long, and pointing outwards', () => {
      const p = hojas(GOLPE + 0.03, v);
      expect(p.reduce((s, q) => s + q.est, 0) / p.length).toBeGreaterThan(2.3);
      const torcidas = p.filter((q) => Math.abs(Math.sin(q.ang - Math.atan2(q.y - c.y, q.x - c.x))) > 0.12).length;
      expect(torcidas / p.length).toBeLessThan(0.02);
      expect(hojas(GOLPE + 1, v).every((q) => q.est < 2.6)).toBe(true);
    });
    it('some come to us and grow as they go by', () => {
      const uno = (t: number) => { const h = new Hojas(1200); estallido(t, v, [], h, true); return h; }, a = uno(GOLPE + 0.01), crecen = new Set<number>();
      for (const t of cuadros(GOLPE, GOLPE + 0.5)) { const b = uno(t); for (let i = 0; i < CUANTOS(v).todos; i++) if (b.d[i * 8 + 2] > 3 * a.d[i * 8 + 2]) crecen.add(i); }
      expect(crecen.size / CUANTOS(v).todos).toBeGreaterThan(0.06);
      expect(crecen.size / CUANTOS(v).todos).toBeLessThan(0.3);
    });
    it('0.8 s after the blow nothing is in front of the web, and nothing comes back over it', () => {
      const m = marcoWeb(v);
      for (const t of cuadros(GOLPE + 0.8, FIN)) for (const q of hojas(t, v)) {
        const fuera = Math.max(m.x - q.x, q.x - m.x - m.w, m.y - q.y, q.y - m.y - m.h) - 0.8 * q.r;
        if (q.ve > 0.03) expect(fuera, `t ${t}`).toBeGreaterThan(0);
      }
    });
    it('ends with nothing left, and without a cut', () => {
      expect(hojas(FIN, v).length).toBe(0);
      expect(hojas(FIN - 0.02, v).every((q) => q.ve < 0.02)).toBe(true);
    });
  });
  it('is less on a phone', () => { expect(CUANTOS(vistas[1]).todos).toBeLessThan(0.62 * CUANTOS(vistas[0]).todos); });
  it('keeps off the words once it slows down', () => {
    const letras = { x: 40, y: 500, w: 330, h: 330 }, h = new Hojas(1200);
    estallido(GOLPE + 1.12, vistas[0], [letras], h);
    for (let i = 0; i < h.n; i++) { const [x, y] = h.d.subarray(i * 8); if (x > 40 && x < 370 && y > 500 && y < 830) expect((h.d[i * 8 + 7] % 1)).toBeLessThan(0.03); }
  });

  describe('the scene', () => {
    it('goes out as it is drawn in, and comes back from the first frames', () => {
      expect(escena(0)).toBe(1);
      expect(escena(GOLPE - 0.001)).toBeLessThan(0.09);
      expect(camara(GOLPE - 0.001, 1).s).toBeCloseTo(0.9, 2);
      expect(escena(GOLPE + 0.75)).toBeCloseTo(1, 6);
      for (const t of cuadros(GOLPE + 0.06, GOLPE + 0.74)) expect(escena(t + 1 / 60)).toBeGreaterThan(escena(t));
    });
    it('the camera takes the blow: some 9 px that die in a tenth, and a push of 10 %', () => {
      expect(camara(GOLPE, 1).s).toBeCloseTo(1.1, 9);
      const n = (t: number) => Math.hypot(camara(t, 1).dx, camara(t, 1).dy);
      expect(Math.max(...cuadros(GOLPE, GOLPE + 0.1).map(n))).toBeLessThanOrEqual(9.01);
      expect(n(GOLPE)).toBeGreaterThan(8);
      expect(n(GOLPE + 0.35)).toBeLessThan(0.4);
      expect(Math.abs(camara(FIN, 1).s - 1)).toBeLessThan(0.0004);
    });
    it('the web is thrown from the point, goes a little too far and settles', () => {
      expect(lanza(GOLPE).z).toBeLessThan(0.15);
      const z = cuadros(GOLPE, DURA_ESTALLIDO).map((t) => lanza(t).z);
      expect(Math.max(...z)).toBeGreaterThan(1.02); expect(Math.max(...z)).toBeLessThan(1.07);
      expect(z[z.length - 1]).toBeCloseTo(1, 3);
    });
    it('one warm glow, that goes out in a tenth', () => {
      const suma = (t: number) => brillo(t, 1).reduce((s, q) => s + q.i, 0);
      expect(suma(GOLPE)).toBeGreaterThan(1.2);
      expect(suma(GOLPE + 0.12)).toBeLessThan(0.3);
      for (const t of cuadros(GOLPE, 1.2)) expect(suma(t + 1 / 60)).toBeLessThan(suma(t));
    });
  });
});

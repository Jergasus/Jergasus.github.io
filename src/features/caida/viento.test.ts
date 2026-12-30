import { describe, expect, it } from 'vitest';
import { calma, soplo } from './aire';
import { en, reposo, sal } from './viaje';
import { Viento, type Aire } from './viento';

const DT = 1 / 60;
const aire = (o: Partial<Aire> = {}): Aire => ({
  vista: { ancho: 1440, alto: 900 }, arbol: { x: 1050, y: 250, k: 0.48 }, copa: Array.from({ length: 400 }, (_, i) => ({ x: 1500 + (i % 40) * 48, y: 300 + Math.floor(i / 40) * 90 })),
  rafaga: 0, rumbo: [0.8, 0.2, 0.5], cuantos: 300, nacen: 0, cajas: [], ...o,
});
const corre = (v: Viento, a: Aire, s: number, cada?: () => void) => { for (let i = 0; i < Math.round(s / DT); i++) { v.paso(DT, a); cada?.(); } };
const vivos = (v: Viento) => [...v.todos()];
const media = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;

describe('the wind', () => {
  it('is the same every time', () => {
    const [a, b] = [0, 0].map(() => { const v = new Viento(800, 7); corre(v, aire(), 3); corre(v, aire({ rafaga: 1, nacen: 200 }), 1); return vivos(v).map((p) => [p.x, p.y, p.s]); });
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(100);
  });

  it('never stops: petals come and go, and there are always about as many', () => {
    const v = new Viento(800, 7);
    corre(v, aire(), 12);
    const antes = new Set(vivos(v).map((p) => p.id)), n = antes.size;
    corre(v, aire(), 6);
    const ahora = vivos(v);
    expect(Math.abs(ahora.length - n)).toBeLessThan(0.25 * n);
    expect(ahora.filter((p) => !antes.has(p.id)).length).toBeGreaterThan(0.12 * n);
  });

  it('has no jumps, neither when a gust comes nor when it goes, nor between two journeys', () => {
    const v = new Viento(1500, 7);
    corre(v, aire(), 5);
    let mayor = 0, golpe = 0, era = new Map(vivos(v).map((p) => [p.id, p]));
    const mira = () => {
      const hoy = new Map(vivos(v).map((p) => [p.id, p]));
      for (const [id, p] of hoy) {
        const q = era.get(id);
        if (!q || p.s > 2) continue;
        mayor = Math.max(mayor, Math.hypot(p.x - q.x, p.y - q.y));
        golpe = Math.max(golpe, Math.hypot(p.vx - q.vx, p.vy - q.vy));
      }
      era = hoy;
    };
    for (const rumbo of [[0.8, 0.2, 0.5], [-0.8, 0, -0.5], [0.3, -0.9, 0]] as const) {
      for (let t = 0; t < 2.8; t += DT) { v.paso(DT, aire({ rafaga: Math.sin((Math.PI * t) / 2.8), rumbo, nacen: 200 })); mira(); }
    }
    expect(mayor).toBeLessThan(75);
    expect(golpe).toBeLessThan(330);
  });

  it('dies down little by little, each petal in its own time, and none stands still', () => {
    const v = new Viento(1500, 7);
    corre(v, aire({ rafaga: 1, nacen: 300 }), 1.6);
    const de = new Map(vivos(v).map((p) => [p.id, Math.hypot(p.vx, p.vy)]));
    const mitad = new Map<number, number>();
    let t = 0;
    corre(v, aire(), 3, () => { t += DT; for (const p of vivos(v)) { const w = de.get(p.id); if (w && !mitad.has(p.id) && Math.hypot(p.vx, p.vy) < w * 0.4) mitad.set(p.id, t); } });
    const m = [...mitad.values()].sort((a, b) => a - b);
    expect(m.length).toBeGreaterThan(40);
    expect(m[Math.floor(m.length * 0.9)] - m[Math.floor(m.length * 0.1)]).toBeGreaterThan(0.25);
    corre(v, aire(), 4);
    const w = vivos(v).map((p) => Math.hypot(p.vx, p.vy)).sort((a, b) => a - b);
    expect(w[Math.floor(w.length * 0.05)]).toBeGreaterThan(5);
    expect(media(w)).toBeLessThan(160);
  });

  it('a large one and a small one do not move the same', () => {
    const v = new Viento(1500, 7);
    corre(v, aire(), 10);
    const p = vivos(v).filter((q) => q.edad > 1).sort((a, b) => a.peso - b.peso), n = Math.floor(p.length / 3);
    expect(media(p.slice(-n).map((q) => q.vy))).toBeGreaterThan(media(p.slice(0, n).map((q) => q.vy)) + 8);
  });

  it('goes round the words, the webs and his face', () => {
    const v = new Viento(1500, 7), caja = { x: 520, y: 200, w: 800, h: 500, f: 1 };
    corre(v, aire({ cajas: [caja], cuantos: 700 }), 10);
    const p = vivos(v), dentro = p.filter((q) => q.ve > 0.3 && q.x > caja.x + 12 && q.x < caja.x + caja.w - 12 && q.y > caja.y + 12 && q.y < caja.y + caja.h - 12);
    expect(p.length).toBeGreaterThan(60);
    expect(dentro.length / p.length).toBeLessThan(0.03);
  });

  it('some words hide the petals and do not push them: they fly just the same, only out of sight', () => {
    const caja = { x: -60, y: 200, w: 660, h: 500, f: 1 }, va = (cajas: Aire['cajas']) => { const v = new Viento(1500, 7); corre(v, aire({ cajas, cuantos: 500 }), 6); return vivos(v); };
    const libres = va([]), tapados = va([{ ...caja, pasan: true }]);
    expect(tapados.map((p) => [p.x, p.y])).toEqual(libres.map((p) => [p.x, p.y]));
    const dentro = tapados.filter((p) => p.x > 0 && p.x < 540 && p.y > 270 && p.y < 630 && p.edad > 1.5);
    expect(dentro.length).toBeGreaterThan(5); expect(Math.max(...dentro.map((p) => p.ve))).toBeLessThan(0.1);
  });
  it('with a short life each one goes out softly, in its own time', () => {
    const v = new Viento(3000, 7), fin: number[] = [], antes = new Map<number, number>();
    corre(v, aire({ rafaga: 0.6, cuantos: 0, nacen: 500, vida: [1.1, 2.8] }), 0.6);
    corre(v, aire({ rafaga: 0.3, cuantos: 0 }), 5, () => { for (const p of vivos(v)) if (p.clase === 1) { const a = antes.get(p.id); if (a !== undefined) expect(a - p.ve).toBeLessThan(0.16); if (a !== undefined && a > 0.5 && p.ve <= 0.5) fin.push(p.edad); antes.set(p.id, p.ve); } });
    expect(vivos(v).filter((p) => p.clase === 1).length).toBe(0);
    expect(Math.min(...fin)).toBeLessThan(1.7); expect(Math.max(...fin)).toBeGreaterThan(2.5);
  });
  it('the ones that come in on the way back to the title do it from all round, and never make a strip along an edge', () => {
    for (const vista of [{ ancho: 1440, alto: 900 }, { ancho: 375, alto: 812 }]) for (const de of [1, 5, 6]) {
      const v = new Viento(3000, 7), x0 = reposo(vista, de), j = sal(vista, de, x0, x0.map(() => 0), 0);
      let peor = 0, mas = 0;
      for (let t = DT; t < j.dura; t += DT) {
        const [x, y, k] = en(j, t);
        v.paso(DT, aire({ vista, arbol: { x, y, k }, ...soplo(vista, de, 0, t / j.dura), rafaga: Math.sin((Math.PI * t) / j.dura), cuantos: calma(vista, 0) }));
        const n = vivos(v).filter((p) => p.ve > 0.3 && p.x > 0 && p.x < vista.ancho && p.y > 0 && p.y < vista.alto), der = n.filter((p) => p.x > vista.ancho * 0.875).length;
        mas = Math.max(mas, n.length); if (n.length > (vista.ancho > 400 ? 150 : 90)) peor = Math.max(peor, der / n.length);
      }
      expect(peor, `from ${de} at ${vista.ancho}`).toBeLessThan(0.32); // it was half of them
      expect(mas).toBeGreaterThan(vista.ancho > 400 ? 450 : 110); // and they are not few
    }
  });
  it('only the name has a place for its petals: they all get to it in time', () => {
    const v = new Viento(1500, 7);
    corre(v, aire(), 3);
    const granos = Array.from({ length: 200 }, (_, i) => ({ x: 80 + i * 2, y: 500 + (i % 7) * 9, o: i / 200 }));
    let t = 0;
    const falta = (o: number) => 1.4 + o * 1.0 - t;
    const llegan: number[] = [];
    corre(v, aire({ rafaga: 0.5 }), 2.6, () => { t += DT; for (const p of v.llama(granos, falta)) llegan.push(Math.hypot(p.x - granos[p.grano].x, p.y - granos[p.grano].y)); });
    expect(llegan.length).toBe(200);
    expect(Math.max(...llegan)).toBeLessThan(6);
  });

  it('a petal born from something starts there, still', () => {
    const v = new Viento(100, 7);
    v.nace({ x: 300, y: 400, tam: 7, roja: false });
    const [p] = vivos(v);
    expect([p.x, p.y].map(Math.round)).toEqual([300, 400]);
    expect(Math.hypot(p.vx, p.vy)).toBe(0);
  });

  it('they leave from all over the crown, and more from the low branches', () => {
    const v = new Viento(3000, 7), y: number[] = [], x: number[] = [], vistos = new Set<number>();
    corre(v, aire({ rafaga: 0.2, cuantos: 0, nacen: 1200 }), 0.5, () => { for (const p of vivos(v)) if (p.clase === 1 && !vistos.has(p.id)) { vistos.add(p.id); x.push(p.x); y.push(p.y); } });
    const copa = aire().copa, medio = 250 + (media(copa.map((c) => c.y)) - 805) * 0.48;
    expect(y.length).toBeGreaterThan(200); expect(media(y)).toBeGreaterThan(medio + 20);
    expect(Math.max(...x) - Math.min(...x)).toBeGreaterThan(0.8 * 39 * 48 * 0.48);
  });

  it('the large ones out of focus go only by the edges', () => {
    const v = new Viento(3000, 7);
    corre(v, aire({ rafaga: 1, rumbo: [0.1, 0.3, 1.4], nacen: 900 }), 1.6);
    const p = vivos(v).filter((q) => q.s > 2.2 && q.edad > 0.3 && Math.abs(q.x - 720) < 380 && Math.abs(q.y - 450) < 230);
    expect(p.filter((q) => q.ve > 0.12).length).toBe(0);
  });

  it('getting there they do not vanish: the last ones go on falling for a couple of seconds, fewer and fewer', () => {
    const v = new Viento(3000, 7), hay = () => vivos(v).filter((p) => p.ve > 0.3).length;
    corre(v, aire({ rafaga: 1, nacen: 700 }), 1.3);
    const n = hay(), s = [1, 2, 3, 4].map(() => { corre(v, aire({ cuantos: 90 }), 1); return hay(); });
    expect(s[0]).toBeGreaterThan(0.3 * n); expect(s[1]).toBeLessThan(s[0]); expect(s[2]).toBeLessThan(s[1]); expect(s[3]).toBeLessThan(0.3 * n);
  });

  it('one let go by the tree starts still, falls with its weight, and only then the wind takes it', () => {
    const v = new Viento(3000, 7), viene = aire({ rafaga: 1, rumbo: [1.2, 0, 0], nacen: 600, cuantos: 0 }), a: number[][] = [];
    corre(v, viene, 0.5); // the wind is up already
    corre(v, viene, 2.2, () => { for (const p of vivos(v)) if (p.clase === 1) (a[Math.floor(p.edad / 0.2)] ??= []).push(p.vx); });
    const vx = a.map(media);
    expect(Math.abs(vx[0])).toBeLessThan(45); expect(vx[2]).toBeLessThan(0.6 * vx[7]); expect(vx[7]).toBeGreaterThan(90);
    expect(Math.max(...vx.slice(1, 8).map((x, i) => x - vx[i]))).toBeLessThan(75);
  });

  it('those of the name fly together but never in a tight bunch', () => {
    const v = new Viento(3000, 7), n = 360;
    let hechos = 0, t = 0, peor = 0;
    corre(v, aire({ cuantos: 0 }), 0.2);
    for (; t < 3.2; t += DT) {
      for (; hechos < n && hechos / n < t / 1.65; hechos++) v.nace({ x: 90 + (hechos / n) * 520, y: 520 + ((hechos * 37) % 70), s: 0.8 + 0.45 * ((hechos * 0.754) % 1), tam: 7, roja: false, ve: 0.8, clase: 2 });
      const q = t / 3.7;
      v.paso(DT, aire({ cuantos: 0, rafaga: Math.sin(Math.PI * Math.min(1, q)), rumbo: q < 0.3 ? [1.2, -0.8, 0.1] : [0.4, 0.5, 0.9] }));
      const p = vivos(v).filter((o) => o.clase === 2 && o.edad > 0.9);
      if (p.length > 150) for (const o of p) peor = Math.max(peor, p.filter((w) => Math.hypot(w.x - o.x, w.y - o.y) < 60).length / p.length);
    }
    expect(peor).toBeGreaterThan(0); expect(peor).toBeLessThan(0.2);
  });

  it('none ever rests: for 30 calm seconds all that can be seen go on their way', () => {
    const v = new Viento(3000, 7), arbol = { x: 300, y: -500, k: 0.6 }, cada = 1.5; // the light of the tree is far: near it, when calm, they fade
    const calma30 = aire({ cuantos: 400, arbol });
    corre(v, calma30, 8);
    let era = new Map(vivos(v).map((p) => [p.id, p])), miradas = 0, menos = 1e9;
    for (let t = 0; t < 30; t += cada) {
      for (let i = 0; i < 6; i++) v.nace({ x: 960 + i * 60, y: 300, tam: 7, roja: true, clase: 1 });
      const lejos = new Map([...era.keys()].map((id) => [id, 0]));
      corre(v, calma30, cada, () => { for (const p of vivos(v)) { const q = era.get(p.id); if (q) lejos.set(p.id, Math.max(lejos.get(p.id) ?? 0, Math.hypot(p.x - q.x, p.y - q.y))); } });
      const hoy = new Map(vivos(v).map((p) => [p.id, p]));
      for (const [id, q] of era) if (q.ve > 0.5 && (hoy.get(id)?.ve ?? 0) > 0.5) { miradas++; menos = Math.min(menos, lejos.get(id) as number); }
      era = hoy;
    }
    expect(miradas).toBeGreaterThan(1000);
    expect(menos).toBeGreaterThan(4);
  });

  it('none goes in front of his head: there they are behind him', () => {
    const v = new Viento(3000, 7), cabeza = { x: 600, y: 300, w: 120, h: 140 };
    corre(v, aire(), 0.1);
    for (let i = 0; i < 60; i++) v.nace({ x: 540 + i * 4, y: 320 + (i % 9) * 14, s: 0.7 + i * 0.03, tam: 8, roja: true });
    corre(v, aire({ rafaga: 0.5 }), 0.05);
    const h = { n: 0, d: new Float32Array(3000 * 8) }, detras = v.escribe(h, 0.92, cabeza);
    let encima = 0, cerca = 0;
    for (let i = 0; i < h.n; i++) {
      const x = h.d[i * 8], y = h.d[i * 8 + 1], r = h.d[i * 8 + 2];
      if (x < cabeza.x - r || x > cabeza.x + cabeza.w + r || y < cabeza.y - r || y > cabeza.y + cabeza.h + r) continue;
      cerca++; if (i >= detras) encima++;
    }
    expect(cerca).toBeGreaterThan(5);
    expect(encima).toBe(0);
  });
});

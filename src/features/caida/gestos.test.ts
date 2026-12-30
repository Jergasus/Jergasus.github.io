import { describe, expect, it } from 'vitest';
import { Dedo, Rueda } from './gestos';

/** What a stream of wheel events ends up doing when every journey lasts `dura` ms, with `respiro` after it. */
function recorre(eventos: { t: number; d: number }[], dura = 2800, respiro = 180) {
  const r = new Rueda();
  let libre = 0;
  const pasos: { t: number; paso: number }[] = [];
  for (const e of eventos) {
    const paso = r.llega(e.t, e.d, e.t >= libre);
    if (paso) { pasos.push({ t: e.t, paso }); libre = e.t + dura + respiro; }
  }
  return pasos;
}
/** A flick on a Mac trackpad: it rises in a few events and its inertia dies slowly, down to a trail of ones. */
function empujon(t0: number, fuerza: number, signo = 1) {
  const out: { t: number; d: number }[] = [];
  let t = t0;
  for (const k of [0.15, 0.5, 0.9, 1]) { out.push({ t, d: signo * Math.max(1, Math.round(fuerza * k)) }); t += 16; }
  for (let v = fuerza; v > 0.35; v *= 0.955) { out.push({ t, d: signo * Math.max(1, Math.round(v)) }); t += 16; }
  return out;
}

describe('the wheel and the trackpad', () => {
  it('a flick is one step, weak or strong, and its inertia counts for nothing', () => {
    for (const f of [6, 20, 60, 180, 400]) expect(recorre(empujon(0, f)), `strength ${f}`).toHaveLength(1);
  });
  it('answers in the first events of the gesture', () => {
    expect(recorre(empujon(0, 400))[0].t).toBeLessThanOrEqual(32);
    expect(recorre(empujon(0, 8))[0].t).toBeLessThanOrEqual(48);
  });
  it('goes back the same way', () => {
    expect(recorre(empujon(0, 90, -1)).map((p) => p.paso)).toEqual([-1]);
  });
  it('what is pushed during the journey does not queue up', () => {
    const muchos = [0, 300, 700, 1200, 1800, 2400].flatMap((t, i) => empujon(t, 80 + 40 * i).filter((e) => e.t < [300, 700, 1200, 1800, 2400, 9e9][i]));
    expect(recorre(muchos)).toHaveLength(1);
  });
  it('a new flick counts after arriving, even over the end of the old inertia', () => {
    const viejo = empujon(2000, 300); // pushed during the first journey: it is still dying when that ends
    const nuevo = empujon(3300, 60);
    const dos = [...empujon(0, 60), ...viejo.filter((e) => e.t < 3300), ...nuevo].sort((a, b) => a.t - b.t);
    const p = recorre(dos);
    expect(p).toHaveLength(2);
    expect(p[1].t).toBeGreaterThanOrEqual(3300);
    expect(p[1].t).toBeLessThan(3400);
  });
  it('one notch of a mouse is one step, and so are three together', () => {
    expect(recorre([{ t: 0, d: 100 }])).toHaveLength(1);
    expect(recorre([{ t: 0, d: 120 }, { t: 60, d: 120 }, { t: 130, d: 120 }])).toHaveLength(1);
  });
  it('a wheel that never stops turning goes on, one stop after another', () => {
    const p = recorre(Array.from({ length: 90 }, (_, i) => ({ t: i * 100, d: 100 })));
    expect(p.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < p.length; i++) expect(p[i].t - p[i - 1].t).toBeGreaterThanOrEqual(2980);
  });
  it('a finger that only rests on the trackpad does nothing', () => {
    expect(recorre([{ t: 0, d: 1 }, { t: 16, d: 1 }])).toHaveLength(0);
    expect(recorre([{ t: 0, d: 0 }, { t: 16, d: 0 }])).toHaveLength(0);
  });
  it('a change of direction is a new gesture', () => {
    const p = recorre([...empujon(0, 200), ...empujon(3100, 40, -1)]);
    expect(p.map((x) => x.paso)).toEqual([1, -1]);
  });
});

describe('the finger', () => {
  it('one drag is one step, long or short, up or down', () => {
    for (const largo of [20, 120, 700]) {
      const d = new Dedo();
      d.empieza(100, 800, true);
      let n = 0;
      for (let y = 0; y <= largo; y += 5) n += d.mueve(100, 800 - y);
      expect(n, `${largo} px`).toBe(1);
    }
    const d = new Dedo();
    d.empieza(100, 100, true);
    expect(d.mueve(102, 140)).toBe(-1);
  });
  it('a tap, a tremble or a sideways drag is none', () => {
    const d = new Dedo();
    d.empieza(100, 800, true);
    expect(d.mueve(103, 795)).toBe(0);
    expect(d.mueve(180, 780)).toBe(0);
  });
  it('a drag that started on the way does not count, even if it ends after arriving', () => {
    const d = new Dedo();
    d.empieza(100, 800, false);
    expect(d.mueve(100, 500)).toBe(0);
    d.empieza(100, 800, true);
    expect(d.mueve(100, 500)).toBe(1);
  });
});

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calmaTras, Rafaga, TELA, TIEMPOS } from './rafaga';

describe('the calm between two gusts', () => {
  const [a, b] = TIEMPOS.calma;
  it('is always within its limits', () => {
    for (const antes of [-1, a, 2.3, 3, 3.9, b]) for (let k = 0; k <= 100; k++) {
      const c = calmaTras(antes, () => k / 100.001);
      expect(c).toBeGreaterThanOrEqual(a);
      expect(c).toBeLessThanOrEqual(b);
    }
  });
  it('is never like the one before', () => {
    for (const antes of [a, 2.3, 3, 3.9, b]) for (let k = 0; k <= 100; k++) expect(Math.abs(calmaTras(antes, () => k / 100.001) - antes)).toBeGreaterThanOrEqual(TIEMPOS.distinta - 1e-9);
  });
  it('can be any of them, the first time', () => {
    expect(calmaTras(-1, () => 0)).toBeCloseTo(a);
    expect(calmaTras(-1, () => 0.9999)).toBeCloseTo(b, 2);
  });
});

for (const f of ['rafaga.mp4', 'rafaga-movil.mp4']) it(`${f} has a picture and no sound track`, () => {
  const v = readFileSync(`public/caida/img/${f}`);
  expect(v.includes('vide')).toBe(true);
  for (const s of ['soun', 'mp4a']) expect(v.includes(s), s).toBe(false);
});

/** A video that goes at the pace of the test. */
class Video extends EventTarget {
  muted = false; defaultMuted = false; playsInline = false; preload = ''; src = ''; seeking = false; paused = true; ended = false; duration = 5.066; currentTime = 0;
  tocada = 0;
  noDeja: Error | null = null;
  private pide: ((a: number, m: { mediaTime: number }) => void) | null = null;
  play() { this.tocada++; if (this.noDeja) return Promise.reject(this.noDeja); this.paused = this.ended = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  requestVideoFrameCallback(f: (a: number, m: { mediaTime: number }) => void) { this.pide = f; }
  removeAttribute() { this.src = ''; }
  pasa(dt: number) {
    if (this.paused) return;
    this.currentTime = Math.min(this.duration, this.currentTime + dt);
    const f = this.pide; this.pide = null; f?.(0, { mediaTime: this.currentTime });
    if (this.currentTime >= this.duration) { this.paused = this.ended = true; this.dispatchEvent(new Event('ended')); }
  }
}

describe('the gust', () => {
  let v: Video, r: Rafaga, puestos: number;
  const AQUI = { seVe: true, llegado: true, sigue: true };
  const pide = vi.fn();
  beforeEach(async () => {
    v = new Video(); puestos = 0;
    pide.mockReset().mockResolvedValue({ ok: true, blob: () => Promise.resolve(new Blob(['x'])) });
    vi.stubGlobal('fetch', pide);
    vi.stubGlobal('document', { createElement: () => v });
    r = new Rafaga('/r.mp4', () => { puestos++; }, () => 0.5);
    r.carga(); r.carga();
    await vi.waitFor(() => expect(r.estado.hay).toBe(true));
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  /** Seconds go by; the moments the cloth starts to move and stops, as they are seen. */
  const corre = (s: number, donde: typeof AQUI = AQUI, dt = 1 / 60) => {
    const momentos: number[] = [];
    let mueve = false;
    for (let t = 0; t < s; t += dt) {
      r.pasa(dt, donde); v.pasa(dt);
      const m = r.cuanto > 0 && v.currentTime >= TELA.arranca && v.currentTime < TELA.para;
      if (m !== mueve) { momentos.push(t); mueve = m; }
    }
    return momentos;
  };

  it('is loaded whole, once, silent, and out of the way of everything else', () => {
    expect(pide).toHaveBeenCalledTimes(1);
    expect(pide).toHaveBeenCalledWith('/r.mp4', { priority: 'low' });
    expect([v.muted, v.defaultMuted, v.playsInline]).toEqual([true, true, true]);
    expect(v.src).toMatch(/^blob:/);
  });
  it('comes a second after arriving, and then after each calm', () => {
    const [uno, fin1, dos, fin2, tres] = corre(20);
    expect(uno).toBeCloseTo(TIEMPOS.primera, 1);
    expect(fin1 - uno).toBeCloseTo(TELA.para - TELA.arranca, 1); // the cloth at its own speed
    const calmas = [dos - fin1, tres - fin2];
    for (const c of calmas) { expect(c).toBeGreaterThan(TIEMPOS.calma[0] - 0.1); expect(c).toBeLessThan(TIEMPOS.calma[1] + 0.1); }
    expect(Math.abs(calmas[0] - calmas[1])).toBeGreaterThan(TIEMPOS.distinta - 0.1);
  });
  it('is not there until one has arrived', () => {
    corre(10, { ...AQUI, llegado: false });
    expect(v.tocada).toBe(0);
    expect(r.cuanto).toBe(0);
  });
  it('comes in and goes out over the still picture', () => {
    corre(0.2);
    expect(r.cuanto).toBeGreaterThan(0); expect(r.cuanto).toBeLessThan(1);
    corre(2);
    expect(r.cuanto).toBe(1);
  });
  it('stops when he is out of sight, and coming back it is the first one again', () => {
    corre(3);
    corre(0.1, { ...AQUI, seVe: false });
    expect([v.paused, v.currentTime, r.cuanto]).toEqual([true, 0, 0]);
    expect(corre(3)[0]).toBeCloseTo(TIEMPOS.primera, 1);
  });
  it('melts into the still picture when the place is left with him in sight', () => {
    corre(3);
    r.pasa(1 / 60, { seVe: true, llegado: false, sigue: false });
    expect(r.cuanto).toBeGreaterThan(0.8);
    corre(TIEMPOS.funde + 0.1, { seVe: true, llegado: false, sigue: false });
    expect([v.paused, r.cuanto]).toEqual([true, 0]);
  });
  it('waits where it was while the page is hidden, and goes on', () => {
    corre(3);
    const t = v.currentTime;
    r.espera();
    expect(v.paused).toBe(true);
    corre(0.1);
    expect(v.paused).toBe(false);
    expect(v.currentTime).toBeGreaterThan(t);
  });
  it('an end that comes late, once it has been stopped, does not put the first one off', () => {
    corre(3);
    r.para();
    v.dispatchEvent(new Event('ended'));
    expect(corre(3)[0]).toBeCloseTo(TIEMPOS.primera, 1);
  });
  it('never draws a frame of the gust before', () => {
    corre(3);
    r.para();
    const antes = puestos;
    corre(TIEMPOS.primera - TELA.arranca - 0.03);
    expect(puestos).toBe(antes);
  });
  it('low power: it is asked once, and he stays still', async () => {
    v.noDeja = new DOMException('no', 'NotAllowedError');
    corre(0.3);
    await vi.waitFor(() => expect(r.estado.hay).toBe(false));
    corre(10);
    expect([v.tocada <= 20, r.cuanto]).toEqual([true, 0]);
    const veces = v.tocada;
    corre(10);
    expect(v.tocada).toBe(veces);
  });
  it('a broken video: he stays still', () => {
    corre(3);
    v.dispatchEvent(new Event('error'));
    expect(r.cuanto).toBe(0);
    corre(10);
    expect(r.cuanto).toBe(0);
  });
  it('a video that does not arrive: he stays still', async () => {
    for (const mal of [() => pide.mockRejectedValue(new Error('no line')), () => pide.mockResolvedValue({ ok: false })]) {
      mal();
      const otra = new Rafaga('/r.mp4', () => {}, () => 0.5);
      otra.carga();
      await new Promise((s) => setTimeout(s, 5));
      otra.pasa(5, AQUI);
      expect(otra.estado).toMatchObject({ hay: false, cuanto: 0 });
    }
  });
});

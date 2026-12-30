/**
 * The gust of wind at «Quién soy» (owner, 2026-12-30): a real video of him, drawn over his still picture only while it
 * lasts. Its first and last frames are that same picture, so between two gusts there is nothing but the still one.
 */

/** Its pace, in seconds, as it is seen. This is the only place to change it. */
export const TIEMPOS = {
  /** From arriving at «Quién soy» to the cloth moving, the first time. */
  primera: 1,
  /** Stillness between two gusts, from the least to the most. */
  calma: [2, 4],
  /** How much a calm differs, at least, from the one before. */
  distinta: 0.4,
  /** The video coming in over the still picture, and going out. */
  funde: 0.25,
} as const;
/** When the cloth starts to move in the video, and when it is back in its place. It goes with the file: not a matter of taste. */
export const TELA = { arranca: 0.9, para: 4.6 } as const;

/** The next calm: any within the limits, but never like the one before. */
export function calmaTras(antes: number, azar: () => number): number {
  const [a, b] = TIEMPOS.calma, lo = Math.max(a, antes - TIEMPOS.distinta), hi = Math.max(lo, Math.min(b, antes + TIEMPOS.distinta));
  const c = a + azar() * (b - a - (hi - lo));
  return c < lo ? c : c + (hi - lo);
}
const PRIMERA = Math.max(0, TIEMPOS.primera - TELA.arranca);

/** Whether he can be seen, whether one is there (and not on the way), and whether a gust that had begun may go on. */
export interface Momento { seVe: boolean; llegado: boolean; sigue: boolean }

export class Rafaga {
  private v: HTMLVideoElement | null = null;
  private pedida = false;
  private falta = PRIMERA; // seconds until the video starts
  private calma = -1;
  private suena = false;   // it has been told to play
  private pintado = false; // and a frame of this gust has arrived
  private t = 0;
  private quita = false;   // it is being taken away before its end, and how much of it is left
  private queda = 1;

  /** `pon` takes each new frame. */
  constructor(private src: string, private pon: (v: HTMLVideoElement) => void, private azar: () => number = Math.random) {}

  /** Whole, before it is needed, so that a gust neither comes late nor stops half way. If it does not arrive, he stays still. */
  carga() {
    if (this.pedida) return;
    this.pedida = true;
    void fetch(this.src, { priority: 'low' })
      .then((r) => { if (!r.ok) throw new Error('no video'); return r.blob(); })
      .then((b) => { this.monta(URL.createObjectURL(b)); })
      .catch(() => {});
  }
  private monta(src: string) {
    const v = document.createElement('video');
    v.muted = v.defaultMuted = v.playsInline = true;
    v.preload = 'auto';
    v.src = src;
    v.addEventListener('ended', () => {
      if (!this.suena) return; // it had been stopped already
      this.calma = calmaTras(this.calma, this.azar);
      this.falta = this.calma - TELA.arranca - (v.duration - TELA.para);
      this.suena = this.pintado = this.quita = false;
      v.currentTime = 0;
    });
    v.addEventListener('error', () => { this.deja(); });
    const cuadro = (_: number, { mediaTime }: { mediaTime: number }) => {
      // the last frame of the gust before can still be on its way
      if (this.suena && (this.pintado || mediaTime < 1)) { this.pon(v); this.t = mediaTime; this.pintado = true; }
      v.requestVideoFrameCallback(cuadro);
    };
    v.requestVideoFrameCallback(cuadro);
    this.v = v;
  }
  private toca(v: HTMLVideoElement) {
    // low power does not let it play: still, for good
    v.play().catch((e: Error) => { if (e.name === 'NotAllowedError') this.deja(); });
  }
  private deja() { this.para(); this.v = null; }

  /** The time goes by. */
  pasa(dt: number, { seVe, llegado, sigue }: Momento) {
    const v = this.v;
    if (!v) return;
    if (!seVe) { this.para(); return; }
    if (this.suena) {
      if (!sigue) this.quita = true;
      if (this.quita && (this.queda -= dt / TIEMPOS.funde) <= 0) this.para();
      else if (v.paused && !v.ended) this.toca(v); // back to the page
      return;
    }
    if (!llegado) { this.falta = PRIMERA; return; }
    if ((this.falta -= dt) > 0 || v.seeking) return;
    this.suena = true;
    this.queda = 1;
    this.toca(v);
  }
  /** Still, at once; the next one is a first one again. */
  para() {
    this.falta = PRIMERA;
    if (!this.suena) return;
    this.suena = this.pintado = this.quita = false;
    if (this.v) { this.v.pause(); this.v.currentTime = 0; }
  }
  /** The page is hidden: it waits where it was. */
  espera() { this.v?.pause(); }
  /** How much of the video is seen over the still picture, 0 to 1. */
  get cuanto() {
    if (!this.pintado || !this.v) return 0;
    return Math.max(0, Math.min(1, this.t / TIEMPOS.funde, (this.v.duration - 1 / 30 - this.t) / TIEMPOS.funde, this.queda));
  }
  get estado() { return { hay: this.v !== null, suena: this.suena, t: this.t, cuanto: this.cuanto }; }
  /** One given moment of it, for the tests and the films; without one, the still picture. */
  async fija(t: number | null) {
    this.pintado = false;
    if (t === null) return;
    if (!this.v) { this.pedida = true; this.monta(this.src); }
    const v = this.v!;
    if (v.readyState < 2) await new Promise((r) => { v.addEventListener('loadeddata', r, { once: true }); });
    await new Promise((r) => { v.addEventListener('seeked', r, { once: true }); v.currentTime = t; });
    this.pon(v);
    this.t = t;
    this.queda = 1;
    this.pintado = true;
  }
}

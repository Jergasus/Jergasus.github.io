/**
 * One gesture, one step: weak or strong, it is the same. What a trackpad goes on sending on its own after the fingers
 * have left (its inertia) and whatever is pushed on the way to a stop count for nothing.
 */
export type Paso = -1 | 0 | 1;
const signo = (x: number): Paso => (x > 0 ? 1 : x < 0 ? -1 : 0);

/** Milliseconds without events that end a gesture. */
const CALLA = 140;
/** CSS px that tell a gesture from a finger that only rests. */
const MINIMO = 4;

export class Rueda {
  private antes = -1e9;
  private suma = 0;
  /** The same push, heard quickly and slowly: inertia always dies, so the quick one stays below. */
  private viva = 0;
  private lenta = 0;
  private dir: Paso = 0;
  /** This push has already had its step, or started when none could be taken. */
  private gastado = false;
  private firme = 0;

  /** An event of the wheel: when (ms), how much (px, positive down), and whether a step can be taken now. */
  llega(t: number, d: number, libre: boolean): Paso {
    if (!d) return 0;
    const hueco = t - this.antes;
    this.antes = t;
    const m = Math.abs(d), s = signo(d);
    if (hueco > CALLA || s !== this.dir) this.empieza(s);
    // a new push over the old inertia: it was dying, and it grows again
    const crece = this.lenta > 0 && m > this.viva * 1.5 + 2 && m > this.lenta * 1.2 + 2;
    const dt = Math.min(hueco, CALLA);
    if (this.lenta === 0) this.viva = this.lenta = m;
    else {
      this.viva += (m - this.viva) * (1 - Math.exp(-dt / 30));
      this.lenta += (m - this.lenta) * (1 - Math.exp(-dt / 160));
    }
    // a wheel that keeps turning at its pace: that is no inertia
    this.firme = m >= MINIMO && this.viva >= this.lenta * 0.97 ? this.firme + dt : 0;
    if (!libre) { this.gastado = true; this.suma = 0; this.firme = 0; return 0; }
    if (this.gastado && (crece || this.firme > 260)) { this.gastado = false; this.suma = 0; }
    if (this.gastado) return 0;
    this.suma += m;
    if (this.suma < MINIMO) return 0;
    this.gastado = true;
    this.suma = this.firme = 0;
    return s;
  }
  private empieza(s: Paso) {
    this.dir = s;
    this.suma = this.viva = this.lenta = this.firme = 0;
    this.gastado = false;
  }
}

/** How far a finger has to go, in CSS px, to mean it. */
const TIRON = 14;
export class Dedo {
  private x = 0;
  private y = 0;
  private vale = false;
  empieza(x: number, y: number, libre: boolean) { this.x = x; this.y = y; this.vale = libre; }
  suelta() { this.vale = false; }
  mueve(x: number, y: number): Paso {
    if (!this.vale) return 0;
    const dx = x - this.x, dy = this.y - y;
    if (Math.hypot(dx, dy) < TIRON) return 0;
    this.vale = false;
    return Math.abs(dy) > Math.abs(dx) ? signo(dy) : 0;
  }
}

/*
 * The visible ink cursor (spec §8h, owner's addition to Task 4e; Task 5f: a brush dragging ink over wet paper):
 *  - on a fine pointer, a brush tip follows the cursor, leaning into its travel on a spring and straightening at
 *    rest (tipLean.ts), pressing down (a touch larger, eased) while a button is held; the native cursor stays on links, buttons and fields (and over
 *    a stall the plaza's own pointer), where the tip steps aside;
 *  - the cursor, and a finger dragging, leave a trail of ink (inkStroke.ts): thick and pooled when slow, thin and
 *    breaking into dry streaks when fast, a darker wet rim, a soft bleed spreading as it ages, gone in INK_DRY s;
 *    it tapers in, a pause leaves a pooled dot, a sharp turn or a flick throws a few droplets; a tap leaves a dab.
 *  - one fixed 2D canvas, redrawn only while some of it is still wet. It is drawn opaque, from the paper's white
 *    toward ink, and the canvas multiplies onto the page (globals.css: white leaves it untouched, overlaps never
 *    stack into beads); under the water it inverts and screens, light ink on the dark.
 * Decoration only (aria-hidden, no pointer events). Under reduced motion only the tip: no trail. With the film's
 * stage not ready, or a live site open over it (its layer zooms then), no ink at all.
 */
import { INK_DRY, ageOf, dropletsAt, dryness, taper, widthAt, type Droplet } from './inkStroke';
import { createTipLean, leanMove, leanStep } from './tipLean';

/** How long the trail takes to dry (s). */
export const DRY = INK_DRY;

/** One dab of the trail: where, when (s, the page's clock), how wide (CSS px), how dry the brush ran (0..1), its place in its stroke. */
export interface Dab {
  x: number;
  y: number;
  t: number;
  r: number;
  dry?: number;
  i?: number;
  pool?: boolean;
  /** (a dab the brush rested on: it has left its pooled dot) */
  pooled?: boolean;
}

/** How much of a dab is left at age `age` (s): 1 wet .. 0 dry. Pure. */
export const wetness = (age: number): number => ageOf(age).ink;

/** The dabs still wet at time `now` (s), oldest first. Pure. */
export const wetDabs = <T extends { t: number }>(dabs: readonly T[], now: number): T[] => dabs.filter((d) => now - d.t < DRY);

/** What the native cursor keeps (the tip steps aside over it). */
const NATIVE = 'a, button, [role="button"], input, select, textarea, label, summary, [contenteditable], p, li';

/** The ink's colour (sumi), and a tone between the paper's white and it (k 0..1), opaque. */
const INK = [20, 16, 13];
const tone = (k: number) => `rgb(${INK.map((c) => Math.round(255 + (c - 255) * Math.max(0, Math.min(1, k)))).join(',')})`;
/** A stable hash (0..1) for a dab's bristle gaps. */
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export function connectInkCursor(): () => void {
  if (typeof matchMedia !== 'function') return () => undefined;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const html = document.documentElement;
  // (never over a visitor's own enlarged or high-contrast cursor: globals.css hides nothing there either)
  const fine = matchMedia('(hover: hover) and (pointer: fine) and (not (forced-colors: active)) and (not (prefers-contrast: more))');

  /* the trail: one canvas over the page, its own size in device pixels (none under reduced motion) */
  const canvas = reduced ? null : document.createElement('canvas');
  if (canvas) {
    canvas.setAttribute('aria-hidden', 'true');
    canvas.dataset.inkTrail = '';
    canvas.dataset.live = '0';
    canvas.className = 'ink-trail';
  }
  /** Whether ink may be laid now: the film playing, no live site over it. */
  const inking = () => html.dataset.stage === 'ready' && html.dataset.live === undefined;
  // The trail lives inside the film's canvas host (review n2): on the paper, under every word and every block
  // of the page (the contact, the footer, the cue), and nowhere at all when the film is not playing (review 5c m1:
  // the stage is asked first, so nothing is added while it is not).
  const host = () => {
    if (!canvas || !inking()) return null;
    const h = document.querySelector<HTMLElement>('[data-film-canvas]');
    if (h && canvas.parentElement !== h) h.append(canvas);
    return h;
  };
  const g = canvas?.getContext('2d') ?? null;
  // Ink needs no retina: one backing pixel per CSS pixel at most.
  let dpr = 1;
  const size = () => {
    if (!canvas) return;
    dpr = Math.min(window.devicePixelRatio || 1, 1);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
  };
  size();
  let dabs: Dab[] = [];
  let drops: (Droplet & { x: number; y: number; t: number })[] = [];
  let frame = 0;
  const now = () => performance.now() / 1000;
  /** What the last frame drew on (CSS px), cleared before the next: never the whole layer. */
  let dirty: { x0: number; y0: number; x1: number; y1: number } | null = null;
  const grow = (x: number, y: number, pad: number) => {
    dirty = dirty
      ? { x0: Math.min(dirty.x0, x - pad), y0: Math.min(dirty.y0, y - pad), x1: Math.max(dirty.x1, x + pad), y1: Math.max(dirty.y1, y + pad) }
      : { x0: x - pad, y0: y - pad, x1: x + pad, y1: y + pad };
  };
  /** The strokes as runs of dabs (a new stroke where the pointer lifted or rested). */
  const strokes = () => {
    const out: Dab[][] = [];
    for (const d of dabs) {
      const run = out.at(-1);
      if (run && d.t - run[run.length - 1].t <= 0.25 && !d.pool) run.push(d);
      else out.push([d]);
    }
    return out;
  };
  const draw = () => {
    frame = 0;
    if (!g || !canvas) return;
    const t = now();
    if (!inking()) {
      dabs = [];
      drops = [];
    }
    dabs = wetDabs(dabs, t);
    drops = wetDabs(drops, t);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (dirty) g.clearRect(dirty.x0, dirty.y0, dirty.x1 - dirty.x0, dirty.y1 - dirty.y0);
    dirty = null;
    for (const d of dabs) grow(d.x, d.y, d.r * 2 + 4);
    for (const d of drops) grow(d.x, d.y, d.r + 2);
    const runs = strokes();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // three passes, each under the next: the bleed spreading into the paper, the body (wet, or in dry streaks),
    // the darker wet rim; then the pools and the droplets. Opaque tones: overlaps never stack.
    for (const pass of ['bleed', 'body', 'rim'] as const) {
      for (const run of runs) {
        for (let k = 1; k < run.length; k++) {
          const [a, b] = [run[k - 1], run[k]];
          const { ink, bleed } = ageOf(t - b.t);
          if (ink <= 0) continue;
          const w = b.r * taper(b.i ?? k);
          const dry = b.dry ?? 0;
          if (pass === 'bleed') {
            g.strokeStyle = tone(0.1 * ink);
            g.lineWidth = w * (1.15 + 0.9 * bleed);
            g.beginPath();
            g.moveTo(a.x, a.y);
            g.lineTo(b.x, b.y);
            g.stroke();
          } else if (pass === 'body') {
            if (dry < 0.12) {
              g.strokeStyle = tone(0.84 * ink);
              g.lineWidth = w;
              g.beginPath();
              g.moveTo(a.x, a.y);
              g.lineTo(b.x, b.y);
              g.stroke();
            } else {
              // flying white: the dry brush splays and splits into streaks, some skipping the paper
              const n = 5;
              const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
              const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
              const ws = w * (1 + 2.4 * dry);
              g.lineWidth = Math.max(0.8, (w / n) * 1.6);
              g.strokeStyle = tone(0.78 * ink);
              for (let s = 0; s < n; s++) {
                // each bristle keeps its gap along a stretch (a streak, not a dotted line)
                if (hash(Math.floor((b.i ?? k) / 3) * 0.37 + s * 1.91 + Math.floor(b.t)) < dry * 0.55) continue;
                const o = (s / (n - 1) - 0.5) * ws;
                g.beginPath();
                g.moveTo(a.x + nx * o, a.y + ny * o);
                g.lineTo(b.x + nx * o, b.y + ny * o);
                g.stroke();
              }
            }
          } else if (dry < 0.5) {
            // the wet rim: a hair darker where the ink gathers at the edges
            const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
            g.strokeStyle = tone(0.8 * ink);
            g.lineWidth = 0.8;
            for (const side of [-1, 1]) {
              const o = (side * w) / 2.15;
              g.beginPath();
              g.moveTo(a.x + nx * o, a.y + ny * o);
              g.lineTo(b.x + nx * o, b.y + ny * o);
              g.stroke();
            }
          }
        }
      }
    }
    for (const d of dabs) {
      if (!d.pool) continue;
      const { ink, bleed } = ageOf(t - d.t);
      g.fillStyle = tone(0.1 * ink);
      g.beginPath();
      g.arc(d.x, d.y, d.r * (0.8 + 0.7 * bleed), 0, Math.PI * 2);
      g.fill();
      g.fillStyle = tone(0.7 * ink);
      g.beginPath();
      g.arc(d.x, d.y, d.r * 0.55, 0, Math.PI * 2);
      g.fill();
    }
    for (const d of drops) {
      const { ink } = ageOf(t - d.t);
      g.fillStyle = tone(0.72 * ink);
      g.beginPath();
      g.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      g.fill();
    }
    canvas.dataset.live = String(dabs.length + drops.length);
    if (dabs.length || drops.length) frame = requestAnimationFrame(draw);
  };
  let last: Dab | null = null;
  let dir = 0;
  let dropAt = 0;
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const kick = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  const add = (x: number, y: number) => {
    if (!host()) return;
    const t = now();
    // a pause: where the brush rested, one pooled dot per rest (a slow creep never strings blots: review 5f, m2)
    if (last && !last.pooled && t - last.t > 0.18 && Math.hypot(x - last.x, y - last.y) < 30) {
      dabs.push({ x: last.x, y: last.y, t, r: widthAt(0) * 0.55, pool: true });
      last.pooled = true;
    }
    if (last && Math.hypot(x - last.x, y - last.y) < 3) return;
    const fresh = !last || t - last.t > 0.25;
    const speed = last && !fresh ? Math.hypot(x - last.x, y - last.y) / Math.max(t - last.t, 1 / 120) : 0;
    const heading = last ? Math.atan2(y - last.y, x - last.x) : dir;
    const turn = Math.atan2(Math.sin(heading - dir), Math.cos(heading - dir));
    // a sharp turn or a flick throws a few droplets off the outside of the stroke (a few a second at most)
    if (!fresh && last && t - dropAt > 0.3) {
      const ds = dropletsAt({ turn, speed }, rnd);
      if (ds.length) {
        dropAt = t;
        const out = heading + (turn > 0 ? -Math.PI / 2 : Math.PI / 2);
        for (const d of ds) drops.push({ ...d, x: x + Math.cos(out) * d.dist + Math.cos(heading) * d.along, y: y + Math.sin(out) * d.dist + Math.sin(heading) * d.along, t });
      }
    }
    dir = heading;
    // the width eases toward the speed's (never jumps), the stroke tapering in
    const r = fresh ? widthAt(0) : 0.6 * (last?.r ?? widthAt(speed)) + 0.4 * widthAt(speed);
    last = { x, y, t, r, dry: fresh ? 0 : dryness(speed), i: fresh ? 0 : (last?.i ?? 0) + 1 };
    dabs.push(last);
    kick();
  };
  /** A tap: a small dab of ink where the finger landed. */
  const dab = (x: number, y: number) => {
    if (!host()) return;
    dabs.push({ x, y, t: now(), r: widthAt(0) * 0.7, pool: true });
    kick();
  };

  /* the brush tip (fine pointers only) */
  const tip = document.createElement('div');
  tip.setAttribute('aria-hidden', 'true');
  tip.dataset.inkTip = '';
  tip.className = 'ink-tip';
  // a brush: the wet point at the hotspot, the bristles thickening toward the ferrule, a little of the handle
  tip.innerHTML =
    '<svg viewBox="0 0 30 30" width="30" height="30"><path d="M1 1 C 3 3.5, 7 7, 11.5 11 C 14 13.4, 15.2 15.8, 14.4 17.6 C 13.6 19.2, 11.2 19.4, 9.4 18 C 6 14.6, 3 8.5, 1 1 Z" fill="#14100d" stroke="#f6efe0" stroke-width="1.2" stroke-linejoin="round"/><path d="M12.2 17.8 L 15.6 21.2 L 18.4 18.4 L 15 15" fill="#8a5a2b" stroke="#f6efe0" stroke-width="1" stroke-linejoin="round"/><path d="M16.8 19.9 L 27.5 29 L 29 27.5 L 19.9 16.8 Z" fill="#3a2a1c" stroke="#f6efe0" stroke-width="1" stroke-linejoin="round"/></svg>';
  document.body.append(tip);
  let tipOn = false;
  const setTip = (on: boolean) => {
    if (on === tipOn) return; // written only when it changes, never on every move
    tipOn = on;
    if (on) html.dataset.inkTip = '';
    else delete html.dataset.inkTip;
  };
  /**
   * The tip's lean (deg): it leans into the travel on a spring, from the pointer's velocity per second, and
   * straightens once the pointer rests (tipLean.ts), in a small rAF loop that stops when it is upright. Its press
   * (held down: a touch larger) is the CSS `scale` (globals.css html[data-ink-press]), eased there.
   */
  const leaning = createTipLean();
  let leanFrame = 0;
  let leanAt = 0;
  let tx = 0, ty = 0;
  const place = () => {
    tip.style.transform = `translate(${tx}px, ${ty}px) rotate(${leaning.lean.x.toFixed(1)}deg)`;
  };
  const leanTick = (ms: number) => {
    const t = ms / 1000;
    const live = leanStep(leaning, t, Math.min(0.1, Math.max(0, t - leanAt)));
    leanAt = t;
    place();
    leanFrame = live ? requestAnimationFrame(leanTick) : 0;
  };

  const move = (e: PointerEvent) => {
    const touchDrag = e.pointerType !== 'mouse' && e.buttons > 0;
    if (canvas && (e.pointerType === 'mouse' || touchDrag)) add(e.clientX, e.clientY);
    if (e.pointerType === 'mouse' && fine.matches) {
      // the hotspot follows at once; the lean follows the travel on its own frames
      tx = e.clientX;
      ty = e.clientY;
      place();
      if (!reduced) {
        leanMove(leaning, tx, ty, e.timeStamp / 1000);
        if (!leanFrame) {
          leanAt = performance.now() / 1000;
          leanFrame = requestAnimationFrame(leanTick);
        }
      }
      const over = e.target instanceof Element && e.target.closest(NATIVE);
      setTip(!over && html.dataset.hubHover === undefined);
    }
  };
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') html.dataset.inkPress = '';
    else if (canvas) dab(e.clientX, e.clientY);
    move(e);
  };
  const lift = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') delete html.dataset.inkPress;
    else last = null;
  };
  const out = (e: PointerEvent) => {
    if (!e.relatedTarget) {
      setTip(false);
      last = null;
    }
  };
  // The layer's first strokes, made once as the film is ready, in paper white (invisible on the paper) and cleared
  // the next frame: the GPU builds what a stroke, a cap and a pool take then, during the load, not under the first
  // move of the pointer or the first scroll (a cold shader cache cost ~50 ms there: Task 6a, B).
  let warmed = false;
  const warm = () => {
    if (warmed || !g || !canvas || !host()) return;
    warmed = true;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = tone(0);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(2, 2);
    g.lineTo(8, 6);
    g.stroke();
    g.fillStyle = tone(0);
    g.beginPath();
    g.arc(6, 6, 2, 0, Math.PI * 2);
    g.fill();
    canvas.dataset.live = '1';
    // and the brush tip, all but invisible in the corner (it is composited on its own layer)
    const shown = html.dataset.inkTip !== undefined;
    if (!shown) tip.style.opacity = '0.01';
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        g.clearRect(0, 0, 12, 12);
        if (!dabs.length && !drops.length) canvas.dataset.live = '0';
        tip.style.removeProperty('opacity');
      }),
    );
  };
  const stage = new MutationObserver(() => {
    if (html.dataset.stage === 'ready') warm();
  });
  stage.observe(html, { attributes: true, attributeFilter: ['data-stage'] });
  const opts = { passive: true } as const;
  window.addEventListener('pointermove', move, opts);
  window.addEventListener('pointerdown', down, opts);
  window.addEventListener('pointerup', lift, opts);
  window.addEventListener('pointercancel', lift, opts);
  window.addEventListener('pointerout', out, opts);
  window.addEventListener('resize', size, opts);
  return () => {
    stage.disconnect();
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerdown', down);
    window.removeEventListener('pointerup', lift);
    window.removeEventListener('pointercancel', lift);
    window.removeEventListener('pointerout', out);
    window.removeEventListener('resize', size);
    cancelAnimationFrame(frame);
    cancelAnimationFrame(leanFrame);
    delete html.dataset.inkPress;
    setTip(false);
    canvas?.remove();
    tip.remove();
  };
}

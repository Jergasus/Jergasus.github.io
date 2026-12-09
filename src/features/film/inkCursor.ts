/*
 * The visible ink cursor (spec §8h, owner's addition to Task 4e; Task 5f: a brush dragging ink over wet paper):
 *  - on a fine pointer, a brush tip follows the cursor, leaning into its travel on a spring and straightening at
 *    rest (tipLean.ts), pressing down (a touch larger, eased) while a button is held; the native cursor stays on links, buttons and fields (and over
 *    a stall the plaza's own pointer), where the tip steps aside;
 *  - the cursor, and a finger dragging, leave a trail of ink (inkStroke.ts): thick and pooled when slow, thin and
 *    breaking into dry streaks when fast, a darker wet rim, a soft bleed spreading as it ages, gone in INK_DRY s;
 *    it tapers in, a pause leaves a pooled dot, a sharp turn or a flick throws a few droplets; a tap leaves a dab.
 *    Laid along a smooth curve through every pointer sample (inkPath.ts, Task 6c): round at speed, its dry streaks
 *    breaking up irregularly, a new stroke after a rest or a jump (never a bar across the gap).
 *  - one fixed 2D canvas, redrawn only while some of it is still wet. It is drawn opaque, from the paper's white
 *    toward ink, and the canvas multiplies onto the page (globals.css: white leaves it untouched, overlaps never
 *    stack into beads); under the water it inverts and screens, light ink on the dark.
 * Decoration only (aria-hidden, no pointer events). Under reduced motion only the tip: no trail. With the film's
 * stage not ready, or a live site open over it (its layer zooms then), no ink at all.
 */
import { INK_DRY, ageOf, dropletsAt, widthAt, type Droplet } from './inkStroke';
import { REST_S, brushEnd, brushTo, newBrush, noise1, startAfterRest, startsNewStroke, taperAt, type Brush, type InkPoint } from './inkPath';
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

/**
 * The ink still wet at `now`, kept in place (the arrays are laid oldest first): the dry ones dropped from the front,
 * and at most `max` kept (the oldest, the palest, go first), so a long fast scribble has a bounded cost a frame (Task 6c
 * fix round 1, m6). No allocation.
 */
export function pruneDry<T extends { t: number }>(dabs: T[], now: number, max = Infinity): void {
  let i = 0;
  while (i < dabs.length && now - dabs[i].t >= DRY) i++;
  i = Math.max(i, dabs.length - max);
  if (i > 0) dabs.splice(0, i);
}
/** At most this many points of ink wet at once (~7000 px of travel at the 3.5 px step): 11 passes walk them a frame. */
export const MAX_INK = 2000;

/** What the native cursor keeps (the tip steps aside over it). */
const NATIVE = 'a, button, [role="button"], input, select, textarea, label, summary, [contenteditable], p, li';

/** The ink's colour (sumi), and a tone between the paper's white and it (k 0..1), opaque. */
const INK = [20, 16, 13];
const tone = (k: number) => `rgb(${INK.map((c) => Math.round(255 + (c - 255) * Math.max(0, Math.min(1, k)))).join(',')})`;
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
  /** The ink laid (inkPath.ts: points along each stroke's curve), the pooled dots, the droplets. */
  let ink: InkPoint[] = [];
  let pools: Dab[] = [];
  let drops: (Droplet & { x: number; y: number; t: number })[] = [];
  let frame = 0;
  // (E2E only, inlined away in the deploy build: `window.__inkNow` holds the trail's clock, s, so a check can measure the
  // ink it laid without it drying under a loaded machine: fix round 2)
  const now = () => (process.env.NEXT_PUBLIC_E2E === '1' && typeof window.__inkNow === 'number' ? window.__inkNow : performance.now() / 1000);
  /** What the last frame drew on (CSS px), cleared before the next: never the whole layer. */
  let dirty: { x0: number; y0: number; x1: number; y1: number } | null = null;
  const grow = (x: number, y: number, pad: number) => {
    dirty = dirty
      ? { x0: Math.min(dirty.x0, x - pad), y0: Math.min(dirty.y0, y - pad), x1: Math.max(dirty.x1, x + pad), y1: Math.max(dirty.y1, y + pad) }
      : { x0: x - pad, y0: y - pad, x1: x + pad, y1: y + pad };
  };
  /**
   * One pass along the strokes as few paths as it can: consecutive points of a stroke joined, a path stroked and the
   * next begun where its tone or width (quantized) changes or the ink breaks off. `style` gives a point's tone, width
   * and offset across the stroke (px along its normal), or null where this pass lays nothing.
   */
  interface Look {
    tone: number;
    width: number;
    off: number;
  }
  type Style = (p: InkPoint, ink: number, bleed: number, out: Look) => boolean;
  const look: Look = { tone: 0, width: 0, off: 0 };
  /** The quantized tones' colours, made once (a pass changes its path only where its tone or width steps). */
  const TONES = Array.from({ length: 33 }, (_, i) => tone(i / 32));
  const pass = (t: number, style: Style) => {
    if (!g) return;
    let open = false;
    let kTone = -1, kWidth = -1;
    let seed = -1;
    for (const p of ink) {
      const age = (t - p.t) / DRY;
      const k = age >= 1 ? 0 : age <= 0 ? 1 : (1 - age) ** 1.3;
      const shown = k > 0 && style(p, k, age <= 0 ? 0 : Math.sqrt(Math.min(1, age)), look);
      if (!shown || p.seed !== seed) {
        if (open) g.stroke();
        open = false;
        seed = p.seed;
        if (!shown) continue;
      }
      const x = p.x + p.nx * look.off, y = p.y + p.ny * look.off;
      const tn = Math.max(0, Math.min(32, Math.round(look.tone * 32)));
      const width = Math.max(0.6, Math.round(look.width * 4) / 4);
      if (!open) {
        g.strokeStyle = TONES[tn];
        g.lineWidth = width;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 0.01, y);
        open = true;
      } else if (tn !== kTone || width !== kWidth) {
        g.lineTo(x, y);
        g.stroke();
        g.strokeStyle = TONES[tn];
        g.lineWidth = width;
        g.beginPath();
        g.moveTo(x, y);
      } else g.lineTo(x, y);
      kTone = tn;
      kWidth = width;
    }
    if (open) g.stroke();
  };
  /** The dry brush's bristles: how many, and the breakup (inkPath.ts noise1, seeded per stroke: stable as it dries). */
  const BRISTLES = 7;
  const width = (p: InkPoint) => p.r * taperAt(p.s);
  // the passes' looks, made once
  const bleedStyle: Style = (p, k, bleed, o) => {
    o.tone = 0.1 * k;
    o.width = width(p) * (1.15 + 0.9 * bleed);
    o.off = 0;
    return true;
  };
  const bodyStyle: Style = (p, k, _b, o) => {
    if (p.dry >= 0.12) return false;
    o.tone = 0.84 * k;
    o.width = width(p);
    o.off = 0;
    return true;
  };
  // flying white: the dry brush splays and its streaks break up, each its own (noise along and across the stroke),
  // wandering a little, of their own weights, the outer ones breaking first; never parallel rules
  const bristles: Style[] = Array.from({ length: BRISTLES }, (_, b) => {
    const lane = b / (BRISTLES - 1) - 0.5;
    return (p, k, _b, o) => {
      if (p.dry < 0.12) return false;
      const w = width(p);
      // streaks that start and stop at their own places (a slow noise), with the paper's tooth in them (a fine
      // one), the outer bristles running out first
      const on = 0.62 * noise1(p.s / 26 + b * 3.1, p.seed + b) + 0.38 * noise1(p.s / 6 + b * 5.7, p.seed + b + 31);
      if (on < 0.16 + p.dry * (0.24 + 0.4 * Math.abs(lane))) return false;
      // each wanders across the stroke on its own (never a set of parallel rules), of its own weight and tone
      const wander = (noise1(p.s / 30 + b * 7.3, p.seed + 3) - 0.5) * w * 0.9;
      const own = noise1(b * 2.37 + 0.5, p.seed + 17);
      o.tone = (0.62 + 0.24 * own) * k;
      o.width = (w / BRISTLES) * (0.7 + 1.6 * own * noise1(p.s / 18 + b * 1.7, p.seed + 23));
      o.off = lane * w * (1 + 1.2 * p.dry) + wander;
      return true;
    };
  });
  // the wet rim: a hair darker where the ink gathers at the edges (only on the wet body: round dry streaks it
  // outlined a tube)
  const rims: Style[] = [-1, 1].map((side) => (p, k, _b, o) => {
    if (p.dry >= 0.12) return false;
    o.tone = 0.8 * k;
    o.width = 0.8;
    o.off = (side * width(p)) / 2.15;
    return true;
  });
  const draw = () => {
    frame = 0;
    if (!g || !canvas) return;
    const t = now();
    if (!inking()) {
      ink = [];
      pools = [];
      drops = [];
      brush = null;
    }
    // a rest ends the stroke: its curve laid on to where the brush stopped
    if (brush && t - brush.pts[brush.pts.length - 1].t > REST_S) brushEnd(brush, ink);
    pruneDry(ink, t, MAX_INK);
    pruneDry(pools, t);
    pruneDry(drops, t);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (dirty) g.clearRect(dirty.x0, dirty.y0, dirty.x1 - dirty.x0, dirty.y1 - dirty.y0);
    dirty = null;
    for (const p of ink) grow(p.x, p.y, p.r * 2.6 + 4);
    for (const d of pools) grow(d.x, d.y, d.r * 2 + 4);
    for (const d of drops) grow(d.x, d.y, d.r + 2);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // three passes, each under the next: the bleed spreading into the paper, the body (wet, or the dry brush's
    // streaks), the darker wet rim; then the pools and the droplets. Opaque tones: overlaps never stack.
    pass(t, bleedStyle);
    pass(t, bodyStyle);
    for (const style of bristles) pass(t, style);
    for (const style of rims) pass(t, style);
    for (const d of pools) {
      const { ink: k, bleed } = ageOf(t - d.t);
      g.fillStyle = tone(0.1 * k);
      g.beginPath();
      g.arc(d.x, d.y, d.r * (0.8 + 0.7 * bleed), 0, Math.PI * 2);
      g.fill();
      g.fillStyle = tone(0.7 * k);
      g.beginPath();
      g.arc(d.x, d.y, d.r * 0.55, 0, Math.PI * 2);
      g.fill();
    }
    for (const d of drops) {
      const { ink: k } = ageOf(t - d.t);
      g.fillStyle = tone(0.72 * k);
      g.beginPath();
      g.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      g.fill();
    }
    const live = ink.length + pools.length + drops.length;
    canvas.dataset.live = String(live);
    // (and while a stroke is under way: its rest is noticed here)
    if (live || (brush !== null && brush.pts.length > 1)) frame = requestAnimationFrame(draw);
  };
  /** The stroke under way (inkPath.ts), where it rested, how it turned. */
  let brush: Brush | null = null;
  let rested: { x: number; y: number; t: number } | null = null;
  let dir = 0;
  let dropAt = 0;
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const kick = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  /** Ends the stroke under way (a lift, the pointer gone, a hidden tab): the next move starts a new one. */
  const lift = () => {
    if (brush) brushEnd(brush, ink);
    brush = null;
    rested = null;
  };
  const add = (x: number, y: number, t: number) => {
    if (!host()) return;
    if (startsNewStroke(brush, x, y, t)) {
      const last = brush ? brush.pts[brush.pts.length - 1] : null;
      if (brush) brushEnd(brush, ink);
      const rest = last && t - last.t > REST_S ? last : null;
      // a pause: where the brush rested, one pooled dot per rest (a slow creep never strings blots: review 5f, m2)
      if (rest && t - rest.t > 0.18 && Math.hypot(x - rest.x, y - rest.y) < 30 && rested !== rest) {
        pools.push({ x: rest.x, y: rest.y, t, r: widthAt(0) * 0.55, pool: true });
        rested = rest;
      }
      // a short move on from a rest starts there, tapering out of the pool; a longer one is a jump: it starts where
      // it lands (inkPath.ts startAfterRest)
      const from = startAfterRest(rest, x, y);
      brush = from ? newBrush(from.x, from.y, t - 1 / 120) : newBrush(x, y, t);
      if (!from) {
        kick();
        return;
      }
    }
    const b = brush!;
    const last = b.pts[b.pts.length - 1];
    if (Math.hypot(x - last.x, y - last.y) < 1) return;
    const heading = Math.atan2(y - last.y, x - last.x);
    const speed = brushTo(b, x, y, t, ink);
    const turn = Math.atan2(Math.sin(heading - dir), Math.cos(heading - dir));
    if (b.pts.length > 2 && t - dropAt > 0.3) {
      // a sharp turn or a flick throws a few droplets off the outside of the stroke (a few a second at most)
      const ds = dropletsAt({ turn, speed }, rnd);
      if (ds.length) {
        dropAt = t;
        const out = heading + (turn > 0 ? -Math.PI / 2 : Math.PI / 2);
        for (const d of ds) drops.push({ ...d, x: x + Math.cos(out) * d.dist + Math.cos(heading) * d.along, y: y + Math.sin(out) * d.dist + Math.sin(heading) * d.along, t });
      }
      // a hard reversal: the brush pivots there, a small pool where it turned (never crossing lines)
      if (Math.abs(turn) > 2.4 && speed > 300) pools.push({ x: last.x, y: last.y, t, r: b.r * 0.42, pool: true });
    }
    dir = heading;
    kick();
  };
  /** A tap: a small dab of ink where the finger landed. */
  const dab = (x: number, y: number) => {
    if (!host()) return;
    pools.push({ x, y, t: now(), r: widthAt(0) * 0.7, pool: true });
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
    if (canvas && (e.pointerType === 'mouse' || touchDrag)) {
      // every sample the browser has since the last event (a fast move: its curve, not a chord)
      const all = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      if (all.length > 1) for (const c of all) add(c.clientX, c.clientY, c.timeStamp / 1000);
      else add(e.clientX, e.clientY, e.timeStamp / 1000);
    }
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
  const up = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') delete html.dataset.inkPress;
    else lift();
  };
  const out = (e: PointerEvent) => {
    if (!e.relatedTarget) {
      setTip(false);
      lift();
    }
  };
  const hidden = () => {
    if (document.hidden) lift();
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
        if (!ink.length && !pools.length && !drops.length) canvas.dataset.live = '0';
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
  window.addEventListener('pointerup', up, opts);
  window.addEventListener('pointercancel', up, opts);
  document.addEventListener('visibilitychange', hidden);
  window.addEventListener('pointerout', out, opts);
  window.addEventListener('resize', size, opts);
  return () => {
    stage.disconnect();
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerdown', down);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    document.removeEventListener('visibilitychange', hidden);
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

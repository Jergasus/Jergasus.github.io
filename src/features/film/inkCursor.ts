/*
 * The visible ink cursor (spec §8h, owner's addition to Task 4e):
 *  - on a fine pointer, a brush tip follows the cursor; the native cursor stays on links, buttons and fields
 *    (and over a stall the plaza's own pointer), where the tip steps aside;
 *  - the cursor, and a finger dragging, leave a trail of ink wash that dries away in DRY seconds, drawn on one
 *    fixed 2D canvas that is only redrawn while some of it is still wet.
 * Decoration only (aria-hidden, no pointer events). Under reduced motion neither is made: the words keep their
 * static highlight (inkWords.ts, globals.css).
 */

/** How long the trail takes to dry (s). */
export const DRY = 1.2;

/** One dab of the trail: where, when (s, the page's clock), how wide (CSS px). */
export interface Dab {
  x: number;
  y: number;
  t: number;
  r: number;
}

/** How much of a dab is left at age `age` (s): 1 wet .. 0 dry. Pure. */
export const wetness = (age: number): number => (age >= DRY ? 0 : age <= 0 ? 1 : (1 - age / DRY) ** 1.4);

/** The dabs still wet at time `now` (s), oldest first. Pure. */
export const wetDabs = (dabs: readonly Dab[], now: number): Dab[] => dabs.filter((d) => now - d.t < DRY);

/** What the native cursor keeps (the tip steps aside over it). */
const NATIVE = 'a, button, [role="button"], input, select, textarea, label, summary, [contenteditable], p, li';

export function connectInkCursor(): () => void {
  if (typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) return () => undefined;
  const html = document.documentElement;
  // (never over a visitor's own enlarged or high-contrast cursor: globals.css hides nothing there either)
  const fine = matchMedia('(hover: hover) and (pointer: fine) and (not (forced-colors: active)) and (not (prefers-contrast: more))');

  /* the trail: one canvas over the page, its own size in device pixels */
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.inkTrail = '';
  canvas.dataset.live = '0';
  canvas.className = 'ink-trail';
  // The trail lives inside the film's canvas host (review n2): on the paper, under every word and every block
  // of the page (the contact, the footer, the cue), and nowhere at all when the film is not playing.
  const host = () => {
    const h = document.querySelector<HTMLElement>('[data-film-canvas]');
    if (h && canvas.parentElement !== h) h.append(canvas);
    return h;
  };
  const g = canvas.getContext('2d');
  // A soft wash needs no retina: one backing pixel per CSS pixel at most.
  let dpr = 1;
  const size = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 1);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
  };
  size();
  let dabs: Dab[] = [];
  let frame = 0;
  const now = () => performance.now() / 1000;
  /** What the last frame drew on (CSS px), cleared before the next: never the whole layer. */
  let dirty: { x0: number; y0: number; x1: number; y1: number } | null = null;
  const draw = () => {
    frame = 0;
    if (!g) return;
    const t = now();
    dabs = wetDabs(dabs, t);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (dirty) g.clearRect(dirty.x0, dirty.y0, dirty.x1 - dirty.x0, dirty.y1 - dirty.y0);
    dirty = null;
    for (const d of dabs) {
      const pad = d.r * 2.4 + 2;
      dirty = dirty
        ? { x0: Math.min(dirty.x0, d.x - pad), y0: Math.min(dirty.y0, d.y - pad), x1: Math.max(dirty.x1, d.x + pad), y1: Math.max(dirty.y1, d.y + pad) }
        : { x0: d.x - pad, y0: d.y - pad, x1: d.x + pad, y1: d.y + pad };
    }
    g.lineCap = 'butt'; // segments meet without overlapping (no beads of doubled wash)
    g.lineJoin = 'round';
    for (let i = 1; i < dabs.length; i++) {
      const [a, b] = [dabs[i - 1], dabs[i]];
      if (b.t - a.t > 0.25) continue; // a new stroke (the pointer lifted or rested)
      const age = t - b.t;
      const w = wetness(age);
      // the wash: wide and pale, spreading a little as it dries; a darker wet core while it is fresh
      g.strokeStyle = `rgba(22, 17, 14, ${0.09 * w})`;
      g.lineWidth = b.r * 2.4 * (1 + 0.7 * (1 - w)); // a bloom that spreads as it dries
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
      g.strokeStyle = `rgba(16, 12, 10, ${0.12 * w * w})`;
      g.lineWidth = b.r * 0.7;
      g.stroke();
    }
    canvas.dataset.live = String(dabs.length);
    if (dabs.length) frame = requestAnimationFrame(draw);
  };
  let last: Dab | null = null;
  const add = (x: number, y: number) => {
    if (!host() || html.dataset.stage !== 'ready') return;
    const t = now();
    if (last && Math.hypot(x - last.x, y - last.y) < 3) return;
    const speed = last ? Math.hypot(x - last.x, y - last.y) / Math.max(t - last.t, 1 / 120) : 0;
    const r = Math.max(3, 9 - speed / 400); // a quick stroke is thinner
    last = { x, y, t, r };
    dabs.push(last);
    if (!frame) frame = requestAnimationFrame(draw);
  };

  /* the brush tip (fine pointers only) */
  const tip = document.createElement('div');
  tip.setAttribute('aria-hidden', 'true');
  tip.dataset.inkTip = '';
  tip.className = 'ink-tip';
  tip.innerHTML =
    '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M2 2 C 8 3, 16 9, 21 18 C 22.5 21, 19.5 23, 17.5 21 C 12 16, 5 9, 2 2 Z" fill="#14100d" stroke="#f6efe0" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  document.body.append(tip);
  let tipOn = false;
  const setTip = (on: boolean) => {
    if (on === tipOn) return; // written only when it changes, never on every move
    tipOn = on;
    if (on) html.dataset.inkTip = '';
    else delete html.dataset.inkTip;
  };

  const move = (e: PointerEvent) => {
    const touchDrag = e.pointerType !== 'mouse' && e.buttons > 0;
    if (e.pointerType === 'mouse' || touchDrag) add(e.clientX, e.clientY);
    if (e.pointerType === 'mouse' && fine.matches) {
      tip.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      const over = e.target instanceof Element && e.target.closest(NATIVE);
      setTip(!over && html.dataset.hubHover === undefined);
    }
  };
  const lift = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') last = null;
  };
  const out = (e: PointerEvent) => {
    if (!e.relatedTarget) {
      setTip(false);
      last = null;
    }
  };
  const opts = { passive: true } as const;
  window.addEventListener('pointermove', move, opts);
  window.addEventListener('pointerdown', move, opts);
  window.addEventListener('pointerup', lift, opts);
  window.addEventListener('pointercancel', lift, opts);
  window.addEventListener('pointerout', out, opts);
  window.addEventListener('resize', size, opts);
  return () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerdown', move);
    window.removeEventListener('pointerup', lift);
    window.removeEventListener('pointercancel', lift);
    window.removeEventListener('pointerout', out);
    window.removeEventListener('resize', size);
    cancelAnimationFrame(frame);
    setTip(false);
    canvas.remove();
    tip.remove();
  };
}

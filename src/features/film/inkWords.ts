/*
 * The cursor in ink on words (spec §8h, §8i): headings and key words take a wet-ink sheen as the cursor (or a
 * finger) comes near, the nearer the stronger, so it seems to follow it: a halo of the word's own colour (light
 * words glow brighter, dark ink bleeds deeper), its glyphs' colour and contrast untouched. Decoration only: nothing is
 * revealed by it (the words are there, readable and reachable, either way). Under reduced motion it never
 * tracks; a word only takes a static highlight while hovered or focused (globals.css).
 */

/** What counts as a heading or a key word. */
export const INK_WORDS = 'h1, h2, h3, strong, .film-name, .hub-name, [data-ink-word]';
/** How far the light reaches from the cursor (CSS px). */
export const INK_REACH = 140;

/** How lit a word is (0..1) for a pointer at distance d (px) from its box. Pure. */
export const inkAmount = (d: number, reach = INK_REACH): number => (d >= reach ? 0 : 1 - (d / reach) ** 2);

/** The distance (px) from a point to a box (0 inside it). Pure. */
export function boxDistance(x: number, y: number, r: { left: number; top: number; right: number; bottom: number }): number {
  const dx = Math.max(r.left - x, 0, x - r.right);
  const dy = Math.max(r.top - y, 0, y - r.bottom);
  return Math.hypot(dx, dy);
}

/** Follows the pointer (mouse, pen or finger) and lights the words near it; returns its disconnect. */
export function connectInkWords(root: Document = document): () => void {
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return () => undefined;
  let at: { x: number; y: number } | null = null;
  let frame = 0;
  const lit = new Set<HTMLElement>();
  // The words, found once and again only when the page may have changed (a resize, a story, a new section):
  // never a whole-document query on every pointer frame.
  let words: HTMLElement[] = [];
  let foundAt = -Infinity;
  const find = () => {
    words = [...root.querySelectorAll<HTMLElement>(INK_WORDS)];
    foundAt = performance.now();
  };
  const paint = () => {
    frame = 0;
    if (performance.now() - foundAt > 1500) find();
    // Read every box first, then write: no layout forced between the two.
    const next = new Map<HTMLElement, number>();
    if (at) {
      const vw = window.innerWidth, vh = window.innerHeight;
      for (const el of words) {
        const r = el.getBoundingClientRect();
        // hidden, visually hidden (a 1 px clip), or off screen: not a word anyone sees
        if (r.width <= 1 || r.height <= 1 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
        const a = inkAmount(boxDistance(at.x, at.y, r));
        if (a > 0) next.set(el, a);
      }
    }
    for (const el of lit) {
      if (next.has(el)) continue;
      el.style.removeProperty('--ink-a');
      delete el.dataset.inkLit;
    }
    lit.clear();
    for (const [el, a] of next) {
      el.style.setProperty('--ink-a', a.toFixed(3));
      el.dataset.inkLit = '';
      lit.add(el);
    }
  };
  const ask = () => {
    if (!frame) frame = requestAnimationFrame(paint);
  };
  const move = (e: PointerEvent) => {
    at = { x: e.clientX, y: e.clientY };
    ask();
  };
  // A finger lifted (or a cursor gone) leaves no light behind.
  const leave = (e: PointerEvent) => {
    if (e.type === 'pointerout' && (e as PointerEvent & { relatedTarget: unknown }).relatedTarget) return;
    if (e.type === 'pointerup' && e.pointerType === 'mouse') return;
    at = null;
    ask();
  };
  const opts = { passive: true } as const;
  window.addEventListener('pointermove', move, opts);
  window.addEventListener('pointerdown', move, opts);
  window.addEventListener('pointerup', leave, opts);
  window.addEventListener('pointercancel', leave, opts);
  window.addEventListener('pointerout', leave, opts);
  // The words move under a still cursor as the page scrolls; a resize may change which there are.
  window.addEventListener('scroll', ask, opts);
  const refind = () => (foundAt = -Infinity);
  window.addEventListener('resize', refind, opts);
  return () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerdown', move);
    window.removeEventListener('pointerup', leave);
    window.removeEventListener('pointercancel', leave);
    window.removeEventListener('pointerout', leave);
    window.removeEventListener('scroll', ask);
    window.removeEventListener('resize', refind);
    cancelAnimationFrame(frame);
    at = null;
    paint();
  };
}

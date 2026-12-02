/*
 * The cursor in ink on words (spec §8h, §8i): headings and key words brighten like wet ink as the cursor (or a
 * finger) comes near, the nearer the brighter, so the light seems to follow it. Decoration only: nothing is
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
  const paint = () => {
    frame = 0;
    const next = new Set<HTMLElement>();
    if (at) {
      for (const el of root.querySelectorAll<HTMLElement>(INK_WORDS)) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const a = inkAmount(boxDistance(at.x, at.y, r));
        if (a <= 0) continue;
        el.style.setProperty('--ink-a', a.toFixed(3));
        el.dataset.inkLit = '';
        next.add(el);
      }
    }
    for (const el of lit) {
      if (next.has(el)) continue;
      el.style.removeProperty('--ink-a');
      delete el.dataset.inkLit;
    }
    lit.clear();
    for (const el of next) lit.add(el);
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
  // The words move under a still cursor as the page scrolls.
  window.addEventListener('scroll', ask, opts);
  return () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerdown', move);
    window.removeEventListener('pointerup', leave);
    window.removeEventListener('pointercancel', leave);
    window.removeEventListener('pointerout', leave);
    window.removeEventListener('scroll', ask);
    cancelAnimationFrame(frame);
    at = null;
    paint();
  };
}

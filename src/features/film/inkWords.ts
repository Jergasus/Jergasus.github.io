/*
 * The cursor in ink on words (spec §8h, §8i): headings and key words turn to wet ink as the cursor (or a
 * finger) comes near, the nearer the more, so it seems to follow it: the word's colour moves AWAY from its
 * ground (ink darkens on a light ground, a light word brightens on a dark one), so its contrast only ever
 * rises, with a soft bleed of that ink and a thin vermilion glint (globals.css). Decoration only: nothing is
 * revealed by it. Under reduced motion it never tracks; a word only takes a static highlight while hovered or
 * focused.
 */

export type Rgb = readonly number[];

/** A computed colour ('rgb(r, g, b)', 'rgba(r, g, b, a)' or a color-mix's 'color(srgb r g b / a)') as [r, g, b, a]. Pure. */
export function parseRgb(css: string): [number, number, number, number] {
  const srgb = css.match(/color\(srgb\s+([^)]+)\)/);
  if (srgb) {
    const [r, g, b, a = 1] = srgb[1].split(/[\s/]+/).filter(Boolean).map(Number);
    return [r * 255, g * 255, b * 255, a];
  }
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (!m) return [0, 0, 0, 0];
  const [r, g, b, a = 1] = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
  return [r, g, b, a];
}

/** WCAG relative luminance of an sRGB colour (0..255 channels). Pure. */
export function luminance([r, g, b]: Rgb): number {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

/** WCAG contrast ratio between two colours. Pure. */
export function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** A mix of two colours (0 a .. 1 b). Pure. */
export const mixRgb = (a: Rgb, b: Rgb, t: number): number[] => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t);

/** Wet ink, and the pale it brightens to on a dark ground. */
export const WET_INK: Rgb = [16, 12, 10];
export const WET_PALE: Rgb = [253, 249, 240];
/** How far (at full) a lit word moves toward it. */
export const WET = 0.7;

/**
 * Where a word moves when wet: away from its ground, darker if it is darker than the ground, paler if paler, so
 * its contrast only rises (it never passes through the ground's own luminance). Pure.
 */
export const wetInkTo = (text: Rgb, ground: Rgb): Rgb =>
  luminance(text) <= luminance(ground)
    ? WET_INK.map((v, i) => Math.min(v, text[i])) // never a channel lighter than the word already is
    : WET_PALE.map((v, i) => Math.max(v, text[i])); // nor darker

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

/**
 * The ground behind a word: the nearest ancestor with an opaque enough background, below the page's own
 * (whose colour the fixed 3D canvas covers); else `backdrop` (what the film draws there: its paper, or the
 * scroll's dark wall), else the page's.
 */
function groundOf(el: Element, backdrop: () => Rgb | null): Rgb {
  for (let n: Element | null = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
    const c = parseRgb(getComputedStyle(n).backgroundColor);
    if (c[3] >= 0.5) return c;
  }
  return backdrop() ?? parseRgb(getComputedStyle(document.body).backgroundColor);
}

/** Follows the pointer (mouse, pen or finger) and lights the words near it; returns its disconnect. */
export function connectInkWords({ root = document, backdrop = () => null }: { root?: Document; backdrop?: () => Rgb | null } = {}): () => void {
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
    // Read every box (and a newly lit word's colour and ground) first, then write: no layout forced between.
    const next = new Map<HTMLElement, number>();
    const fresh = new Map<HTMLElement, { base: string; to: Rgb; ground: Rgb }>();
    if (at) {
      const vw = window.innerWidth, vh = window.innerHeight;
      for (const el of words) {
        const r = el.getBoundingClientRect();
        // hidden, visually hidden (a 1 px clip), or off screen: not a word anyone sees
        if (r.width <= 1 || r.height <= 1 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
        const a = inkAmount(boxDistance(at.x, at.y, r));
        if (a <= 0) continue;
        next.set(el, a);
        if (!lit.has(el)) {
          const ground = groundOf(el, backdrop);
          const base = getComputedStyle(el).color;
          fresh.set(el, { base, ground, to: wetInkTo(parseRgb(base), ground) });
        }
      }
    }
    for (const el of lit) {
      if (next.has(el)) continue;
      for (const p of ['--ink-a', '--ink-base', '--ink-to']) el.style.removeProperty(p);
      delete el.dataset.inkLit;
      delete el.dataset.inkNearest;
      delete el.dataset.inkGround;
    }
    lit.clear();
    // the vermilion glint goes on the nearest word only
    let nearest: HTMLElement | null = null;
    for (const [el, a] of next) if (!nearest || a > next.get(nearest)!) nearest = el;
    for (const [el, a] of next) {
      if (el === nearest) el.dataset.inkNearest = '';
      else delete el.dataset.inkNearest;
      const f = fresh.get(el);
      if (f) {
        el.style.setProperty('--ink-base', f.base);
        el.style.setProperty('--ink-to', `rgb(${f.to.join(' ')})`);
        el.dataset.inkGround = `rgb(${f.ground.slice(0, 3).map(Math.round).join(', ')})`;
      }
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

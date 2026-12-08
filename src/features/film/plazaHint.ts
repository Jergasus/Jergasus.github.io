/*
 * The plaza's one-time touch hint (Task 6d, item 7, the owner's call): on a touch device, the first time in a session
 * that the plaza is live at rest, a paper tag says how it works ("drag to look around · tap a stall"), then leaves
 * with the first gesture or after HINT_S. Never on a pointer device, never under reduced motion (no film there), never
 * twice in a session. Announced politely (its text is set as it shows); it takes no pointer.
 */
export const HINT_S = 4.5;
const SEEN = 'plaza-hint-seen';

/** Whether the hint is for this visit: a touch-first device, no reduced motion, not seen this session. Pure. */
export function wantsHint({ coarse, reduced, seen }: { coarse: boolean; reduced: boolean; seen: boolean }): boolean {
  return coarse && !reduced && !seen;
}

export function connectPlazaHint(): () => void {
  const el = document.querySelector<HTMLElement>('[data-plaza-hint]');
  if (!el || typeof matchMedia !== 'function') return () => undefined;
  const html = document.documentElement;
  const seen = () => {
    try {
      return sessionStorage.getItem(SEEN) === '1';
    } catch {
      return false;
    }
  };
  let timer = 0;
  let shown = false;
  const hide = () => {
    if (!shown) return;
    shown = false;
    window.clearTimeout(timer);
    el.removeAttribute('data-shown');
    window.removeEventListener('pointerdown', hide);
    window.removeEventListener('wheel', hide);
    // (its words go after it fades, so a screen reader does not find them again)
    window.setTimeout(() => {
      if (!shown) el.textContent = '';
    }, 400);
  };
  const show = () => {
    const coarse = matchMedia('(hover: none) and (pointer: coarse)').matches;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (shown || !wantsHint({ coarse, reduced, seen: seen() })) return;
    shown = true;
    try {
      sessionStorage.setItem(SEEN, '1');
    } catch {
      /* private mode: once per page instead */
    }
    el.textContent = el.dataset.plazaHint ?? '';
    el.setAttribute('data-shown', '');
    timer = window.setTimeout(hide, HINT_S * 1000);
    window.addEventListener('pointerdown', hide, { passive: true });
    window.addEventListener('wheel', hide, { passive: true });
  };
  // the plaza live (at rest: chrome.ts sets html[data-hub] only once the arrival is complete)
  const watch = new MutationObserver(() => {
    if (html.dataset.hub !== undefined && html.dataset.stage === 'ready') show();
    else if (html.dataset.hub === undefined) hide();
  });
  watch.observe(html, { attributes: true, attributeFilter: ['data-hub', 'data-stage'] });
  if (html.dataset.hub !== undefined && html.dataset.stage === 'ready') show();
  return () => {
    watch.disconnect();
    hide();
  };
}

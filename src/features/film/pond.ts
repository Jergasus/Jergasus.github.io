import { filmState } from './state';

/*
 * The koi pond dive (Task 5b, spec §8h/§8i): a tap on the pond (or its key in the plaza's list) drops ink into
 * the water and the camera sinks after it (FilmScene.tsx); under the water the bio, "Construyendo ahora" and
 * the contact come up ([data-pond-panel], HomePage.tsx). Close, Esc and Back surface to the plaza, at the pan
 * it was left. The dive is a history entry (`?estanque`), so Back surfaces; an entry with the parameter
 * loaded afresh (a reload, a shared link) only drops it.
 */

export const POND_PARAM = 'estanque';

/** Whether a point (CSS px) is inside a polygon given as x, y pairs. Pure. */
export function insidePolygon(x: number, y: number, pts: readonly number[]): boolean {
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi, xj, yj] = [pts[2 * i], pts[2 * i + 1], pts[2 * j], pts[2 * j + 1]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether a point (CSS px) is on the pond as it is drawn now. */
export const onPond = (x: number, y: number): boolean => filmState.pond.pts.length >= 6 && insidePolygon(x, y, filmState.pond.pts);

let opener: HTMLElement | null = null;
const panel = () => document.querySelector<HTMLElement>('[data-pond-panel]');
const ours = () => (window.history.state as Record<string, unknown> | null)?.[POND_PARAM] === true;

function show(on: boolean) {
  const p = panel();
  if (!p) return;
  // A dialog while it is open (its own heading names it); the contact block it holds is the page's otherwise.
  if (on) {
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-modal', 'true');
    p.setAttribute('aria-labelledby', 'pond-heading');
  } else {
    p.removeAttribute('role');
    p.removeAttribute('aria-modal');
    p.removeAttribute('aria-labelledby');
  }
}

/** Dives into the pond (from a tap, `from` null; or a key, which gets the focus back on surfacing). */
export function openPond(from: HTMLElement | null = null): void {
  if (filmState.pond.open || filmState.shop.slug || filmState.live) return;
  opener = from;
  filmState.pond.open = true;
  show(true);
  const url = new URL(window.location.href);
  url.searchParams.set(POND_PARAM, '');
  window.history.pushState({ ...(window.history.state as Record<string, unknown> | null), [POND_PARAM]: true }, '', url.pathname + url.search.replace(`${POND_PARAM}=`, POND_PARAM) + url.hash);
  // The focus goes under the water with the view, on its heading, once the panel shows (it cannot take the
  // focus while hidden).
  const t0 = performance.now();
  const focusIn = () => {
    if (!filmState.pond.open) return;
    if (document.documentElement.dataset.pond === 'open') {
      window.setTimeout(() => document.getElementById('pond-heading')?.focus({ preventScroll: true }), 0);
      return;
    }
    if (performance.now() - t0 < 5000) requestAnimationFrame(focusIn);
  };
  requestAnimationFrame(focusIn);
}

/** Back to the plaza (the history entry undone first, when it is ours). */
export function closePond(): void {
  if (!filmState.pond.open) return;
  if (ours()) {
    window.history.back();
    return;
  }
  surface();
}

function surface() {
  filmState.pond.open = false;
  show(false);
  const url = new URL(window.location.href);
  if (url.searchParams.has(POND_PARAM)) {
    url.searchParams.delete(POND_PARAM);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }
  // Back where it was: the key that dived, once the panel has gone (a frame on).
  const back = opener;
  opener = null;
  if (back) requestAnimationFrame(() => back.focus({ preventScroll: true }));
}

/** Mounted with the film: Back, Esc and the close button surface; a stale `?estanque` goes. */
export function connectPond(): () => void {
  const onPop = () => {
    if (filmState.pond.open && !ours()) surface();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !filmState.pond.open || e.defaultPrevented) return;
    e.preventDefault();
    closePond();
  };
  const onClick = (e: MouseEvent) => {
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest('[data-pond-close]')) {
      e.preventDefault();
      closePond();
      return;
    }
    const key = t?.closest<HTMLElement>('[data-pond-key]');
    const stage = document.documentElement.dataset.stage;
    // On the calm page the key is a plain link to the contact; while the film plays it dives.
    if (key && (stage === 'ready' || stage === 'pending') && document.documentElement.dataset.hub !== undefined && e.button === 0 && !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) {
      e.preventDefault();
      openPond(e.detail === 0 ? key : null);
    }
  };
  const url = new URL(window.location.href);
  if (url.searchParams.has(POND_PARAM) && !filmState.pond.open) {
    url.searchParams.delete(POND_PARAM);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }
  window.addEventListener('popstate', onPop);
  window.addEventListener('keydown', onKey);
  document.addEventListener('click', onClick);
  return () => {
    window.removeEventListener('popstate', onPop);
    window.removeEventListener('keydown', onKey);
    document.removeEventListener('click', onClick);
    if (filmState.pond.open) {
      filmState.pond.open = false;
      show(false);
    }
  };
}

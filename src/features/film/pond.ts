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

/** What was made inert while the panel is open (everything beside the panel's branch), to give back. */
let inerted: HTMLElement[] = [];

/**
 * The scene draws the dive (FilmScene sets html[data-pond] as it goes). With no 3D (reduced motion, a failed film)
 * there is no pond to dive into: the calm page shows its bio and contact in place.
 */
const hasScene = () => filmState.canvas;

function show(on: boolean) {
  const p = panel();
  if (!p) return;
  // A modal while it is open: nothing behind it takes the focus or the pointer (it covers all of it).
  for (const el of inerted) el.inert = false;
  inerted = [];
  if (on) {
    for (let node: HTMLElement | null = p; node && node !== document.body; node = node.parentElement) {
      for (const sib of node.parentElement?.children ?? []) {
        if (sib === node || !(sib instanceof HTMLElement) || sib.inert || sib.tagName === 'SCRIPT') continue;
        sib.inert = true;
        inerted.push(sib);
      }
    }
  }
  // Closed with no scene left (it failed under the water): nothing will clear the scene's mark, so this does.
  if (!on && !hasScene()) delete document.documentElement.dataset.pond;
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
  if (!hasScene() || filmState.pond.open || filmState.shop.slug || filmState.live) return;
  opener = from;
  filmState.pond.open = true;
  // At once (the scene moves it on from here): the page beneath is locked (globals.css) from the first frame.
  document.documentElement.dataset.pond = 'diving';
  show(true);
  const url = new URL(window.location.href);
  url.searchParams.set(POND_PARAM, '');
  window.history.pushState({ ...(window.history.state as Record<string, unknown> | null), [POND_PARAM]: true }, '', url.pathname + url.search.replace(`${POND_PARAM}=`, POND_PARAM) + url.hash);
  // The focus goes under the water with the view, on its heading, once the panel shows (it cannot take the
  // focus while hidden): however long the dive takes to start (the film may still be on its way to the plaza).
  const focusIn = () => {
    if (!filmState.pond.open) return;
    if (document.documentElement.dataset.pond === 'open') {
      window.setTimeout(() => document.getElementById('pond-heading')?.focus({ preventScroll: true }), 0);
      return;
    }
    requestAnimationFrame(focusIn);
  };
  requestAnimationFrame(focusIn);
}

/**
 * The scene failed with the pond open: out of it at once, with no history traversal (an async Back could restore
 * the film's scroll over the calm page's landing). Its entry stays, without the parameter.
 */
export function dropPond(): void {
  // (still surfacing, the scene's mark stays: the film's end clears every mode, chrome.ts clearFilmModes)
  if (!filmState.pond.open) return;
  filmState.pond.open = false;
  opener = null;
  show(false);
  delete document.documentElement.dataset.pond;
  const url = new URL(window.location.href);
  if (url.searchParams.has(POND_PARAM) || ours()) {
    url.searchParams.delete(POND_PARAM);
    const state = { ...((window.history.state as Record<string, unknown> | null) ?? {}) };
    delete state[POND_PARAM];
    window.history.replaceState(state, '', url.pathname + url.search + url.hash);
  }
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

/** Fired once the pond has surfaced and the focus is placed (Film.tsx re-reads where the focus is). */
export const POND_SURFACED = 'film:pond-surfaced';

function surface() {
  filmState.pond.open = false;
  show(false);
  const url = new URL(window.location.href);
  if (url.searchParams.has(POND_PARAM)) {
    url.searchParams.delete(POND_PARAM);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }
  // Back where it was: the key that dived, once the panel has gone (a frame on); after a tap, the plaza's list
  // of places (so the focus is never lost on the page's body).
  const back = opener;
  opener = null;
  requestAnimationFrame(() => {
    if (back) back.focus({ preventScroll: true });
    else {
      // (a focus left in the panel is lost too: it is hidden, and its bio would show in the page once the scene's
      // mark is gone; Esc, Back and a tapped close in Safari all leave it there: re-review 6a-2, I-1)
      const list = document.querySelector<HTMLElement>('[data-hub-list]');
      const at = document.activeElement;
      if (list && at && (at === document.body || at.closest('[data-pond-panel]') || !at.checkVisibility?.())) {
        list.tabIndex = -1;
        list.focus({ preventScroll: true });
      }
    }
    // the plaza's chrome takes its place again (Film.tsx: where the focus is decides it)
    window.dispatchEvent(new Event(POND_SURFACED));
  });
}

/** Mounted with the film: Back, Esc and the close button surface; a stale `?estanque` goes. */
export function connectPond(): () => void {
  const onPop = () => {
    if (filmState.pond.open && !ours()) surface();
  };
  const onKey = (e: KeyboardEvent) => {
    // The key is a button while the film plays: Space dives as Enter does.
    const key = e.key === ' ' && e.target instanceof Element ? e.target.closest<HTMLElement>('[data-pond-key][role="button"]') : null;
    if (key && !filmState.pond.open) {
      e.preventDefault();
      openPond(key);
      return;
    }
    // A modal: Tab from its last control comes round to its first (and Shift+Tab the other way), never out.
    if (e.key === 'Tab' && filmState.pond.open) {
      const p = panel();
      const all = p ? [...p.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.hasAttribute('disabled') && el.checkVisibility?.() !== false) : [];
      if (all.length) {
        const [first, last] = [all[0], all[all.length - 1]];
        const at = document.activeElement;
        if (e.shiftKey && (at === first || !p!.contains(at))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (at === last || !p!.contains(at))) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }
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
    // While the film plays it dives (a role=button key). On the calm page, or without JavaScript, it is a plain
    // link to the contact.
    if (key && hasScene() && e.button === 0 && !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) {
      e.preventDefault();
      // a key press gets the focus back on surfacing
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

import type { ScreenQuad } from './hub';
import { filmState } from './state';

/*
 * The plaza's overlay, drawn in the page over the canvas (HubOverlay.tsx):
 * the woken stall's name, a paper tag (Task 5e: the stall itself wakes in the
 * scene, no outline for a pointer), the pond's when it is hovered, and a focus
 * ring round the stall whose key has the keyboard's focus. It follows the fronts on screen the
 * scene writes each frame (filmState.hub.quads), so it fits any venue; and it
 * never relies on a dark backdrop (the plaza is by day, spec §8g): every
 * stroke is doubled (dark under light) and the label sits on its own opaque
 * chip. Written only when it changes.
 */

let bound: { root: HTMLElement; hover: SVGPolygonElement[]; name: HTMLElement | null; names: Map<number, string>; pond: string } | null = null;
const last = { on: -1, hover: '', name: '', nameAt: '', w: 0, h: 0 };

export function bindHubOverlay(root: HTMLElement | null): void {
  bound = root
    ? {
        root,
        hover: Array.from(root.querySelectorAll<SVGPolygonElement>('[data-hub-hover]')),
        name: root.querySelector<HTMLElement>('[data-hub-name]'),
        names: new Map(Array.from(root.querySelectorAll<HTMLElement>('[data-hub-label]')).map((el) => [Number(el.dataset.hubLabel), el.textContent ?? ''])),
        pond: root.querySelector<HTMLElement>('[data-hub-pond-label]')?.textContent ?? '',
      }
    : null;
  last.on = -1;
  last.hover = last.name = last.nameAt = '';
}

const points = (q: ScreenQuad) => `${q.pts[0].toFixed(1)},${q.pts[1].toFixed(1)} ${q.pts[2].toFixed(1)},${q.pts[3].toFixed(1)} ${q.pts[4].toFixed(1)},${q.pts[5].toFixed(1)} ${q.pts[6].toFixed(1)},${q.pts[7].toFixed(1)}`;

/** Places the overlay for this frame: `hub` is the frame's hub (0..1), the quads and hover from filmState.hub. */
export function applyHubOverlay(hub: number): void {
  if (!bound) return;
  const on = hub >= 0.5 && filmState.live === null && !filmState.away ? 1 : 0;
  if (on !== last.on) {
    bound.root.toggleAttribute('data-shown', on === 1);
    last.on = on;
  }
  if (!on) return;
  const quads = filmState.hub.quads;
  const state = filmState.hub;
  // the focus ring: only round the stall whose key has the keyboard's focus (a pointer's hover wakes the stall itself)
  const f = state.focus >= 0 ? quads[state.focus] : null;
  const ringPts = f && f.depth > 0 ? points(f) : '';
  if (ringPts !== last.hover) {
    for (const el of bound.hover) el.setAttribute('points', ringPts);
    last.hover = ringPts;
  }
  // the tag: the focused stall's, else the woken one's under the pointer (it changes stalls with the scene's own
  // handover, never ahead of the light: Task 6c, motion audit 10), else the pond's
  const h = state.focus >= 0 ? state.focus : state.hover >= 0 ? (state.lit >= 0 ? state.lit : state.hover) : -1;
  const q = h >= 0 ? quads[h] : null;
  let name = '';
  let x = 0;
  let y = 0;
  if (q && q.depth > 0) {
    name = bound.names.get(h) ?? '';
    // above the front's top edge, centred
    x = (q.pts[4] + q.pts[6]) / 2;
    y = Math.min(q.pts[5], q.pts[7]);
  } else if (state.pond && filmState.pond.pts.length >= 2) {
    name = bound.pond;
    const pts = filmState.pond.pts;
    let top = Infinity;
    let sx = 0;
    for (let i = 0; i < pts.length; i += 2) {
      top = Math.min(top, pts[i + 1]);
      sx += pts[i];
    }
    x = sx / (pts.length / 2);
    y = top;
  }
  const el = bound.name;
  if (!el) return;
  if (name !== last.name) {
    // (gone: its text and place kept while it fades out)
    if (name) el.textContent = name;
    el.toggleAttribute('data-shown', name !== '');
    last.name = name;
    if (name) {
      last.nameAt = '';
      // its size, read once when its text changes (never per frame: review 5e, M1)
      last.w = el.offsetWidth;
      last.h = el.offsetHeight;
    }
  }
  if (!name) return;
  // never clipped by the view's edge: kept a margin inside it
  const w = last.w;
  const hgt = last.h;
  const m = 12;
  const cx = Math.min(Math.max(x, m + w / 2), window.innerWidth - m - w / 2);
  const cy = Math.min(Math.max(y, m + hgt + 10), window.innerHeight - m);
  const at = `${cx.toFixed(1)}px ${cy.toFixed(1)}px`;
  if (at !== last.nameAt) {
    el.style.translate = at;
    last.nameAt = at;
  }
}

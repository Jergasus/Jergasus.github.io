import { HUB, darkSlot, type ScreenQuad } from './hub';
import { filmState } from './state';

/*
 * The plaza's overlay, drawn in the page over the canvas (HubOverlay.tsx):
 * the dark stall's cue (a breathing double-stroked border round its front and
 * "Toca para encender"), and the hovered stall's outline and name. It follows
 * the fronts on screen the scene writes each frame (filmState.hub.quads), so
 * it fits any venue; and it never relies on a dark backdrop (the plaza will be
 * daytime, spec §8g): every stroke is doubled (dark under light) and every
 * label sits on its own opaque chip. Written only when it changes.
 */

const DARK = darkSlot(HUB).index;
let bound: { root: HTMLElement; dark: SVGPolygonElement[]; hover: SVGPolygonElement[]; label: HTMLElement | null; name: HTMLElement | null; names: Map<number, string> } | null = null;
const last = { on: -1, dark: '', hover: '', label: '', name: '', nameAt: '' };

export function bindHubOverlay(root: HTMLElement | null): void {
  bound = root
    ? {
        root,
        dark: Array.from(root.querySelectorAll<SVGPolygonElement>('[data-hub-dark]')),
        hover: Array.from(root.querySelectorAll<SVGPolygonElement>('[data-hub-hover]')),
        label: root.querySelector<HTMLElement>('[data-hub-cue-label]'),
        name: root.querySelector<HTMLElement>('[data-hub-name]'),
        names: new Map(Array.from(root.querySelectorAll<HTMLElement>('[data-hub-label]')).map((el) => [Number(el.dataset.hubLabel), el.textContent ?? ''])),
      }
    : null;
  last.on = -1;
  last.dark = last.hover = last.label = last.name = last.nameAt = '';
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
  const dark = quads[DARK];
  const darkPts = dark && dark.depth > 0 ? points(dark) : '';
  if (darkPts !== last.dark) {
    for (const el of bound.dark) el.setAttribute('points', darkPts);
    last.dark = darkPts;
  }
  // The cue's label: centred under the dark front's bottom edge.
  const label = dark && dark.depth > 0 ? `${((dark.pts[0] + dark.pts[2]) / 2).toFixed(1)}px ${Math.max(dark.pts[1], dark.pts[3]).toFixed(1)}px` : '';
  if (bound.label && label !== last.label) {
    bound.label.style.translate = label;
    bound.label.toggleAttribute('data-placed', label !== '');
    last.label = label;
  }
  const h = filmState.hub.hover;
  const q = h >= 0 ? quads[h] : null;
  const hoverPts = q && q.depth > 0 ? points(q) : '';
  if (hoverPts !== last.hover) {
    for (const el of bound.hover) el.setAttribute('points', hoverPts);
    last.hover = hoverPts;
  }
  const name = q && q.depth > 0 ? (bound.names.get(h) ?? '') : '';
  // Above the front's top edge, centred.
  const at = q && q.depth > 0 ? `${((q.pts[4] + q.pts[6]) / 2).toFixed(1)}px ${Math.min(q.pts[5], q.pts[7]).toFixed(1)}px` : '';
  if (bound.name && (name !== last.name || at !== last.nameAt)) {
    bound.name.textContent = name;
    bound.name.style.translate = at;
    bound.name.toggleAttribute('data-shown', name !== '');
    last.name = name;
    last.nameAt = at;
  }
}

import { filmState } from './state';
import type { FilmFrame } from './timeline';

/*
 * The page chrome that follows the film's frame: the tiny name and the
 * scroll cue (beat 1), the explore cues of beats 4 and 5 (the client's name and "Toca para
 * explorar"; their keyboard buttons stay in the tab order, and focusing one
 * brings the film to its beat, Film.tsx), and the floating WhatsApp pill, hidden through the
 * film so nothing interrupts it and shown from the plaza on, with the plaza's
 * compact footer bar (and `html[data-hub]`, which hands drags to the plaza). All of
 * it is a function of the frame (so of p), written only when it changes.
 * Hidden, the pill is also `inert` and `visibility: hidden` (globals.css),
 * so it leaves the tab order; the contact block and the footer after the
 * film keep WhatsApp reachable throughout.
 */

/**
 * The opacity of the plaza's chrome while hidden (Task 6c fix round 1, I5): unseen (under half a level of 255 on
 * any ground), inert, out of the pointer's way, but not 0: the compositor skips rastering a layer at opacity 0, and
 * its first raster on a cold cache was a frame of ~180-200 ms as the plaza came live mid-sink. Kept equal to
 * globals.css --chrome-unseen.
 */
export const CHROME_UNSEEN = 0.002;
const shown = { name: -1, cue: -1, pill: -1, hub: -1, aside: -1, rest: -1, explore: new Map<string, number>() };

/** The film's own explore cue (beat 4's); each story's is keyed by its stall's slug. */
export const FILM_CUE = 'film';

const round = (v: number) => Math.round(v * 100) / 100;

export function applyChrome(frame: FilmFrame): void {
  const { name, cue, pill, explore, bar } = filmState.chrome;
  const n = round(frame.name);
  // Each cue: only the explorable page's own (beat 4's, or the story's being played).
  const active = filmState.shop.slug ?? FILM_CUE;
  for (const [key, el] of explore) {
    const a = key === active ? round(frame.explore) : 0;
    if (a !== shown.explore.get(key)) {
      el.style.setProperty('--explore', String(a));
      el.toggleAttribute('data-shown', a >= 0.5);
    }
    shown.explore.set(key, a);
  }
  const c = round(frame.cue);
  // While keyboard focus is in the contact block or the footer, the floating pill steps aside too (that block
  // has its own WhatsApp link), so it never sits over the field being filled in.
  const w = filmState.away ? 0 : round(frame.pill);
  if (name && n !== shown.name) name.style.opacity = String(n);
  if (cue && c !== shown.cue) cue.style.opacity = String(c);
  if (pill && w !== shown.pill) {
    pill.style.opacity = String(Math.max(w, CHROME_UNSEEN));
    const on = w > 0;
    pill.toggleAttribute('data-shown', on);
    pill.inert = !on;
  }
  // The plaza is live (spec §8f/§8g): the page hands its drags to the plaza (touch-action, globals.css), the
  // compact footer bar shows. Never while the real site is open over the film, nor while keyboard focus is
  // in the contact block or the footer below it (filmState.away).
  // (never over the loader: Task 6d, item 14)
  const live = frame.hub >= 0.5 && filmState.live === null && document.documentElement.dataset.stage !== 'pending';
  const h = live && !filmState.away ? 1 : 0;
  // (stepped aside for the keyboard, the bar stays in the tab order, unseen: Shift+Tab from the pond's links reaches
  // it, and a focus in it brings it back: re-review 6a-2, m-1)
  const aside = live && filmState.away ? 1 : 0;
  if (h !== shown.hub || aside !== shown.aside) {
    const html = document.documentElement;
    if (h) html.dataset.hub = '';
    else delete html.dataset.hub;
    if (bar) {
      bar.toggleAttribute('data-shown', h === 1);
      bar.toggleAttribute('data-aside', aside === 1);
      bar.inert = h !== 1 && aside !== 1;
    }
  }
  shown.aside = aside;
  // At rest on the plaza (the descent done), it also takes the page's one-finger drags and every wheel: while the
  // camera still sinks onto it, scrolling still drives the sink (Task 6a: the plaza live early).
  const r = h && frame.plaza ? 1 : 0;
  if (r !== shown.rest) {
    if (r) document.documentElement.dataset.hubRest = '';
    else delete document.documentElement.dataset.hubRest;
  }
  shown.name = n;
  shown.cue = c;
  shown.pill = w;
  shown.hub = h;
  shown.rest = r;
}

/** Hands the chrome back to the page (static tier, a failed scene, leaving the home). */
export function resetChrome(): void {
  const { name, cue, pill, explore, bar } = filmState.chrome;
  for (const el of [name, cue, pill]) el?.style.removeProperty('opacity');
  for (const el of explore.values()) {
    el.style.removeProperty('--explore');
    el.setAttribute('data-shown', '');
  }
  if (pill) {
    pill.inert = false;
    pill.setAttribute('data-shown', '');
  }
  delete document.documentElement.dataset.hub;
  delete document.documentElement.dataset.hubRest;
  if (bar) {
    bar.inert = false;
    bar.setAttribute('data-shown', '');
    bar.removeAttribute('data-aside');
  }
  shown.name = shown.cue = shown.pill = shown.hub = shown.aside = shown.rest = -1;
  shown.explore.clear();
}

/**
 * The film's modes on <html>, all cleared at once when the film ends for any reason (a failure: Task 6d, item 1).
 * A failure while the pond surfaced left html[data-pond], and with it a calm page that could not scroll, hid its
 * contact block and its pill; one mid-gesture left data-explore, data-hub-hover or data-hub-drag. The story
 * (data-shop: shopStore finishReturn) and the live site (data-live: it closes on its own) end their own.
 */
export const FILM_MODES = ['pond', 'explore', 'hub', 'hubRest', 'hubHover', 'hubDrag'] as const;
export function clearFilmModes(): void {
  const data = document.documentElement.dataset;
  for (const m of FILM_MODES) delete data[m];
}

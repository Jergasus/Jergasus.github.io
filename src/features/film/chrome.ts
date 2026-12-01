import { filmState } from './state';
import type { FilmFrame } from './timeline';

/*
 * The page chrome that follows the film's frame: the tiny name and the
 * scroll cue (beat 1), beat 4's caption (the client's name and the ways in:
 * hidden, it takes no taps but stays in the tab order, and focusing it brings
 * the film to beat 4, Film.tsx), and the floating WhatsApp pill, hidden through the
 * film so nothing interrupts it and shown from the contacto beat on. All of
 * it is a function of the frame (so of p), written only when it changes.
 * Hidden, the pill is also `inert` and `visibility: hidden` (globals.css),
 * so it leaves the tab order; the contact block and the footer after the
 * film keep WhatsApp reachable throughout.
 */

const shown = { name: -1, cue: -1, pill: -1, caption: -1 };

const round = (v: number) => Math.round(v * 100) / 100;

export function applyChrome(frame: FilmFrame): void {
  const { name, cue, pill, caption } = filmState.chrome;
  const n = round(frame.name);
  const a = round(frame.caption);
  if (caption && a !== shown.caption) {
    caption.style.opacity = String(a);
    caption.toggleAttribute('data-shown', a > 0.5);
  }
  shown.caption = a;
  const c = round(frame.cue);
  const w = round(frame.pill);
  if (name && n !== shown.name) name.style.opacity = String(n);
  if (cue && c !== shown.cue) cue.style.opacity = String(c);
  if (pill && w !== shown.pill) {
    pill.style.opacity = String(w);
    const on = w > 0;
    pill.toggleAttribute('data-shown', on);
    pill.inert = !on;
  }
  shown.name = n;
  shown.cue = c;
  shown.pill = w;
}

/** Hands the chrome back to the page (static tier, a failed scene, leaving the home). */
export function resetChrome(): void {
  const { name, cue, pill, caption } = filmState.chrome;
  for (const el of [name, cue, pill, caption]) el?.style.removeProperty('opacity');
  caption?.setAttribute('data-shown', '');
  if (pill) {
    pill.inert = false;
    pill.setAttribute('data-shown', '');
  }
  shown.name = shown.cue = shown.pill = shown.caption = -1;
}

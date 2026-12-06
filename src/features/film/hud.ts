/*
 * The fly build's HUD (spec §8e item 3, in ink §8i): sumi labels on washi chips with brush
 * leader lines to each piece as it flies in and snaps, plus the page's size.
 * Decorative (the DOM overlay is aria-hidden). Each label's strength and its
 * decode come from the frame, so from p; the text decodes in as a pure
 * function of that progress: glyphs type in, scramble, and settle into the
 * letters from left to right.
 */

import { HUD_COUNT, type FilmFrame, type Layout } from './timeline';

/** The glyphs a label scrambles through (a draughtsman's lettering: caps, digits, marks). */
export const HUD_GLYPHS = 'ABCDEFGHJKLMNPRSTUVXYZ0123456789#/+=<>_*';
/** The first share of the progress types the characters in (as glyphs); the rest settles them. */
const TYPE = 0.3;
/** How many times a glyph changes over the whole progress. */
const FLICKER = 40;

/** A small integer hash: the same glyph for the same character and moment, on every visit. */
function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2f);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * The label as shown at decode progress t (0 nothing, 1 the exact text). The
 * labels are single UTF-16 units (caps, Ç, ✓, digits), so it indexes the
 * string directly: no array per call.
 */
export function decodeText(text: string, t: number): string {
  if (!(t > 0)) return '';
  if (t >= 1) return text;
  const n = text.length;
  const typed = Math.min(n, Math.ceil((t / TYPE) * n));
  const tick = Math.floor(t * FLICKER);
  let out = '';
  for (let k = 0; k < typed; k++) {
    const c = text[k];
    // The last character settles just before the end, so t = 1 is the only exact moment for all of them.
    const settleAt = TYPE + (1 - TYPE) * ((k + 1) / n) * 0.98;
    out += c === ' ' || t >= settleAt ? c : HUD_GLYPHS[hash(k, tick) % HUD_GLYPHS.length];
  }
  return out;
}

export type HudSide = 'left' | 'right';

/** Which side of its anchor a label goes: the preferred one when `need` px fit there, else the roomier one. */
export function hudSide(x: number, viewWidth: number, need: number, preferred: HudSide): HudSide {
  const room = { left: x, right: viewWidth - x };
  if (room[preferred] >= need) return preferred;
  const other: HudSide = preferred === 'left' ? 'right' : 'left';
  return room[other] >= need || room[other] > room[preferred] ? other : preferred;
}

/* ---------------------------------------------------------------- the DOM overlay (BuildHud.tsx) */

/** The page's size, as the size label reads it (the captured shot's width, and height on a phone). */
export const HUD_SIZE_TEXT: Record<Layout, string> = { mobile: '390 × 844', desktop: '1440' };
/** Each piece label's preferred side (its anchor is on that edge of the piece). */
const PREFERRED: readonly HudSide[] = ['right', 'left', 'right', 'left'];
/** The leader line's run (CSS px) and the room each character takes (11 px mono, tracked). */
const LEADER = 58;
const CHAR = 7.4;
/** How strong the HUD comes back while the page is disarmed (beat 4). */
const FAINT = 0.45;

interface Slot {
  el: HTMLElement;
  text: HTMLElement | null;
  source: string;
  /** The room the label needs beside its leader (CSS px), from its text's length. */
  need: number;
  /** The decode progress last written, so an unchanged label is not decoded again. */
  t: number;
  len: string;
  shown: string;
  opacity: number;
  transform: string;
  side: string;
  draw: number;
}

let slots: Slot[] = [];

/** Takes the HUD's labels from the page (the order of HUD_LABELS); null hands them back. */
export function bindHud(root: HTMLElement | null): void {
  slots = root
    ? [...root.querySelectorAll<HTMLElement>('[data-hud-label]')].map((el) => ({
        el,
        text: el.querySelector<HTMLElement>('[data-hud-text]'),
        source: el.dataset.source ?? '',
        need: LEADER + CHAR * (el.dataset.source ?? '').length + 16,
        t: -1,
        len: '',
        shown: '\u0000',
        opacity: -1,
        transform: '',
        side: '',
        draw: -1,
      }))
    : [];
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

function write(slot: Slot, opacity: number, source: string, t: number, transform: string, draw: number): void {
  if (opacity !== slot.opacity) {
    slot.el.style.opacity = String(opacity);
    slot.opacity = opacity;
  }
  if (opacity === 0) return;
  if (t !== slot.t || source !== slot.source) {
    slot.t = t;
    slot.source = source;
    const text = decodeText(source, t);
    if (text !== slot.shown && slot.text) {
      slot.text.textContent = text;
      slot.shown = text;
    }
  }
  if (transform !== slot.transform) {
    slot.el.style.transform = transform;
    slot.transform = transform;
  }
  if (draw !== slot.draw) {
    slot.el.style.setProperty('--draw', String(draw));
    slot.draw = draw;
  }
}

/**
 * Writes the HUD for this frame: each label's strength and decode (from the
 * frame, so from p, or faintly from the disarm), where it points (`anchors`,
 * from the scene) and which side keeps it on the view. Only what changed.
 */
export function applyHud(frame: FilmFrame, disarm: number, layout: Layout, view: { width: number }, anchors: Float32Array): void {
  if (slots.length < HUD_COUNT) return;
  const faint = FAINT * disarm;
  // Nothing to show and nothing shown: nothing to do (most of the film).
  let idle = faint === 0;
  for (let i = 0; i < HUD_COUNT && idle; i++) idle = frame.hud[i] === 0 && slots[i].opacity === 0;
  if (idle) return;
  for (let i = 0; i < HUD_COUNT; i++) {
    const slot = slots[i];
    const fromFrame = frame.hud[i] >= faint;
    let opacity = r2(Math.max(frame.hud[i], faint));
    const t = fromFrame ? frame.decode[i] : disarm;
    const source = i === HUD_COUNT - 1 ? HUD_SIZE_TEXT[layout] : slot.source;
    const draw = r2(Math.min(t * 3, 1));
    if (i < HUD_COUNT - 1) {
      const x = anchors[i * 2];
      const y = anchors[i * 2 + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) opacity = 0;
      const side = opacity > 0 ? hudSide(x, view.width, slot.need, PREFERRED[i]) : slot.side;
      if (side !== slot.side) {
        slot.el.dataset.side = side;
        slot.side = side;
      }
      write(slot, opacity, source, t, `translate3d(${r1(x)}px, ${r1(y)}px, 0)`, draw);
    } else {
      const x0 = anchors[i * 2];
      const y0 = anchors[i * 2 + 1];
      const x1 = anchors[i * 2 + 2];
      const y1 = anchors[i * 2 + 3];
      if (!(Number.isFinite(x0) && Number.isFinite(y0) && Number.isFinite(x1) && Number.isFinite(y1))) opacity = 0;
      const length = r1(Math.hypot(x1 - x0, y1 - y0));
      const angle = Math.round(Math.atan2(y1 - y0, x1 - x0) * 1000) / 1000;
      const len = `${length}px`;
      if (opacity > 0 && len !== slot.len) {
        slot.el.style.setProperty('--len', len);
        slot.len = len;
      }
      write(slot, opacity, source, t, `translate3d(${r1(x0)}px, ${r1(y0)}px, 0) rotate(${angle}rad)`, draw);
    }
  }
}

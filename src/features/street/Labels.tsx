'use client';

import { useEffect, useRef } from 'react';
import { STOP_ORDER, type StallId } from '@/content/stalls';
import { streetState } from './state';
import type { LiveTier } from './tier';

export interface StallLabel {
  id: StallId;
  /** 一-五, or null for the empty stall. */
  numeral: string | null;
  /** The localized name, the same text as the stall's heading. */
  name: string;
}

/** A label is lit within this many stops of its stall: just under 1, so while you dwell at a stop the next stall's name (which would sit over the copy) stays off. */
const REACH = 0.9;
/** Gap kept between a tag and the edge of the view (px). */
const EDGE = 10;

interface Slot {
  el: HTMLDivElement;
  tag: HTMLElement;
  stop: number;
  on: boolean;
  /** When it went off (ms), so the transform keeps following the stall through the fade-out. */
  offAt: number;
  x: number;
  y: number;
  shift: number;
  /** Half the tag's width (px), kept by a ResizeObserver: the frame loop never measures. */
  half: number;
}

/** A little longer than the CSS fade (280 ms). */
const FADE_MS = 320;

/**
 * Igloo-style floating names: each stall's numeral and name on a paper tag, hung
 * from a leader line that ends on the top of its noren. An `aria-hidden`
 * duplicate of the headings (the HTML stays the real content). The scene
 * projects the anchors every frame (scene/LabelAnchors.tsx); here one rAF loop
 * moves the elements with `transform` and flips `data-on` on a stop change, so
 * React never re-renders per frame. The loop only writes: sizes come from
 * ResizeObservers. It idles while the tab is hidden or the street is not ready.
 * Mounted only while the street is live.
 */
export function Labels({ labels, tier }: { labels: readonly StallLabel[]; tier: LiveTier }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = root.current;
    if (!host) return;
    let width = host.clientWidth;
    const slots: { id: StallId; slot: Slot }[] = [];
    const bySlot = new Map<Element, Slot>();
    host.querySelectorAll<HTMLDivElement>('[data-stall-label]').forEach((el) => {
      const id = el.dataset.stallLabel as StallId;
      const tag = el.querySelector<HTMLElement>('[data-stall-label-tag]');
      if (!tag) return;
      const slot: Slot = { el, tag, stop: STOP_ORDER.indexOf(id), on: false, offAt: -Infinity, x: Number.NaN, y: Number.NaN, shift: Number.NaN, half: tag.offsetWidth / 2 };
      slots.push({ id, slot });
      bySlot.set(tag, slot);
    });

    const resizes = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === host) width = host.clientWidth;
        const slot = bySlot.get(entry.target);
        if (slot) {
          slot.half = (entry.target as HTMLElement).offsetWidth / 2;
          slot.shift = Number.NaN;
          slot.x = Number.NaN;
        }
      }
    });
    resizes.observe(host);
    bySlot.forEach((_, tag) => resizes.observe(tag));

    let frame = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const { t, ready, active, hovered, inspect } = streetState;
      if (!ready || !active) return;
      for (const { id, slot } of slots) {
        const spot = streetState.labels[id];
        // Lit near its stop or under the pointer (spec §8.3b); all off while a stall is inspected.
        const on = spot.visible && !inspect && (Math.abs(t - slot.stop) <= REACH || hovered === id);
        if (on !== slot.on) {
          slot.on = on;
          slot.el.dataset.on = String(on);
          if (!on) slot.offAt = now;
        }
        // Follow the stall while lit and through the fade-out; settled-off labels cost nothing.
        if (!on && now - slot.offAt > FADE_MS) continue;
        const x = Math.round(spot.x * 10) / 10;
        const y = Math.round(spot.y * 10) / 10;
        if (x === slot.x && y === slot.y) continue;
        slot.x = x;
        slot.y = y;
        slot.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        // Keep the tag inside the view without moving its leader line.
        const shift = Math.round(Math.min(Math.max(x, slot.half + EDGE), width - slot.half - EDGE) - x);
        if (shift !== slot.shift) {
          slot.shift = shift;
          slot.tag.style.setProperty('--shift', `${shift}px`);
        }
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      resizes.disconnect();
    };
  }, []);

  return (
    <div ref={root} data-stall-labels data-tier={tier} aria-hidden="true">
      {labels.map(({ id, numeral, name }) => (
        <div key={id} data-stall-label={id} data-on="false" className="stall-label">
          <span className="stall-label__dot" />
          <span className="stall-label__line" />
          <span data-stall-label-tag className="stall-label__tag">
            {numeral && <span className="stall-label__numeral kanji">{numeral}</span>}
            <span className="stall-label__name">{name}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

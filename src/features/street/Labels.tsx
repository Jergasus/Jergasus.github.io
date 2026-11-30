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
  x: number;
  y: number;
  shift: number;
}

/**
 * Igloo-style floating names: each stall's numeral and name on a paper tag, hung
 * from a leader line that ends on the top of its noren. An `aria-hidden`
 * duplicate of the headings (the HTML stays the real content). The scene
 * projects the anchors every frame (scene/LabelAnchors.tsx); here one rAF loop
 * moves the elements with `transform` and flips `data-on` on a stop change, so
 * React never re-renders per frame. Mounted only while the street is live.
 */
export function Labels({ labels, tier }: { labels: readonly StallLabel[]; tier: LiveTier }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = root.current;
    if (!host) return;
    const slots: { id: StallId; slot: Slot }[] = [];
    host.querySelectorAll<HTMLDivElement>('[data-stall-label]').forEach((el) => {
      const id = el.dataset.stallLabel as StallId;
      const tag = el.querySelector<HTMLElement>('[data-stall-label-tag]');
      if (tag) slots.push({ id, slot: { el, tag, stop: STOP_ORDER.indexOf(id), on: false, x: Number.NaN, y: Number.NaN, shift: 0 } });
    });

    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const { t, ready } = streetState;
      const width = host.clientWidth;
      for (const { id, slot } of slots) {
        const spot = streetState.labels[id];
        const on = ready && spot.visible && Math.abs(t - slot.stop) <= REACH;
        if (on !== slot.on) {
          slot.on = on;
          slot.el.dataset.on = String(on);
          slot.shift = Number.NaN;
        }
        if (!on) continue;
        const x = Math.round(spot.x * 10) / 10;
        const y = Math.round(spot.y * 10) / 10;
        if (x !== slot.x || y !== slot.y) {
          slot.x = x;
          slot.y = y;
          slot.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
          // Keep the tag inside the view without moving its leader line.
          const half = slot.tag.offsetWidth / 2;
          const shift = Math.round(Math.min(Math.max(x, half + EDGE), width - half - EDGE) - x);
          if (shift !== slot.shift) {
            slot.shift = shift;
            slot.tag.style.setProperty('--shift', `${shift}px`);
          }
        }
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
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

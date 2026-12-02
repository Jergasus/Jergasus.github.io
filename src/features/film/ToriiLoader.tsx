'use client';

import { useEffect, useRef } from 'react';
import { JOURNEY_READY } from './JourneyPlayer';
import { filmState } from './state';
import { TORII } from './toriiOutline';
import type { Format } from './sequence';

/*
 * The torii loader (spec §8h): while the opening loads, a white torii is
 * drawn line by line on a dark ground, registered over the poster's first
 * torii (toriiOutline.ts; the SVG covers the view as the poster does). When
 * the drawing is done and the real load (the poster and the first keyframes,
 * JourneyPlayer.tsx) is in, the dark ground opens and the drawing fades into
 * the real torii. It lasts only as long as the real load: no minimum beyond
 * the stroke, and a load that ends mid-stroke finishes the stroke at once.
 * With reduced motion (or the calm page) there is no drawing at all (CSS).
 *
 * Each stroke's length is measured on screen (getScreenCTM: the SVG is scaled
 * to cover the view and its strokes do not scale), and the dash is driven by
 * hand: DrawSVG miscalculates on scaled, non-scaling strokes (workspace lesson).
 */

/** The whole drawing (s): each stroke starts as the previous one is two-thirds done. */
const DRAW_S = 1.4;
/** A load that ends mid-stroke finishes the drawing within this (ms). */
const FINISH_MS = 250;
/** The dark ground opening and the lines fading into the poster (ms). */
export const OPEN_MS = 450;

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function ToriiLoader() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const loader = filmState.loader;
    const stage = document.documentElement.dataset.stage;
    if (reduced() || stage === 'static') {
      loader.skipped = true;
      el.setAttribute('data-done', '');
      return;
    }
    const svg = Array.from(el.querySelectorAll<SVGSVGElement>('svg')).find((s) => s.getBoundingClientRect().width > 0);
    const paths = svg ? Array.from(svg.querySelectorAll<SVGPathElement>('path')) : [];
    const animations: Animation[] = [];
    const n = paths.length;
    const each = (DRAW_S * 1000) / (1 + (n - 1) * (2 / 3));
    paths.forEach((path, i) => {
      // The stroke's length on screen: its length in the SVG's units times the SVG's scale there.
      const m = path.getScreenCTM();
      const scale = m ? Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) : 1;
      const len = Math.ceil(path.getTotalLength() * scale) + 2;
      path.style.strokeDasharray = `${len} ${len}`;
      path.style.strokeDashoffset = String(len);
      animations.push(path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: each, delay: i * each * (2 / 3), easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'forwards' }));
    });
    el.setAttribute('data-drawing', '');
    let opened = false;
    let done = 0;
    const open = () => {
      if (opened) return;
      opened = true;
      loader.openedAt = performance.now();
      el.setAttribute('data-open', '');
      done = window.setTimeout(() => el.setAttribute('data-done', ''), OPEN_MS);
    };
    const drawn = Promise.all(animations.map((a) => a.finished)).then(() => {
      loader.drawnAt = performance.now();
    });
    const onReady = () => {
      // The load is in: whatever is left of the stroke plays out at once, then the ground opens.
      for (const a of animations) {
        const t = a.effect?.getComputedTiming();
        const left = t && typeof t.endTime === 'number' ? t.endTime - Number(a.currentTime ?? 0) : 0;
        if (left > FINISH_MS) a.updatePlaybackRate(left / FINISH_MS);
      }
      drawn.then(open, open);
    };
    if (filmState.journey.readyAt >= 0) onReady();
    else window.addEventListener(JOURNEY_READY, onReady, { once: true });
    return () => {
      window.removeEventListener(JOURNEY_READY, onReady);
      window.clearTimeout(done);
      for (const a of animations) a.cancel();
    };
  }, []);

  return (
    <div ref={root} data-torii-loader className="torii-loader" aria-hidden="true">
      {(['phone', 'desktop'] as Format[]).map((format) => {
        const d = TORII[format];
        return (
          <svg key={format} className={`torii-loader__svg torii-loader__svg--${format}`} viewBox={`0 0 ${d.size[0]} ${d.size[1]}`} preserveAspectRatio="xMidYMid slice">
            {d.strokes.map((s, i) => (
              <path key={i} d={s.d} data-red={s.red || undefined} className="torii-loader__stroke" vectorEffect="non-scaling-stroke" />
            ))}
          </svg>
        );
      })}
    </div>
  );
}

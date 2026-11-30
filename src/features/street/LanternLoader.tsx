'use client';

import { useEffect, useRef } from 'react';
import { creep, displayTarget, segmentProgress } from './loaderProgress';
import { streetState } from './state';

/**
 * The chōchin outline, drawn as six strokes in this order. Every path has
 * `pathLength="1"`, so `stroke-dashoffset` is simply `1 - progress`.
 */
const STROKES = [
  { id: 'string', d: 'M60 2 V36' },
  { id: 'top', d: 'M36 36 H84 V47 H36 Z' },
  { id: 'body', d: 'M39 47 C11 78 11 136 39 164 H81 C109 136 109 78 81 47' },
  { id: 'ribs', d: 'M21 76 Q60 90 99 76 M15 104 Q60 120 105 104 M21 132 Q60 146 99 132' },
  { id: 'bottom', d: 'M36 164 H84 V175 H36 Z' },
  { id: 'tassel', d: 'M60 175 V196 M54 196 H66' },
] as const;

const BODY_FILL = 'M39 47 C11 78 11 136 39 164 H81 C109 136 109 78 81 47 Z';

/** A lantern is "full" a hair before 1, so rounding never leaves it unlit. */
const LIT = 0.995;

/**
 * The loader: a paper lantern that draws itself while the street loads, behind
 * the hero copy. It lives in the initial bundle (no three.js) and polls
 * `streetState.loadProgress` with rAF while `<html data-street="pending">` (or unset, just before the gate runs).
 * Until the chunk reports anything it creeps 0 -> ~15% so it never looks stuck;
 * at 100% it fills warm and glows, then CSS fades it out over 400 ms when the
 * attribute leaves `pending`. Static tier and reduced motion never mount it.
 */
export function LanternLoader() {
  const root = useRef<HTMLDivElement>(null);
  const strokes = useRef<(SVGPathElement | null)[]>([]);

  useEffect(() => {
    const host = root.current;
    if (!host) return;
    const html = document.documentElement;
    let frame = 0;
    let last = performance.now();
    let elapsed = 0;
    let shown = 0;
    let lit = false;
    let label = '';

    const paint = () => {
      STROKES.forEach((_, i) => {
        const path = strokes.current[i];
        if (path) path.style.strokeDashoffset = String(1 - segmentProgress(shown, i, STROKES.length));
      });
      const next = String(Math.round(shown * 100));
      if (next !== label) {
        label = next;
        host.dataset.progress = next;
      }
      const isLit = shown >= LIT;
      if (isLit !== lit) {
        lit = isLit;
        host.dataset.lit = String(isLit);
      }
    };

    // The first frame already shows the creep's first step, never an empty page.
    shown = creep(0.4);
    paint();

    const tick = (now: number) => {
      // `pending` is set by Street's own effect, which runs after this one: unset still means waiting.
      const state = html.dataset.street;
      if (state === 'ready' || state === 'failed' || state === 'static') {
        // Leaving: finish the drawing so the fade-out is of a whole lantern, then stop polling.
        if (state === 'ready') {
          shown = 1;
          paint();
        }
        return;
      }
      frame = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 1 / 20);
      last = now;
      elapsed += dt;
      const goal = displayTarget(streetState.loadProgress, elapsed);
      // Ease toward the goal (about 0.25 s to settle) so network bursts do not jump the pen.
      shown = Math.min(goal, shown + (goal - shown) * (1 - Math.exp(-dt * 8)) + 0.0005);
      paint();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div ref={root} data-lantern-loader data-progress="0" data-lit="false" aria-hidden="true" className="lantern-loader">
      <svg viewBox="0 0 120 200" className="lantern-loader__svg" fill="none">
        <defs>
          <radialGradient id="lantern-loader-paper" cx="50%" cy="46%" r="62%">
            <stop offset="0" stopColor="#fff8e8" />
            <stop offset="0.45" stopColor="#ffe2a6" />
            <stop offset="1" stopColor="var(--lantern)" />
          </radialGradient>
        </defs>
        <path d={BODY_FILL} fill="url(#lantern-loader-paper)" className="lantern-loader__paper" />
        <text x="60" y="124" textAnchor="middle" className="lantern-loader__kanji kanji" fontSize="46">
          祭
        </text>
        {STROKES.map((stroke, i) => (
          <path
            key={stroke.id}
            ref={(el) => {
              strokes.current[i] = el;
            }}
            d={stroke.d}
            pathLength={1}
            className="lantern-loader__stroke"
            style={{ strokeDasharray: 1, strokeDashoffset: 1 }}
          />
        ))}
      </svg>
    </div>
  );
}

'use client';

import { useEffect, useRef } from 'react';
import { displayTarget, letterLevel } from './loaderProgress';
import { stageState } from './state';

/** The board's drawing width (SVG units) and the room the lettering may take on it. */
const BOARD = { width: 400, height: 96, text: 352 } as const;
/** Display caps run ~0.68 em wide on average: the size that fits the longest sign. */
const CAP_WIDTH = 0.68;
const MAX_SIZE = 46;

/** The sign's characters, each with its letter number (spaces are -1: they never light). */
function glyphs(text: string): { c: string; k: number }[] {
  let k = 0;
  return [...text].map((c) => ({ c, k: c.trim() === '' ? -1 : k++ }));
}

/**
 * The loader (spec §8.3): the shop's "TU NEGOCIO" sign (localized, the neutral
 * dressing's text), its letters flickering on like neon warming up as the 3D
 * loads. It sits behind the hero copy where the shop will stand, is part of
 * the initial bundle (no three.js) and polls `stageState.loadProgress` with
 * rAF while `<html data-stage="pending">` (or unset, just before the gate
 * runs). Until the chunk reports anything it creeps to ~15% so it never looks
 * stuck. Each letter steps through a few opacities over its share of the
 * progress (loaderProgress.ts `letterLevel`). CSS shows it only while
 * pending and fades it out over 400 ms after; the static tier never sees it.
 */
export function SignLoader({ text }: { text: string }) {
  const root = useRef<HTMLDivElement>(null);
  const letters = useRef<(SVGTSpanElement | null)[]>([]);
  const chars = glyphs(text);
  const size = Math.min(MAX_SIZE, BOARD.text / (chars.length * CAP_WIDTH));

  useEffect(() => {
    const host = root.current;
    if (!host) return;
    const html = document.documentElement;
    let frame = 0;
    let last = performance.now();
    let elapsed = 0;
    let shown = 0;
    const on: boolean[] = [];

    const paint = () => {
      letters.current.forEach((el, i) => {
        if (!el) return;
        const level = letterLevel(shown, i, letters.current.length);
        el.style.opacity = String(level);
        const lit = level >= 1;
        if (on[i] !== lit) {
          on[i] = lit;
          el.dataset.on = String(lit);
        }
      });
      host.dataset.progress = String(Math.round(shown * 100));
    };

    paint();

    const tick = (now: number) => {
      // `pending` is set by Stage's own effect, which runs after this one: unset still means waiting.
      const state = html.dataset.stage;
      if (state === 'ready' || state === 'failed' || state === 'static') {
        // Leaving: the whole sign lights for the fade-out, then polling stops.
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
      const goal = displayTarget(stageState.loadProgress, elapsed);
      // Ease toward the goal (about 0.25 s to settle) so network bursts do not jump the letters.
      shown = Math.min(goal, shown + (goal - shown) * (1 - Math.exp(-dt * 8)) + 0.0005);
      paint();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text]);

  const spans = (lit: boolean) =>
    chars.map(({ c, k }, i) =>
      lit && k >= 0 ? (
        <tspan
          key={i}
          data-letter
          data-on="false"
          ref={(el) => {
            letters.current[k] = el;
          }}
          style={{ opacity: 0 }}
        >
          {c}
        </tspan>
      ) : (
        <tspan key={i}>{c}</tspan>
      ),
    );
  const textProps = {
    x: BOARD.width / 2,
    y: BOARD.height / 2,
    textAnchor: 'middle',
    dominantBaseline: 'central',
    fontSize: size,
  } as const;

  return (
    <div ref={root} data-sign-loader data-progress="0" aria-hidden="true" className="sign-loader">
      <svg viewBox={`0 0 ${BOARD.width} ${BOARD.height}`} className="sign-loader__svg">
        <rect className="sign-loader__board" x="2" y="2" width={BOARD.width - 4} height={BOARD.height - 4} rx="10" />
        <text {...textProps} className="sign-loader__tubes">
          {spans(false)}
        </text>
        <text {...textProps} className="sign-loader__lit">
          {spans(true)}
        </text>
      </svg>
    </div>
  );
}

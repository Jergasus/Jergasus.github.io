'use client';

import { useEffect, useRef } from 'react';
import { displayTarget, letterLevel } from './loaderProgress';
import { stageState } from './state';

/**
 * The drawing (SVG units): the shopfront seen straight on, 400 x 290, with the
 * sign board across the top (its centre and the room the lettering may take).
 * The sign sits in the top 72 units, so a short landscape view can show just
 * that strip (globals.css).
 */
const VIEW = { width: 400, height: 290 } as const;
const BOARD = { x: 44, y: 22, width: 312, height: 44, text: 284 } as const;
/** Display caps run ~0.68 em wide on average: the size that fits the longest sign. */
const CAP_WIDTH = 0.68;
const MAX_SIZE = 30;
/** The shop under the sign, as faint lines: cornice, walls, awning, window, door and plinth. */
const OUTLINE = [
  'M14 4 H386 V16 H14 Z',
  'M30 16 V258 M370 16 V258',
  'M58 80 H250 L262 116 H46 Z',
  'M90 80 L82 116 M122 80 L118 116 M154 80 L154 116 M186 80 L190 116 M218 80 L226 116',
  'M62 124 H238 V230 H62 Z',
  'M272 84 H340 V258 H272 Z',
  'M6 258 H394 V272 H6 Z',
].join(' ');

/** The sign's characters, each with its letter number (spaces are -1: they never light). */
function glyphs(text: string): { c: string; k: number }[] {
  let k = 0;
  return [...text].map((c) => ({ c, k: c.trim() === '' ? -1 : k++ }));
}

/**
 * The loader (spec §8.3): the shop's "TU NEGOCIO" sign (localized, the neutral
 * dressing's text) over a faint line drawing of the shopfront, its letters
 * flickering on like neon warming up as the 3D loads. It sits behind the hero
 * copy where the shop will stand (globals.css), is part of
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
    x: BOARD.x + BOARD.width / 2,
    y: BOARD.y + BOARD.height / 2,
    textAnchor: 'middle',
    dominantBaseline: 'central',
    fontSize: size,
  } as const;

  return (
    <div ref={root} data-sign-loader data-progress="0" aria-hidden="true" className="sign-loader">
      <div className="sign-loader__frame">
        <svg viewBox={`0 0 ${VIEW.width} ${VIEW.height}`} className="sign-loader__svg">
          <path className="sign-loader__shop" d={OUTLINE} />
          <rect className="sign-loader__board" x={BOARD.x} y={BOARD.y} width={BOARD.width} height={BOARD.height} rx="3" />
          <text {...textProps} className="sign-loader__tubes">
            {spans(false)}
          </text>
          <text {...textProps} className="sign-loader__lit">
            {spans(true)}
          </text>
        </svg>
      </div>
    </div>
  );
}

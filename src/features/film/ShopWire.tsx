'use client';

import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { SHOP_BOX, nightShopBox } from './loader';

/*
 * The loader is the story (spec §8e, item 2): while the 3D chunk and the shop
 * load, the shopfront draws itself stroke by stroke, a chalk wireframe exactly
 * where the lit 3D shop will appear (loader.ts projects it with the scene's
 * own night camera). When the scene is ready the wireframe flares warm and
 * fades as the shop lights up (Night.ts `ignite`). No three.js: it is in the
 * first bundle and paints with the page; the HTML text stays the LCP.
 */

/** The shop's front, in its own metres (art/blender/SHOP_CONTRACT.md, node bounds), y up as negative SVG y. */
const R = (x0: number, y0: number, x1: number, y1: number) => `M${x0} ${-y0}H${x1}V${-y1}H${x0}Z`;
const AWNING_STRIPES = Array.from({ length: 10 }, (_, i) => {
  const x = -1.86 + ((i + 1) * 2.42) / 11;
  return `M${x.toFixed(3)} -2.775L${(x - 0.012).toFixed(3)} -2.43`;
}).join('');

/** The strokes in drawing order: the ground, the body, its trim, the window, the awning, the door, the room inside. */
const STROKES: readonly { d: string; kind?: 'glass' | 'faint' }[] = [
  { d: R(-2.56, 0, 2.56, 0.14) },
  { d: 'M-2.12 -0.14V-3.3H2.12V-0.14' },
  { d: R(-2.2, 3.3, 2.2, 3.46) },
  { d: 'M-2.1 -0.14V-3.28M-1.9 -0.14V-3.28M1.9 -0.14V-3.28M2.1 -0.14V-3.28', kind: 'faint' },
  { d: R(-1.78, 2.84, 1.78, 3.14) },
  { d: R(-1.76, 0.968, 0.46, 2.3) },
  { d: R(-1.66, 1.028, 0.36, 2.24), kind: 'glass' },
  { d: 'M-1.86 -2.775H0.56L0.6 -2.43H-1.9Z' },
  { d: AWNING_STRIPES, kind: 'faint' },
  { d: R(0.66, 0.18, 1.68, 2.5) },
  { d: R(0.77, 0.19, 1.57, 2.25) },
  { d: `${R(0.9, 1.05, 1.44, 2.08)}M0.84 -1.12V-1.32`, kind: 'faint' },
  { d: 'M-1.62 -1.3H0.3M-1.5 -1.78H-0.45M-1.5 -2.02H-0.45M-0.2 -1.3V-1.03', kind: 'faint' },
];

const VIEW_BOX = `${SHOP_BOX.x0} ${-SHOP_BOX.y1} ${SHOP_BOX.x1 - SHOP_BOX.x0} ${SHOP_BOX.y1 - SHOP_BOX.y0}`;
/** About 1.3 CSS px lines at any size. */
const STROKE_PX = 1.3;

export function ShopWire({ signText }: { signText: string }) {
  const root = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);

  // Place it on the shop as the scene will draw it (the loader's box is the canvas's: 100lvh tall).
  useLayoutEffect(() => {
    const host = root.current;
    const el = svg.current;
    if (!host || !el) return;
    const place = () => {
      const view = { width: host.clientWidth, height: host.clientHeight };
      if (view.width === 0 || view.height === 0) return;
      const box = nightShopBox(view);
      el.style.left = `${box.x}px`;
      el.style.top = `${box.y}px`;
      el.style.width = `${box.width}px`;
      el.style.height = `${box.height}px`;
      el.style.setProperty('--wire-stroke', String((STROKE_PX * (SHOP_BOX.x1 - SHOP_BOX.x0)) / box.width));
      host.dataset.placed = '';
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, []);

  return (
    <div ref={root} data-film-wire aria-hidden="true" className="film-wire">
      <svg ref={svg} viewBox={VIEW_BOX} preserveAspectRatio="none" className="film-wire__svg">
        {STROKES.map((s, i) => (
          <path
            key={i}
            data-stroke
            d={s.d}
            pathLength={1}
            className={s.kind ? `film-wire__stroke film-wire__stroke--${s.kind}` : 'film-wire__stroke'}
            style={{ '--i': i } as CSSProperties}
          />
        ))}
        <text x={0} y={-2.99} textAnchor="middle" dominantBaseline="central" fontSize={0.17} className="film-wire__sign">
          {signText}
        </text>
      </svg>
    </div>
  );
}

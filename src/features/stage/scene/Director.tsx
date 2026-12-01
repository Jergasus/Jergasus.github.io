'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { MathUtils } from 'three';
import { BEATS, SECTION_ORDER, type Backdrop } from '@/content/showcase';
import { DESKTOP_QUERY, handoff, railFrame, sectionProgress } from '../director';
import { stageState } from '../state';
import { readBackdrops } from './palette';

/** Damping (1/s) of the rail: the shop settles ~0.6 s after the scroll stops. */
const LAMBDA = 4.5;

type RGB = [number, number, number];
const hex = (value: string): RGB => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as RGB;

/**
 * The scroll director (spec §7): every frame it reads where the sections are
 * (`[data-stage-stop]`, or the part of one marked `[data-stage-span]`: the
 * contact beat plays over its first screen, not over the form below), turns that into a rail position (section index +
 * progress) and damps the shop toward it, writing the frame for the scene
 * into `stageState.frame`. Until the stage is ready it snaps, so a deep link
 * or a reload mid-page is dressed from the first frame. It also paints the
 * fixed backdrop layer (`[data-stage-backdrop]`, `--stage-bd`) with the
 * active section's colour, cross-faded with the next one by the scroll
 * itself (not damped), so the copy never sits on another section's colour.
 */
export function Director() {
  const live = useRef({
    anchors: [] as (Element | null)[],
    rects: SECTION_ORDER.map(() => ({ top: 0, height: 0 })),
    rail: 0,
    desktop: null as MediaQueryList | null,
    backdrop: null as HTMLElement | null,
    colours: null as Record<Backdrop, RGB> | null,
    painted: '',
  });

  useFrame((_, delta) => {
    const s = live.current;
    if (s.anchors.length === 0 || s.anchors.some((a) => !a?.isConnected)) {
      s.anchors = SECTION_ORDER.map((id) => {
        const stop = document.querySelector(`[data-stage-stop="${id}"]`);
        return stop?.querySelector('[data-stage-span]') ?? stop;
      });
    }
    for (let i = 0; i < s.rects.length; i++) {
      const rect = s.anchors[i]?.getBoundingClientRect();
      s.rects[i].top = rect?.top ?? 0;
      s.rects[i].height = rect?.height ?? 0;
    }
    const { index, progress } = sectionProgress(s.rects, window.innerHeight);
    const target = index + progress;

    if (!stageState.ready) s.rail = target;
    else {
      s.rail = MathUtils.damp(s.rail, target, LAMBDA, Math.min(delta, 1 / 20));
      if (Math.abs(s.rail - target) < 1e-4) s.rail = target;
    }
    s.desktop ??= window.matchMedia(DESKTOP_QUERY);
    railFrame(s.rail, s.desktop.matches ? 'desktop' : 'mobile', stageState.frame);
    stageState.t = s.rail;

    // The page colour behind the canvas.
    s.backdrop ??= document.querySelector<HTMLElement>('[data-stage-backdrop]');
    if (!s.backdrop) return;
    if (!s.colours) {
      const tokens = readBackdrops();
      s.colours = Object.fromEntries(Object.entries(tokens).map(([k, v]) => [k, hex(v)])) as Record<Backdrop, RGB>;
    }
    const a = s.colours[BEATS[index].backdrop];
    const b = s.colours[BEATS[Math.min(index + 1, BEATS.length - 1)].backdrop];
    const w = handoff(progress);
    const mix = (k: number) => Math.round(a[k] + (b[k] - a[k]) * w);
    const css = `rgb(${mix(0)} ${mix(1)} ${mix(2)})`;
    if (css !== s.painted) {
      s.painted = css;
      s.backdrop.style.setProperty('--stage-bd', css);
    }
  }, -2);

  return null;
}

'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { MathUtils } from 'three';
import { SECTION_ORDER } from '@/content/showcase';
import { DESKTOP_QUERY, railFrame, sectionProgress } from '../director';
import { stageState } from '../state';
import { keepRendering } from './frames';

/** Damping (1/s) of the rail: the shop settles ~0.6 s after the scroll stops. */
const LAMBDA = 4.5;
/** Closer than this (rail units) the rail is settled. */
const SETTLED = 1e-4;
/** Where in its section an inspected case holds the rail: settled, before any hand-over (director.ts). */
const HOLD = 0.5;

/** The element a section's beat plays over: the section, or its `[data-stage-span]` part. */
function anchorOf(id: string): Element | null {
  const stop = document.querySelector(`[data-stage-stop="${id}"]`);
  return stop?.querySelector('[data-stage-span]') ?? stop;
}

/**
 * The scroll director (spec §7): every frame it reads where the sections are
 * (`[data-stage-stop]`, or the part of one marked `[data-stage-span]`: the
 * contact beat plays over its first screen, the process beat over its stage
 * box), turns that into a rail position (section index + progress) and damps
 * the shop toward it, writing the frame for the scene into
 * `stageState.frame`. Until the stage is ready it snaps, so a deep link or a
 * reload mid-page is dressed from the first frame. While the rail is still
 * moving it asks for another frame (the loop renders on demand). While a case
 * is inspected it holds the shop on that case's beat instead.
 */
export function Director() {
  const live = useRef({
    anchors: [] as (Element | null)[],
    rects: SECTION_ORDER.map(() => ({ top: 0, height: 0 })),
    at: { index: 0, progress: 0 },
    rail: 0,
    desktop: null as MediaQueryList | null,
  });

  useFrame((_, delta) => {
    const s = live.current;
    let stale = s.anchors.length === 0;
    for (let i = 0; i < s.anchors.length && !stale; i++) stale = !s.anchors[i]?.isConnected;
    if (stale) s.anchors = SECTION_ORDER.map(anchorOf);
    for (let i = 0; i < s.rects.length; i++) {
      const rect = s.anchors[i]?.getBoundingClientRect();
      s.rects[i].top = rect?.top ?? 0;
      s.rects[i].height = rect?.height ?? 0;
    }
    const { index, progress } = sectionProgress(s.rects, window.innerHeight, s.at);
    // While a case is inspected the shop settles on that case, wherever the scroll left it (a
    // "Ver de cerca" mid hand-over): the camera flies to its window at the case's own pose.
    const held = stageState.inspect;
    const target = held ? SECTION_ORDER.indexOf(held) + HOLD : index + progress;

    if (!stageState.ready) s.rail = target;
    else {
      s.rail = MathUtils.damp(s.rail, target, LAMBDA, Math.min(delta, 1 / 20));
      if (Math.abs(s.rail - target) < SETTLED) s.rail = target;
      else keepRendering();
    }
    s.desktop ??= window.matchMedia(DESKTOP_QUERY);
    railFrame(s.rail, s.desktop.matches ? 'desktop' : 'mobile', stageState.frame);
    stageState.t = s.rail;
  }, -2);

  return null;
}

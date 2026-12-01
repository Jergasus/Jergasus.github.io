'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Locale } from '@/i18n/routing';
import { ErrorBoundary } from './ErrorBoundary';
import { closedSnapshot, inspectSnapshot, subscribeInspect } from './inspectStore';
import { exposeDebug, resetStageState, stageState } from './state';
import { pickTier, type LiveTier, type Tier } from './tier';

const StageScene = dynamic(() => import('./scene/StageScene'), { ssr: false });

type Status = 'off' | 'loading' | 'ready' | 'failed';

/** WebGL probe on a throwaway canvas; its context is released straight away. */
function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

/** Never reads hardwareConcurrency (iOS always reports 2): reduced motion, WebGL and memory only. */
function detectTier(): Tier {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return pickTier({ reducedMotion, webgl: reducedMotion ? false : hasWebGL(), deviceMemory });
}

const INTENT = ['pointerdown', 'touchstart', 'scroll', 'keydown', 'wheel'] as const;
/** Milliseconds after `load` before the scene loads on idle when the visitor has not scrolled, touched or typed yet. */
const IDLE_DELAY = 3000;

/** Visible unless the page is known to be hidden (the server never is). */
const pageVisible = () => typeof document === 'undefined' || !document.hidden;

/**
 * The 3D stage behind the page (spec §7): one clay shopfront that the scroll
 * poses, opens and dresses, a progressive enhancement over the HTML. On mount
 * it picks the tier: `static` (reduced motion, no WebGL) marks
 * `<html data-stage="static">` and stops there, so the sections keep their
 * colours and their stills. Otherwise `pending`, and the scene chunk loads on
 * the first intent or on idle a few seconds after `load`. The scene's first frame sets
 * `ready`: each section moves its colour under the transparent canvas
 * (globals.css), so the shop sits between a section's colour and its copy. An error sets `failed`
 * (back to the stills). A hidden tab stops the frame loop. Unmounting (leaving
 * the home) clears the attribute and the shared state, so coming back snaps
 * the shop again.
 */
export function Stage({ locale }: { locale: Locale }) {
  const [stage, setStage] = useState<{ status: Status; tier: LiveTier }>({ status: 'off', tier: 'full' });
  const [active, setActive] = useState(pageVisible);
  /** False once unmounted: a late ready or error from the scene must not touch the page. */
  const live = useRef(false);

  useEffect(() => {
    live.current = true;
    const tier = detectTier();
    stageState.tier = tier;
    stageState.active = pageVisible();
    exposeDebug();
    const html = document.documentElement;
    const teardown = () => {
      live.current = false;
      resetStageState();
      delete html.dataset.stage;
    };
    if (tier === 'static') {
      html.dataset.stage = 'static';
      return teardown;
    }
    html.dataset.stage = 'pending';
    // Which scheduler holds the pending start, so the cleanup cancels it with the matching API.
    let pendingStart: { kind: 'idle' | 'timeout'; handle: number } | null = null;
    const start = () => {
      INTENT.forEach((type) => window.removeEventListener(type, start));
      if (live.current) setStage((s) => (s.status === 'off' ? { status: 'loading', tier } : s));
    };
    INTENT.forEach((type) => window.addEventListener(type, start, { passive: true }));
    // With no intent, the scene waits IDLE_DELAY after `load` and then an idle moment: the first
    // seconds belong to the HTML hero (its text is the LCP), and the main thread stays free while a
    // slow phone becomes interactive (the scene's chunk and shader compile are long tasks).
    const onIdle = () => {
      pendingStart =
        typeof window.requestIdleCallback === 'function'
          ? { kind: 'idle', handle: window.requestIdleCallback(start, { timeout: 2000 }) }
          : { kind: 'timeout', handle: window.setTimeout(start, 1000) };
    };
    const idle = () => {
      pendingStart = { kind: 'timeout', handle: window.setTimeout(onIdle, IDLE_DELAY) };
    };
    if (document.readyState === 'complete') idle();
    else window.addEventListener('load', idle, { once: true });
    return () => {
      window.removeEventListener('load', idle);
      INTENT.forEach((type) => window.removeEventListener(type, start));
      if (pendingStart?.kind === 'idle') window.cancelIdleCallback(pendingStart.handle);
      else if (pendingStart?.kind === 'timeout') window.clearTimeout(pendingStart.handle);
      teardown();
    };
  }, []);

  // Pause rendering while the tab is hidden.
  useEffect(() => {
    const onVisibility = () => {
      const visible = pageVisible();
      stageState.active = visible;
      setActive(() => visible);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Normalised pointer for the cursor light and the parallax (fine pointers only; touch never feeds it).
  useEffect(() => {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const pointer = stageState.pointer;
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
      pointer.active = true;
    };
    // Leaving the window lets the light drift again and the view settle back to centre (the scene
    // listens for the same event and draws the frames that ease it back).
    const onLeave = () => {
      pointer.active = false;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  const onReady = useCallback(() => {
    if (!live.current) return;
    stageState.ready = true;
    document.documentElement.dataset.stage = 'ready';
    setStage((s) => (s.status === 'loading' ? { ...s, status: 'ready' } : s));
  }, []);

  const onError = useCallback(() => {
    if (!live.current) return;
    stageState.ready = false;
    document.documentElement.dataset.stage = 'failed';
    setStage((s) => ({ ...s, status: 'failed' }));
  }, []);

  // While an inspect dialog is up the stage behind it is veiled and still: stop the frame loop.
  const { phase } = useSyncExternalStore(subscribeInspect, inspectSnapshot, closedSnapshot);
  const { status } = stage;
  if (status === 'off' || status === 'failed') return null;

  return (
    <>
      <div
        data-stage-canvas
        aria-hidden="true"
        data-ready={status === 'ready'}
        className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-lvh opacity-0 transition-opacity duration-500 ease-out data-[ready=true]:opacity-100"
      >
        <ErrorBoundary onError={onError}>
          <StageScene tier={stage.tier} locale={locale} active={active && phase !== 'open'} onReady={onReady} onError={onError} />
        </ErrorBoundary>
      </div>
    </>
  );
}

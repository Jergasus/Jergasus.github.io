'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { LanternLoader } from './LanternLoader';
import { Labels, type StallLabel } from './Labels';
import { closedSnapshot, inspectSnapshot, subscribeInspect } from './inspectStore';
import { exposeDebug, resetStreetState, streetState } from './state';
import { pickTier, type LiveTier, type Tier } from './tier';

const StreetScene = dynamic(() => import('./scene/StreetScene'), { ssr: false });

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

/** `<html data-street>` as an external store: the server and the first client render see no value. */
const subscribeStreetAttr = (notify: () => void) => {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-street'] });
  return () => observer.disconnect();
};
const readStreetAttr = () => document.documentElement.dataset.street ?? '';
const noStreetAttr = () => '';

const INTENT = ['pointerdown', 'touchstart', 'scroll', 'keydown', 'wheel'] as const;

/** Visible unless the page is known to be hidden (the server never is). */
const pageVisible = () => typeof document === 'undefined' || !document.hidden;

/**
 * The live 3D street behind the page (spec §8.3, §8.6), a progressive
 * enhancement over the HTML. On mount it picks the tier: `static` (reduced
 * motion, no WebGL) marks `<html data-street="static">` and stops there.
 * Otherwise `pending`, and the scene chunk loads on the first intent or on
 * idle after `load`. The scene's first frame sets `ready`; an error sets
 * `failed`. A hidden tab stops the frame loop. Unmounting (leaving the home)
 * clears the attribute and the shared state, so coming back snaps the camera
 * again instead of walking in from the origin.
 */
export function Street({ labels }: { labels: readonly StallLabel[] }) {
  const [stage, setStage] = useState<{ status: Status; tier: LiveTier }>({ status: 'off', tier: 'full' });
  const [active, setActive] = useState(pageVisible);
  /** False once unmounted: a late ready or error from the scene must not touch the page. */
  const live = useRef(false);

  useEffect(() => {
    live.current = true;
    const tier = detectTier();
    streetState.tier = tier;
    streetState.active = pageVisible();
    exposeDebug();
    const html = document.documentElement;
    const teardown = () => {
      live.current = false;
      resetStreetState();
      delete html.dataset.street;
    };
    if (tier === 'static') {
      html.dataset.street = 'static';
      return teardown;
    }
    html.dataset.street = 'pending';
    let idleHandle = 0;
    const start = () => {
      INTENT.forEach((type) => window.removeEventListener(type, start));
      if (live.current) setStage((s) => (s.status === 'off' ? { status: 'loading', tier } : s));
    };
    INTENT.forEach((type) => window.addEventListener(type, start, { passive: true }));
    const idle = () => {
      if (typeof window.requestIdleCallback === 'function') idleHandle = window.requestIdleCallback(start, { timeout: 2000 });
      else idleHandle = window.setTimeout(start, 1000);
    };
    if (document.readyState === 'complete') idle();
    else window.addEventListener('load', idle, { once: true });
    return () => {
      window.removeEventListener('load', idle);
      INTENT.forEach((type) => window.removeEventListener(type, start));
      if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleHandle);
      window.clearTimeout(idleHandle);
      teardown();
    };
  }, []);

  // Pause rendering while the tab is hidden (Review Focus 4).
  useEffect(() => {
    const onVisibility = () => {
      const visible = pageVisible();
      streetState.active = visible;
      setActive(visible);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Normalised pointer for the look-around (fine pointers only).
  useEffect(() => {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const onMove = (event: PointerEvent) => {
      streetState.pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
      streetState.pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
    };
    // Leaving the window lets the view settle back to centre.
    const onLeave = () => {
      streetState.pointer.x = 0;
      streetState.pointer.y = 0;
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
    streetState.ready = true;
    document.documentElement.dataset.street = 'ready';
    setStage((s) => (s.status === 'loading' ? { ...s, status: 'ready' } : s));
  }, []);

  const onError = useCallback(() => {
    if (!live.current) return;
    streetState.ready = false;
    document.documentElement.dataset.street = 'failed';
    setStage((s) => ({ ...s, status: 'failed' }));
  }, []);

  const { status } = stage;
  // While an inspect dialog is up the street behind it is veiled and still: stop the frame loop.
  const { phase } = useSyncExternalStore(subscribeInspect, inspectSnapshot, closedSnapshot);
  const attr = useSyncExternalStore(subscribeStreetAttr, readStreetAttr, noStreetAttr);
  // The loader waits behind the hero from the first paint; the static tier and a failed street never show it.
  const loader = attr === 'static' || status === 'failed' ? null : <LanternLoader />;
  if (status === 'off' || status === 'failed') return loader;

  return (
    <>
      {loader}
      <Labels labels={labels} tier={stage.tier} />
      <div
      data-street-canvas
      aria-hidden="true"
      data-ready={stage.status === 'ready'}
      className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-lvh opacity-0 transition-opacity duration-500 ease-out data-[ready=true]:opacity-100"
    >
      <ErrorBoundary onError={onError}>
        <StreetScene tier={stage.tier} active={active && phase !== 'open'} onReady={onReady} onError={onError} />
      </ErrorBoundary>
      </div>
    </>
  );
}

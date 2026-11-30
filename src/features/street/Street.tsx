'use client';

import dynamic from 'next/dynamic';
import { Component, useCallback, useEffect, useState, type ReactNode } from 'react';
import { exposeDebug, streetState } from './state';
import { pickTier, type Tier } from './tier';

const StreetScene = dynamic(() => import('./scene/StreetScene'), { ssr: false });

type Status = 'off' | 'loading' | 'ready' | 'failed';
type LiveTier = Exclude<Tier, 'static'>;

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

/** Any scene, WebGL or GLB failure drops the canvas; the HTML page carries on. */
class StreetErrorBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * The live 3D street behind the page (spec §8.3, §8.6), a progressive
 * enhancement over the HTML. On mount it picks the tier: `static` (reduced
 * motion, no WebGL) marks `<html data-street="static">` and stops there.
 * Otherwise `pending`, and the scene chunk loads on the first intent or on
 * idle after `load`. The scene's first frame sets `ready`; an error sets
 * `failed`. A hidden tab stops the frame loop.
 */
export function Street() {
  const [stage, setStage] = useState<{ status: Status; tier: LiveTier }>({ status: 'off', tier: 'full' });
  const [active, setActive] = useState(true);

  useEffect(() => {
    const tier = detectTier();
    streetState.tier = tier;
    exposeDebug();
    const html = document.documentElement;
    if (tier === 'static') {
      html.dataset.street = 'static';
      return;
    }
    html.dataset.street = 'pending';
    let cancelled = false;
    let idleHandle = 0;
    const start = () => {
      INTENT.forEach((type) => window.removeEventListener(type, start));
      if (!cancelled) setStage((s) => (s.status === 'off' ? { status: 'loading', tier } : s));
    };
    INTENT.forEach((type) => window.addEventListener(type, start, { passive: true }));
    const idle = () => {
      if (typeof window.requestIdleCallback === 'function') idleHandle = window.requestIdleCallback(start, { timeout: 2000 });
      else idleHandle = window.setTimeout(start, 1000);
    };
    if (document.readyState === 'complete') idle();
    else window.addEventListener('load', idle, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener('load', idle);
      INTENT.forEach((type) => window.removeEventListener(type, start));
      if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleHandle);
      window.clearTimeout(idleHandle);
    };
  }, []);

  // Pause rendering while the tab is hidden (Review Focus 4).
  useEffect(() => {
    const onVisibility = () => {
      const visible = !document.hidden;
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
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  const onReady = useCallback(() => {
    streetState.ready = true;
    document.documentElement.dataset.street = 'ready';
    setStage((s) => (s.status === 'loading' ? { ...s, status: 'ready' } : s));
  }, []);

  const onError = useCallback(() => {
    streetState.ready = false;
    document.documentElement.dataset.street = 'failed';
    setStage((s) => ({ ...s, status: 'failed' }));
  }, []);

  if (stage.status === 'off' || stage.status === 'failed') return null;

  return (
    <div
      data-street-canvas
      aria-hidden="true"
      data-ready={stage.status === 'ready'}
      className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-lvh opacity-0 transition-opacity duration-500 ease-out data-[ready=true]:opacity-100"
    >
      <StreetErrorBoundary onError={onError}>
        <StreetScene tier={stage.tier} active={active} onReady={onReady} onError={onError} />
      </StreetErrorBoundary>
    </div>
  );
}

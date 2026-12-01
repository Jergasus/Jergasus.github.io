'use client';

import { Suspense, useEffect, useRef } from 'react';
import { createRoot, extend, invalidate, useFrame, type ReconcilerRoot, type RootState } from '@react-three/fiber';
import { NeutralToneMapping, Group } from 'three';
import type { Locale } from '@/i18n/routing';
import { CAMERA_RIG } from '../director';
import { ErrorBoundary } from '../ErrorBoundary';
import { subscribeInspect } from '../inspectStore';
import { stageState } from '../state';
import { TIER_SETTINGS, type LiveTier } from '../tier';
import { CameraRig } from './CameraRig';
import { Director } from './Director';
import { takeBusy } from './frames';
import { forgetFailedLoads } from './kit';
import { Shop } from './Shop';

/*
 * Only the three.js classes the JSX below uses. R3F's <Canvas> registers the
 * whole THREE namespace, which defeats tree-shaking (3D JS budget, spec §10),
 * so the scene drives an R3F root directly with this catalogue instead. No drei.
 */
extend({ Group });

type Size = RootState['size'];

export interface StageSceneProps {
  tier: LiveTier;
  locale: Locale;
  active: boolean;
  onReady: () => void;
  onError: () => void;
}

const { distance, elevation, target } = CAMERA_RIG;
const CAMERA = {
  fov: 20,
  near: 5,
  far: 80,
  position: [target[0], target[1] + distance * Math.sin(elevation), target[2] + distance * Math.cos(elevation)] as [
    number,
    number,
    number,
  ],
};

/**
 * Inside the Suspense boundary with the shop, so its first frame is the first
 * frame with the shop in it: it announces ready right after that frame
 * renders. It also keeps the clock and the draw-call count, and, last in the
 * frame, asks for the next one while anything is still moving (frames.ts).
 */
function Heartbeat({ onReady }: { onReady: () => void }) {
  const announced = useRef(false);
  const frame = useRef(0);
  // A ready queued for the next frame must not land after the stage is gone.
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useFrame(({ gl, invalidate: next }, delta) => {
    if (!announced.current) {
      announced.current = true;
      frame.current = requestAnimationFrame(onReady);
    }
    if (stageState.ready) stageState.time += Math.min(delta, 0.1);
    stageState.drawCalls = gl.info.render.calls;
    if (takeBusy()) next();
  });
  return null;
}

function Stage3D({ tier, locale, onReady, onError }: Omit<StageSceneProps, 'active'>) {
  return (
    <ErrorBoundary onError={onError}>
      <CameraRig />
      <Director />
      <Suspense fallback={null}>
        <Shop tier={tier} locale={locale}>
          <Heartbeat onReady={onReady} />
        </Shop>
      </Suspense>
    </ErrorBoundary>
  );
}

/** (Re)applies the renderer settings and the scene to the root, as <Canvas> does on every render. */
function present(root: ReconcilerRoot<HTMLCanvasElement>, size: Size, props: StageSceneProps) {
  const { tier, locale, active, onReady, onError } = props;
  const settings = TIER_SETTINGS[tier];
  root
    .configure({
      size,
      dpr: settings.dpr,
      // On demand: scroll, pointer and resize ask for frames, and so does anything still moving.
      frameloop: active ? 'demand' : 'never',
      // Transparent: the colour blocks behind belong to the page. Khronos Neutral tone mapping keeps the
      // dressings' hues (sampled from the renders) where AgX would wash the creams and pinks out.
      gl: {
        antialias: settings.antialias,
        alpha: true,
        powerPreference: 'high-performance',
        toneMapping: NeutralToneMapping,
      },
      camera: CAMERA,
    })
    // A loop that comes back from "never" (tab shown again, dialog closed) draws at once. After the
    // configure has applied: while the frameloop still reads "never", invalidate() does nothing.
    .then(() => {
      if (active) invalidate();
    })
    .catch(onError);
  try {
    root.render(<Stage3D tier={tier} locale={locale} onReady={onReady} onError={onError} />);
  } catch {
    onError();
  }
}

/**
 * The clay shop behind the page (spec §7, §8.1). Mounted lazily by Stage.tsx;
 * `active` false stops the frame loop (hidden tab, open inspect dialog).
 */
export default function StageScene(props: StageSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<ReconcilerRoot<HTMLCanvasElement> | null>(null);
  const sizeRef = useRef<Size | null>(null);
  const propsRef = useRef(props);

  // Every render: keep the latest props and push them to the live root.
  useEffect(() => {
    propsRef.current = props;
    if (rootRef.current && sizeRef.current) present(rootRef.current, sizeRef.current, props);
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    const root = createRoot(canvas);
    rootRef.current = root;
    // A lost GL context (GPU reset, the browser reclaiming memory) leaves a frozen frame: hand the page
    // back to the stills. No preventDefault: nothing restores the stage, it is unmounted.
    const onContextLost = () => propsRef.current.onError();
    canvas.addEventListener('webglcontextlost', onContextLost);
    const measure = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      sizeRef.current = { width: rect.width, height: rect.height, top: rect.top, left: rect.left };
      present(root, sizeRef.current, propsRef.current);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    measure();
    // Input that moves the shop: draw a frame (frames.ts keeps drawing while it eases).
    const wake = () => invalidate();
    const events = ['scroll', 'pointermove', 'resize'] as const;
    for (const type of events) window.addEventListener(type, wake, { passive: true });
    // The pointer leaving the page (Stage.tsx clears it) eases the cursor light and the parallax back to rest.
    const html = document.documentElement;
    html.addEventListener('pointerleave', wake);
    // Opening and closing an inspect starts a camera flight: draw it, whatever else re-renders.
    const unsubscribe = subscribeInspect(wake);
    return () => {
      canvas.removeEventListener('webglcontextlost', onContextLost);
      unsubscribe();
      for (const type of events) window.removeEventListener(type, wake);
      html.removeEventListener('pointerleave', wake);
      observer.disconnect();
      rootRef.current = null;
      root.unmount();
      // A failed load is retried by the next mount (coming back to the home), not by this one.
      forgetFailedLoads();
    };
  }, []);

  return <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />;
}

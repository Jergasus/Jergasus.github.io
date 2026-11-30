'use client';

import { Suspense, use, useEffect, useRef } from 'react';
import { createRoot, extend, useFrame, type ReconcilerRoot, type RootState } from '@react-three/fiber';
import { Color, DirectionalLight, Fog, Group, HemisphereLight, PointLight } from 'three';
import { ErrorBoundary } from '../ErrorBoundary';
import { STREET } from '../layout';
import { streetState } from '../state';
import { TIER_SETTINGS, type LiveTier } from '../tier';
import { CameraRig } from './CameraRig';
import { LabelAnchors } from './LabelAnchors';
import { loadKit } from './kit';
import { Lanterns } from './Lanterns';
import { Screens } from './Screens';
import { StallHits } from './StallHits';
import { FOG, PALETTE } from './palette';
import { MOON_DIRECTION, Sky } from './Sky';
import { StallKit } from './StallKit';
import { Surroundings } from './Surroundings';
import { Crowd } from './life/Crowd';
import { Fireflies } from './life/Fireflies';
import { StallLife } from './life/StallLife';
import { Steam } from './life/Steam';
import { tickLife } from './life/wind';

/*
 * Only the three.js classes the JSX below uses. R3F's <Canvas> registers the
 * whole THREE namespace, which defeats tree-shaking (3D JS budget, spec §10),
 * so the scene drives an R3F root directly with this catalogue instead.
 */
extend({ Color, DirectionalLight, Fog, Group, HemisphereLight, PointLight });

type Size = RootState['size'];

export interface StreetSceneProps {
  tier: LiveTier;
  active: boolean;
  onReady: () => void;
  onError: () => void;
}

const MOON_POSITION = MOON_DIRECTION.clone().multiplyScalar(40).toArray();
const CAMERA = { fov: 50, near: 0.1, far: 220, position: [0, STREET.eyeHeight, 0] as [number, number, number] };

/** The kit-dependent street; suspends until street.glb is loaded and prepared. */
function World({ tier }: { tier: LiveTier }) {
  const kit = use(loadKit());
  const { outline } = TIER_SETTINGS[tier];
  return (
    <>
      <Surroundings kit={kit} tier={tier} outline={outline} />
      <StallKit kit={kit} outline={outline} />
      <Screens kit={kit} tier={tier} />
      <Lanterns kit={kit} tier={tier} outline={outline} />
      <StallLife kit={kit} outline={outline} />
      <Crowd kit={kit} tier={tier} outline={outline} />
      <Fireflies kit={kit} tier={tier} />
      <Steam kit={kit} tier={tier} />
      <LabelAnchors kit={kit} />
      <StallHits />
    </>
  );
}

/**
 * Inside the Suspense boundary with the world, so its first frame is the
 * first frame with the street in it: it announces ready right after that
 * frame renders. It also keeps the clock and the draw-call count.
 */
function Heartbeat({ onReady }: { onReady: () => void }) {
  const announced = useRef(false);
  const frame = useRef(0);
  // A ready queued for the next frame must not land after the street is gone.
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useFrame(({ gl }, delta) => {
    if (!announced.current) {
      announced.current = true;
      frame.current = requestAnimationFrame(onReady);
    }
    if (streetState.ready) streetState.time += Math.min(delta, 0.1);
    // One clock for the whole life layer (wind, people, stall life); `?still=` freezes it.
    streetState.lifeTime = streetState.still ?? streetState.time;
    tickLife(streetState.lifeTime);
    streetState.drawCalls = gl.info.render.calls;
  });
  return null;
}

function Street3D({ tier, onReady, onError }: Omit<StreetSceneProps, 'active'>) {
  return (
    <ErrorBoundary onError={onError}>
      <color attach="background" args={[PALETTE.night]} />
      <fog attach="fog" args={[PALETTE.horizon, FOG.near, FOG.far]} />
      <hemisphereLight args={[PALETTE.skyFill, PALETTE.groundFill, 0.9]} />
      <directionalLight color={PALETTE.moon} intensity={0.75} position={MOON_POSITION} />
      <CameraRig />
      <Sky tier={tier} />
      <Suspense fallback={null}>
        <World tier={tier} />
        <Heartbeat onReady={onReady} />
      </Suspense>
    </ErrorBoundary>
  );
}

/** (Re)applies the renderer settings and the scene to the root, as <Canvas> does on every render. */
function present(root: ReconcilerRoot<HTMLCanvasElement>, size: Size, props: StreetSceneProps) {
  const { tier, active, onReady, onError } = props;
  const settings = TIER_SETTINGS[tier];
  root
    .configure({
      size,
      dpr: settings.dpr,
      flat: true,
      frameloop: active ? 'always' : 'never',
      gl: { antialias: tier === 'full', alpha: false, powerPreference: 'high-performance' },
      camera: CAMERA,
    })
    .catch(onError);
  try {
    root.render(<Street3D tier={tier} onReady={onReady} onError={onError} />);
  } catch {
    onError();
  }
}

/**
 * The persistent night street behind the page (spec §8.3): toon-lit kit
 * stalls, lantern wires, a sky dome and fog in the CSS night palette. Mounted
 * lazily by Street.tsx; `active` false stops the frame loop.
 */
export default function StreetScene(props: StreetSceneProps) {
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
    const measure = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      sizeRef.current = { width: rect.width, height: rect.height, top: rect.top, left: rect.left };
      present(root, sizeRef.current, propsRef.current);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    measure();
    return () => {
      observer.disconnect();
      rootRef.current = null;
      root.unmount();
    };
  }, []);

  return <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />;
}

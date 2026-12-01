'use client';

import { Suspense, use, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot, useFrame, useThree, type ReconcilerRoot, type RootState } from '@react-three/fiber';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  NeutralToneMapping,
  SRGBColorSpace,
  Scene,
  TextureLoader,
  type Material,
  type PerspectiveCamera,
  type Texture,
} from 'three';
import type { ProjectSlug } from '@/content/projects';
import { BEATS, FIRST_CASE, NEXT_CASE } from '@/content/story';
import type { Locale } from '@/i18n/routing';
import { ErrorBoundary } from '@/features/stage/ErrorBoundary';
import { cursorLight } from '@/features/stage/scene/bakedMaterial';
import { forgetFailedLoads, loadShop, type ShopKit } from '@/features/stage/scene/kit';
import { TIER_SETTINGS, type LiveTier } from '@/features/stage/tier';
import { applyChrome } from '../chrome';
import { dampDisarm, disarmTarget } from '../explore';
import { applyHud } from '../hud';
import { createPerfMonitor } from '../perfMonitor';
import { damp } from '../progress';
import { filmMedia, type CaseMedia } from '../media';
import { filmState } from '../state';
import { frameAt, type Layout } from '../timeline';
import { createExplore } from './Explore';
import { createBuild, type Shot } from './Build';
import { applyCamera } from './Camera';
import { createDive } from './Dive';
import { createNext } from './Next';
import { createNight, nightPrograms } from './Night';
import { PAPER_BG } from './Paper';
import { loadStreet } from './Street';

/*
 * The film's one 3D scene (spec §6), fixed behind the page and lazy-loaded by
 * Film.tsx. It drives an R3F root directly (as the stage did: <Canvas> would
 * register the whole THREE namespace and defeat tree-shaking). Each frame it
 * damps p toward the scroll's exact progress (the only damped value), takes
 * the timeline's frame at p and hands it to the beats: Night, Dive, Build,
 * Explore and the Camera, then Next (beat 5: out of the window, the street,
 * the next shop and its paper build). The featured cases are data (story.ts).
 * Beat 5's street kit and the next case's shot load lazily, as beat 4 plays.
 */

/** How fast p catches up with the scroll (the spike's cinematic lag). */
const LAG = 4.2;
const NIGHT_BG = new Color('#03050b');
const BLUE_BG = new Color('#020714');
const ALIVE = BEATS.find((b) => b.id === 'alive')!;
const NEXT_FROM = BEATS.find((b) => b.id === 'next')!.from;
/** Beat 5's assets load once the film is half way through beat 4 (or a deep link lands past it). */
const NEXT_LOAD_AT = ALIVE.from + 0.5 * (ALIVE.to - ALIVE.from);

/* ---------------------------------------------------------------- assets */

interface LoadedShot extends Shot {
  media: CaseMedia;
}

const shotPromises = new Map<string, Promise<LoadedShot>>();
const failedShots = new Set<string>();

/** A featured case's shot for a layout (scripts/capture-shots.ts), once per session. */
function loadShot(slug: ProjectSlug, layout: Layout): Promise<LoadedShot> {
  const key = `${slug}:${layout}`;
  let promise = shotPromises.get(key);
  if (!promise) {
    const media = filmMedia(slug, layout);
    promise = new TextureLoader().loadAsync(media.image).then((texture: Texture) => {
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      return { texture, slices: media.slices, media };
    });
    promise.catch(() => failedShots.add(key));
    shotPromises.set(key, promise);
  }
  return promise;
}

// This chunk loads as the film starts: ask for the shop and the shot right away, not once React
// has mounted the scene (both are cached promises, and a failure is retried on the next mount).
loadShop().catch(() => undefined);
loadShot(FIRST_CASE, filmState.layout).catch(() => undefined);

function forgetFailedShots() {
  for (const key of failedShots) shotPromises.delete(key);
  failedShots.clear();
}

/* ---------------------------------------------------------------- the world */

interface World {
  update(state: RootState, dt: number): void;
  resize(width: number, height: number, dpr: number): void;
  dispose(): void;
}

function createWorld(kit: ShopKit, shot: LoadedShot, layout: Layout, locale: Locale, state: RootState): World {
  const { scene, gl } = state;
  const camera = state.camera as PerspectiveCamera;
  scene.background = NIGHT_BG.clone();
  const night = createNight(kit, locale);
  const build = createBuild(layout, shot);
  const dive = createDive(camera);
  const explore = createExplore(layout);
  const next = createNext(kit, locale);
  scene.add(night.group, build.group, next.group, explore.mesh, camera);

  // The night's programs now; the dive's and the build's right after the first frame (warm), so
  // the lit shop shows as soon as it can and the blueprint still never compiles mid-dive.
  gl.compile(scene, camera);
  const overlay = camera.getObjectByName('passage');
  let warmed = false;
  const warm = () => {
    warmed = true;
    const nightShown = night.group.visible;
    night.group.visible = true;
    build.showAll(true);
    if (overlay) overlay.visible = true;
    // Parallel where the GPU can (KHR_parallel_shader_compile); it collects what to compile right away.
    gl.compileAsync(scene, camera).catch(() => undefined);
    build.showAll(false);
    night.group.visible = nightShown;
    if (overlay) overlay.visible = false;
    // Upload the shot now too, not on the frame the first piece appears (right after the flash).
    gl.initTexture(shot.texture);
  };

  const monitor = createPerfMonitor({ threshold: 40, windowMs: 2000 });
  let resumes = filmState.resumes;
  const size = { width: 1, height: 1 };
  /** The pointer over the built page, -1..1 each way from its centre (beat 4's disarm leans toward it). */
  const tilt = { x: 0, y: 0 };
  let fpsTimer = 0;
  let loadingLayout: Layout | null = null;
  /** Beat 5's lazy assets: asked for once, and the next case's shot per layout. */
  let streetAsked = false;
  let nextShotLayout: Layout | null = null;
  /** Compiles what just arrived (shown once, out of sight of nothing: the renderer only collects programs). */
  const precompile = () => {
    const shown = next.group.visible;
    next.showAll(true);
    gl.compileAsync(scene, camera).catch(() => undefined);
    next.showAll(false);
    next.group.visible = shown;
  };
  const fpsBox = new URLSearchParams(location.search).has('fps') ? document.querySelector<HTMLElement>('[data-film-fps]') : null;

  return {
    update(root, rawDt) {
      const dt = Math.min(rawDt, 0.1);
      const time = root.clock.elapsedTime;

      // The runtime monitor: ~2 s under 40 fps drops to lite (fewer effects, DPR 1).
      if (resumes !== filmState.resumes) {
        resumes = filmState.resumes;
        monitor.resume();
      }
      monitor.sample(rawDt * 1000);
      filmState.fps = monitor.fps();
      if (!filmState.lite && !filmState.holdTier && monitor.shouldDowngrade()) {
        filmState.lite = true;
        root.setDpr(1);
      }

      // Once the lit shop is on screen (ready): the programs the dive and the build will need.
      if (!warmed && filmState.ready) warm();

      // A rotated phone: build the other layout's page once its shot is in.
      const wanted = filmState.layout;
      if (wanted !== build.layout && loadingLayout !== wanted) {
        loadingLayout = wanted;
        loadShot(FIRST_CASE, wanted)
          .then((s) => {
            if (filmState.layout !== wanted) return;
            gl.initTexture(s.texture);
            build.setLayout(wanted, s);
            explore.setLayout(wanted);
          })
          .catch(() => undefined)
          .finally(() => {
            loadingLayout = null;
          });
      }

      // Beat 5's street and the next case's shot, lazily: as beat 4 plays (or a deep link lands past it).
      if (Math.max(filmState.p, filmState.target) >= NEXT_LOAD_AT) {
        if (!streetAsked) {
          streetAsked = true;
          loadStreet()
            .then((kit) => {
              next.setStreet(kit, NIGHT_BG);
              filmState.loaded.street = true;
              precompile();
            })
            .catch(() => {
              // Given up for the session (no retry every frame): the street is dressing, not story,
              // and without it the two shops stand in the dark, as the night shop does in beat 1.
            });
        }
        if (nextShotLayout !== build.layout) {
          const want = build.layout;
          nextShotLayout = want;
          // Folded blank right away (its pieces are data), printed once the shot arrives.
          next.setBlank(want, filmMedia(NEXT_CASE, want).slices);
          loadShot(NEXT_CASE, want)
            .then((s) => {
              if (build.layout !== want) return;
              gl.initTexture(s.texture);
              next.setShot(want, s);
              filmState.loaded.next = true;
              precompile();
            })
            .catch(() => {
              // Given up for this layout (no retry every frame): the paper unfolds blank.
            });
        }
      }

      // p, the only damped value: a deep link or the first frame snaps.
      if (filmState.snap) {
        filmState.p = filmState.target;
        filmState.snap = false;
      } else {
        filmState.p = damp(filmState.p, filmState.target, LAG, dt);
      }
      const frame = frameAt(filmState.p, build.layout, filmState.frame);

      (scene.background as Color).copy(frame.crossed ? BLUE_BG : frame.paper ? PAPER_BG : NIGHT_BG);
      // The night shop is beats 1-2's; from beat 5 on, its place on the street is the first client's shop (Next).
      const nightOn = !frame.crossed && frame.p < NEXT_FROM;
      night.group.visible = nightOn;
      applyCamera(camera, frame, build.layout, size.width / size.height, time);
      camera.updateMatrixWorld();
      if (nightOn) night.update(frame, time, dt, camera, filmState.pointer);
      else if (frame.p >= NEXT_FROM) cursorLight.color.value.setRGB(0, 0, 0);
      dive.update(frame, time, camera, filmState.lite);

      // Beat 4's disarm: interaction state, damped on the scene's clock (never story state).
      const target = disarmTarget({ hover: filmState.hover, held: filmState.hold, explore: frame.explore });
      const first = frame.exploreCase === 0;
      // Not explorable (or the site is open): snapped to 0, so a reverse scroll into the build is exact at once.
      filmState.disarm = filmState.live || frame.explore < 0.5 ? 0 : dampDisarm(filmState.disarm, target, dt);
      const rect = filmState.pageRect;
      const pointer = filmState.pointer;
      if (rect.width > 0 && pointer.active) {
        const px = ((pointer.x + 1) / 2) * size.width;
        const py = ((1 - pointer.y) / 2) * size.height;
        tilt.x = Math.max(-1, Math.min(1, (px - rect.x - rect.width / 2) / (rect.width / 2)));
        tilt.y = Math.max(-1, Math.min(1, (py - rect.y - rect.height / 2) / (rect.height / 2)));
      }
      // The disarm parts beat 4's built page into its layers; on beat 5's paper page it lifts the flaps.
      const disarm = filmState.disarm;
      build.update(frame, time, camera, filmState.lite, first ? disarm : 0, tilt);
      next.update(frame, time, camera, filmState.lite, first ? 0 : disarm);
      explore.update(frame, time, filmState.hover, disarm, camera, size, filmState.pageRect);

      // Beat 3's blueprint HUD: where its labels point, then the labels themselves (a DOM overlay).
      const hudDisarm = first ? disarm : 0;
      let hud = hudDisarm > 0.001;
      for (let i = 0; i < frame.hud.length; i++) hud ||= frame.hud[i] > 0;
      if (hud) build.anchors(camera, size, filmState.hudAnchors);
      else filmState.hudAnchors.fill(Number.NaN);
      applyHud(frame, hudDisarm, build.layout, size, filmState.hudAnchors);

      // The chrome follows the frame (written only when it changes).
      applyChrome(frame);

      filmState.frames++;
      const calls = gl.info.render.calls;
      filmState.drawCalls = calls;
      filmState.maxDrawCalls = Math.max(filmState.maxDrawCalls, calls);
      fpsTimer += rawDt;
      if (fpsBox && fpsTimer > 0.5) {
        fpsTimer = 0;
        fpsBox.textContent = `${Math.round(filmState.fps)} fps · ${calls} dc · p ${filmState.p.toFixed(3)} · ${filmState.lite ? 'lite' : filmState.tier}`;
      }
    },
    resize(width, height, dpr) {
      size.width = width;
      size.height = height;
      build.resize(height, dpr, width / height);
    },
    dispose() {
      dive.dispose();
      scene.remove(night.group, build.group, next.group, explore.mesh, camera);
      night.dispose();
      build.dispose();
      next.dispose();
      explore.dispose();
    },
  };
}

/**
 * The night's programs, compiled while the shop and the shot still download
 * (the Suspense fallback): the GPU links them in parallel with the network, so
 * the first frame does not wait for it. Its throwaway materials are kept until
 * the world exists (a program is freed with its last material).
 */
let warmMaterials: Material[] = [];
function releaseWarmMaterials() {
  for (const m of warmMaterials) m.dispose();
  warmMaterials = [];
}

function Prewarm() {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  useLayoutEffect(() => {
    if (warmMaterials.length) return;
    const scene = new Scene();
    const triangle = (colors: boolean) => {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
      g.setAttribute('normal', new BufferAttribute(new Float32Array(9), 3));
      if (colors) g.setAttribute('color', new BufferAttribute(new Float32Array(12), 4));
      return g;
    };
    const plain = triangle(false);
    const colored = triangle(true);
    for (const { material, colors } of nightPrograms()) {
      warmMaterials.push(material);
      scene.add(new Mesh(colors ? colored : plain, material));
    }
    try {
      gl.compile(scene, camera);
    } catch {
      // Only a head start: the real compile reports any error.
    }
    plain.dispose();
    colored.dispose();
  }, [gl, camera]);
  return null;
}

/** Inside the Suspense boundary: its first frame is the first frame with the shop in it. */
function FilmWorld({ locale, onReady }: { locale: Locale; onReady: () => void }) {
  const [layout] = useState(() => filmState.layout);
  // Both at once: the shot must not wait for the shop to arrive before it starts loading.
  const shotLoad = loadShot(FIRST_CASE, layout);
  const kit = use(loadShop());
  const shot = use(shotLoad);
  const get = useThree((s) => s.get);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const world = useRef<World | null>(null);
  const announced = useRef(false);
  const readyFrame = useRef(0);

  useLayoutEffect(() => {
    const w = createWorld(kit, shot, layout, locale, get());
    world.current = w;
    releaseWarmMaterials();
    return () => {
      world.current = null;
      w.dispose();
    };
  }, [kit, shot, layout, locale, get]);

  useLayoutEffect(() => {
    world.current?.resize(size.width, size.height, dpr);
  }, [size.width, size.height, dpr]);

  useEffect(() => () => cancelAnimationFrame(readyFrame.current), []);

  useFrame((state, dt) => {
    world.current?.update(state, dt);
    if (!announced.current) {
      announced.current = true;
      readyFrame.current = requestAnimationFrame(onReady);
    }
  });
  return null;
}

export interface FilmSceneProps {
  tier: LiveTier;
  locale: Locale;
  active: boolean;
  onReady: () => void;
  onError: () => void;
}

type Size = RootState['size'];

function present(root: ReconcilerRoot<HTMLCanvasElement>, size: Size, props: FilmSceneProps) {
  const { tier, locale, active, onReady, onError } = props;
  const settings = TIER_SETTINGS[tier];
  root
    .configure({
      size,
      dpr: filmState.lite ? 1 : settings.dpr,
      frameloop: active ? 'always' : 'never',
      gl: { antialias: settings.antialias, alpha: false, powerPreference: 'high-performance', toneMapping: NeutralToneMapping },
      camera: { fov: 45, near: 0.03, far: 420, position: [0, 2, 20] },
    })
    .catch(onError);
  try {
    root.render(
      <ErrorBoundary onError={onError}>
        <Suspense fallback={<Prewarm />}>
          <FilmWorld locale={locale} onReady={onReady} />
        </Suspense>
      </ErrorBoundary>,
    );
  } catch {
    onError();
  }
}

/** The film's canvas (Film.tsx mounts it lazily); `active` false stops the frame loop (hidden tab). */
export default function FilmScene(props: FilmSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<ReconcilerRoot<HTMLCanvasElement> | null>(null);
  const sizeRef = useRef<Size | null>(null);
  const propsRef = useRef(props);

  useEffect(() => {
    propsRef.current = props;
    if (rootRef.current && sizeRef.current) present(rootRef.current, sizeRef.current, props);
  });

  // The loop starts drawing again (tab shown, film back in view): the perf monitor warms up anew.
  const { active } = props;
  useEffect(() => {
    if (active) filmState.resumes++;
  }, [active]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // A fresh canvas per mount (StrictMode mounts twice; an R3F root is created once per canvas).
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    host.append(canvas);
    const root = createRoot(canvas);
    rootRef.current = root;
    filmState.canvas = true;
    // A lost GL context leaves a frozen frame: hand the page back to the calm version.
    const onContextLost = () => propsRef.current.onError();
    canvas.addEventListener('webglcontextlost', onContextLost);
    const measure = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      sizeRef.current = { width: rect.width, height: rect.height, top: 0, left: 0 };
      present(root, sizeRef.current, propsRef.current);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    measure();
    return () => {
      canvas.removeEventListener('webglcontextlost', onContextLost);
      observer.disconnect();
      rootRef.current = null;
      filmState.canvas = false;
      root.unmount();
      releaseWarmMaterials();
      canvas.remove();
      forgetFailedLoads();
      forgetFailedShots();
    };
  }, []);

  return <div ref={hostRef} style={{ width: '100%', height: '100%' }} />;
}

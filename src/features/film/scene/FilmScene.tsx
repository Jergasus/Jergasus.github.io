'use client';

import { useEffect, useRef } from 'react';
import { NeutralToneMapping, PerspectiveCamera, Plane, Quaternion, Raycaster, SRGBColorSpace, Scene, TextureLoader, Vector2, Vector3, WebGLRenderer, type Object3D, type Texture } from 'three';
import type { ProjectSlug } from '@/content/projects';
import { FIRST_CASE } from '@/content/story';
import { TIER_SETTINGS, type LiveTier } from '../tier';
import { applyChrome } from '../chrome';
import { DISARM_GATE, dampDisarm, disarmShown, disarmTarget } from '../explore';
import { HUB, coverFov, frontCorners, glideStep, panOffset, pickable } from '../hub';
import { POND } from '../plaza';
import { koiAim, type PondShape } from '../koi';
import { closePond } from '../pond';
import { applyHubOverlay } from '../hubOverlay';
import { applyHud } from '../hud';
import { createPerfMonitor } from '../perfMonitor';
import { damp, dampSpring, seenGap } from '../progress';
import { filmMedia, type CaseMedia } from '../media';
import { requestReturn } from '../shopStore';
import { FLY_S, carried, flyAt, flyEase } from '../fly';
import { SHOP_STORY, facingPose, shopFrameAt, storyOf, type Story } from '../shopTimeline';
import { filmState } from '../state';
import { frameAt, type CameraPose, type Layout } from '../timeline';
import { BUILD_BG, createBuild, type Build, type Shot } from './Build';
import { createDive } from './Dive';
import { createExplore } from './Explore';
import { PAPER_BG, createPaper } from './Paper';
import { createWake, wakeStep } from '../wake';
import { KOI_POND, createSchool, scatter, stepSchool } from '../school';
import { DIVE, DIVE_LOOK, DIVE_SETTLED, burstAt, createDivePath, createRise, diveAt, divePose, entryPoint, prepareDive, prepareRise, riseAt, risePose, rippleAt } from '../diveTimeline';
import { IMPACT_SPAN, createImpact } from './Impact';
import { applyCamera } from './Camera';
import { createOutside } from './Outside';
import { shared } from '../ink/materials';
import { Opening } from '../ink/opening';
import { PAINT_R, SWAP, atmosphere, createCutHold, createInkPath, cutVeil, type InkPath } from '../ink/path';
import { washi } from '../ink/textures';
import { buildInkWorld, loadInkAssets, type InkWorld } from '../ink/world';

/*
 * The film's one 3D scene (spec §6, §8i), fixed behind the page and lazy-loaded by Film.tsx: one plain
 * WebGLRenderer (no React renderer in between). It draws the ink world from its first frame: the hanging scroll
 * (the loader), the push into its painting, the climb, the clouds and the plaza, and the stall stories.
 * Each frame it damps p toward the scroll's exact progress (the only damped value) and takes the timeline's frame
 * at p (or a story's). On the plaza it also damps the 2D pan (interaction state, never story state) and writes
 * each slot's front on screen (picking, the overlay).
 */

/** The settled underwater view's pitch (rad): where the water's gradient sits as designed. */
const SETTLED_PITCH = Math.atan2(DIVE_LOOK[1] - DIVE_SETTLED[1], Math.hypot(DIVE_LOOK[0] - DIVE_SETTLED[0], DIVE_LOOK[2] - DIVE_SETTLED[2]));

/**
 * How fast p catches up with the scroll: a critically damped spring (Task 6c, motion audit 2), its steady lag the
 * spike's cinematic ~238 ms (2/ω, as the first-order lag of 4.2 it replaces), with no surge per wheel notch.
 */
const P_OMEGA = 8.4;
/** How fast the drawn pan catches up with the asked one (a wheel, the keyboard); a fling's glide is hub.ts glideStep. */
const PAN_OMEGA = 18;
const PICKABLE = pickable(HUB);
/**
 * The arrival's pan hint (review fix 8): once per visit, a moment after the plaza comes up and only if the
 * visitor has not panned, the camera drifts toward the nearest wing and back, wordless and decorative.
 */
const PEEK = { after: 0.9, length: 2.4, reach: { mobile: 1.9, desktop: 1.2 }, release: 10 } as const;
const firstWing = PICKABLE[0];
const PEEK_SIDE = firstWing ? Math.sign(firstWing.x) || -1 : -1;
const POND_SHAPE: PondShape = { cx: POND.centre[0], cz: POND.centre[2], ra: POND.ra, rb: POND.rb };
/** The reduced-motion query, read once (its `.matches` is live); never `matchMedia` per frame. */
let motionQuery: MediaQueryList | null = null;
const reducedMotion = () => {
  if (!motionQuery && typeof matchMedia === 'function') motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  return motionQuery?.matches ?? false;
};
/** The lite tier's pixel ratio waits at most this long for a still or veiled frame (s). */
const DPR_WAIT_S = 2.5;
/** How fast a story's drawn progress catches up with its scroll (as the film's p). */
const STORY_OMEGA = P_OMEGA;
/** A return from inside a story's build (Esc, "← plaza", Back mid-story) cuts out to its stall under a short warm flash (s). */
const CUT_FLASH_S = 0.45;
const FRONTS = PICKABLE.map((s) => frontCorners(s).map((c) => new Vector3(...c)));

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


function forgetFailedShots() {
  for (const key of failedShots) shotPromises.delete(key);
  failedShots.clear();
}

/* ---------------------------------------------------------------- the world */

interface World {
  /** One frame: `time` the scene's clock (s), `dt` the frame's interval (s, from the rAF timestamps). */
  update(time: number, dt: number): void;
  resize(width: number, height: number, dpr: number): void;
  dispose(): void;
}

interface WorldHooks {
  /** The ink world is in and built (the scroll has its painting): the film is ready. */
  onLoaded(): void;
  onError(): void;
}

/** What the world draws with (the film's own renderer: FilmScene below). */
interface Host {
  scene: Scene;
  gl: WebGLRenderer;
  camera: PerspectiveCamera;
  /** Drops the pixel ratio (the lite tier). */
  setDpr(dpr: number): void;
}

function createWorld(initial: Layout, host: Host, hooks: WorldHooks): World {
  const { scene, gl, camera } = host;
  scene.background = null;
  let disposed = false;
  /**
   * The fly build (a story's site flying in over the washi sketch): made once its shot is in, which is asked for
   * only once the plaza's environment is in, or as a fly story starts. The plaza's first frame never waits for it.
   */
  let build: Build | null = null;
  const dive = createDive(camera);
  const impact = createImpact(camera);
  const explore = createExplore(initial);
  const outside = createOutside();
  // The paper build (Task 3's), for the stories that unfold (their shot comes in as the story starts).
  const paper = createPaper();
  scene.add(outside.group, paper.group, explore.mesh, camera);

  /* the ink world (spec §8i): washi under everything, the hanging scroll while the world loads */
  const size = { width: 1, height: 1, dpr: 1 };
  const [paperTex, paperCanvas] = washi(512, 3);
  shared.uPaper.value = paperTex;
  shared.uPaperPx.value = 1 / (512 * gl.getPixelRatio() * 0.85);
  const opening = new Opening(gl, paperCanvas, { reduced: reducedMotion(), view: () => size });
  // In production a shader is never read back for its log (that check makes every link synchronous).
  gl.debug.checkShaderErrors = process.env.NODE_ENV !== 'production';
  // The scroll's programs compile in parallel where the GPU can, before its first frame: until then the
  // canvas stays hidden over the CSS wall (globals.css .film-canvas), so its first draw never compiles.
  let openingCompiled = false;
  const openingReady = gl.compileAsync(opening.scene, opening.cam)
    .catch(() => undefined)
    .then(() => {
      openingCompiled = true;
    });
  let ink: InkWorld | null = null;
  let path: InkPath | null = null;
  const atmo = atmosphere(1);
  /** The hidden cut guaranteed in time too (path.ts cutVeil, Task 6c): a frame that crosses it is veiled whole, then eased out. */
  const cutHold = createCutHold();
  const setUniforms = (u: number, time: number, dt = 0) => {
    atmosphere(u, atmo);
    filmState.cutVeil = cutVeil(cutHold, u, dt);
    atmo.veil = Math.max(atmo.veil, filmState.cutVeil);
    shared.uTime.value = time;
    shared.uRevealC.value.copy(camera.position);
    shared.uRevealR.value = atmo.revealR;
    shared.uMist.value.set(atmo.mist[0], atmo.mist[1]);
    shared.uFogUp.value.set(atmo.fogUp[0], atmo.fogUp[1], atmo.fogUp[2]);
    shared.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / size.height;
    shared.uRes.value.set(size.width, size.height);
    gl.getDrawingBufferSize(shared.uBuf.value);
    ink?.setAtmosphere(atmo);
  };
  const footPose: CameraPose = { position: [0, 0, 0], target: [0, 0, 0], fov: 50, roll: 0 };
  /** The camera at the foot, as the push into the painting ends (the painting is drawn from it). */
  const toFoot = () => {
    path!.pose(SWAP, layout, footPose);
    camera.aspect = size.width / size.height;
    camera.fov = coverFov(footPose.fov, footPose.cover ?? 1, camera.aspect);
    camera.near = 0.1;
    camera.far = 2000;
    camera.position.fromArray(footPose.position);
    camera.up.set(0, 1, 0);
    camera.lookAt(...footPose.target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    setUniforms(SWAP, 0);
  };
  /** The scroll's painting: the live view at the foot, wider, its brush front at PAINT_R (the hand-over is exact). */
  const paintScroll = () => {
    toFoot();
    paintedFor = `${size.width}x${size.height}`;
    // the verdict (async: the painting read back without a stall) and how it went, on the film's root for a real load
    const painting = opening.paint(scene, camera, PAINT_R);
    // E2E only: a paint is under way (a test can unmount the scene right then), and one that still comes out after
    // the scene was torn down is counted (it went on, on a renderer being disposed: re-review 6a-2, B1)
    if (process.env.NEXT_PUBLIC_E2E === '1') {
      window.dispatchEvent(new Event('film:painting'));
      void painting.then((ok) => {
        if (ok && disposed) window.__filmDeadDraws = (window.__filmDeadDraws ?? 0) + 1;
      });
    }
    return painting.then((ok) => {
      filmState.opening.way = opening.trail;
      gl.domElement.closest('[data-film-canvas]')?.setAttribute('data-paint', opening.trail);
      return ok;
    });
  };
  /** The view the painting was made for: another (a resize, a rotation) paints it again before it shows. */
  let paintedFor = '';
  /** The world is built, compiled and painted: the journey may leave the scroll. */
  let ready = false;
  loadInkAssets((f) => opening.progress(f))
    .then(async (assets) => {
      if (disposed) return;
      const world = await buildInkWorld(assets);
      if (disposed) {
        world.dispose();
        return;
      }
      ink = world;
      path = createInkPath(world.data);
      world.addPlazaClouds(path.above(layout), path.pose(1, layout).target);
      outside.setVenue({ group: world.group, update: (_c, _t, lite) => world.setLite(lite), dispose: () => world.dispose() });
      outside.group.visible = true;
      toFoot();
      // Every program compiled first, in parallel where the GPU can (KHR_parallel_shader_compile), for the
      // painting's target and then for the screen: neither the painting nor the first frame of the world
      // compiles on the main thread.
      await opening.compileFor(scene, camera);
      await precompile();
      // ready means the scroll can be drawn too (its own programs: on a busy GPU they can come in after the world's)
      await openingReady;
      if (disposed) return;
      // the loader is ready only once the painting is verified on the scroll (never on a black one)
      await paintScroll();
      if (disposed) return;
      // and once every object of the world has been drawn once, while the scroll still hangs (warmUp)
      await warmUp();
      if (disposed) return;
      // and once the scroll hangs still: its arrival's sway over before the visitor can push in (review 8, m2)
      await opening.still;
      if (disposed) return;
      ready = true;
      filmState.opening.paintedAt = performance.now();
      filmState.loaded.plaza = true;
      hooks.onLoaded();
    })
    .catch(() => {
      if (!disposed) hooks.onError();
    });

  /**
   * Every object of the world drawn once into the screen's own framebuffer, a few per frame, while the hanging scroll
   * still shows (it is drawn over them the same frame): the GPU builds each object's pipeline at its first draw, and
   * on a cold shader cache (a first visit, ANGLE on Metal) that took ~380 ms in one frame a little after the swap,
   * mid-scroll (Task 6a, B). compileAsync builds the programs, not the pipelines. Resolves once all are drawn.
   */
  let warmQueue: Object3D[] = [];
  let warmDone: (() => void) | null = null;
  const WARM_PER_FRAME = 4;
  /**
   * The warm-up is bounded in time too: one object a frame once a frame runs long (a cold cache on a phone), and done
   * after WARM_MAX_S whatever is left (the rest compiles where it is first seen, as before): `ready` never waits on it
   * longer (re-review 6a-2, R-B1).
   */
  const WARM_MAX_S = 4;
  let warmStarted = 0;
  let monitorSince = false;
  const warmUp = (): Promise<void> => {
    warmQueue = [];
    scene.traverse((o) => {
      const r = o as Object3D & { isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean };
      if (r.isMesh || r.isPoints || r.isLine || r.isSprite) warmQueue.push(o);
    });
    warmStarted = performance.now();
    return new Promise((done) => {
      warmDone = done;
    });
  };
  const warmBatch = (dt: number) => {
    if ((performance.now() - warmStarted) / 1000 > WARM_MAX_S) warmQueue.length = 0;
    const batch = new Set(warmQueue.splice(0, dt > 0.05 ? 1 : WARM_PER_FRAME));
    const overlay = camera.getObjectByName('passage');
    outside.showAll(true);
    build?.showAll(true);
    paper.showAll(true);
    if (overlay) overlay.visible = true;
    // only the batch drawn (and every one of its ancestors shown), whatever its place against the view
    const kept: [Object3D, boolean, boolean][] = [];
    scene.traverse((o) => kept.push([o, o.visible, o.frustumCulled]));
    scene.traverse((o) => {
      const r = o as Object3D & { isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean };
      if (r.isMesh || r.isPoints || r.isLine || r.isSprite) o.visible = batch.has(o);
    });
    for (const o of batch) {
      o.frustumCulled = false;
      for (let a: Object3D | null = o; a; a = a.parent) a.visible = true;
    }
    gl.setRenderTarget(null);
    gl.render(scene, camera);
    for (const [o, visible, culled] of kept) {
      o.visible = visible;
      o.frustumCulled = culled;
    }
    outside.showAll(false);
    build?.showAll(false);
    paper.showAll(false);
    if (overlay) overlay.visible = false;
    if (warmQueue.length === 0 && warmDone) {
      warmDone();
      warmDone = null;
    }
  };

  /** Compiles everything once (shown, out of sight of nothing: the renderer only collects programs), so the hand-off frame never waits for a shader. */
  const precompile = (): Promise<void> => {
    const overlay = camera.getObjectByName('passage');
    outside.showAll(true);
    build?.showAll(true);
    paper.showAll(true);
    if (overlay) overlay.visible = true;
    // Parallel where the GPU can (KHR_parallel_shader_compile); it collects what to compile right away.
    const done = gl.compileAsync(scene, camera).then(() => undefined, () => undefined);
    outside.showAll(false);
    build?.showAll(false);
    paper.showAll(false);
    if (overlay) overlay.visible = false;
    return done;
  };
  const monitor = createPerfMonitor({ threshold: 40, windowMs: 2000 });
  /** The last resort (spec §2, §8b): lite still under 20 fps for ~4 s, the film gives way to the calm page. */
  const rescue = createPerfMonitor({ threshold: 20, windowMs: 4000 });
  /** The stall woken on the plaza (Task 5e): its glow, its brush mark, its noren's swing. */
  const wake = createWake();
  let resumes = filmState.resumes;
  /** The pointer over the built page, -1..1 each way from its centre (the disarm leans toward it). */
  const tilt = { x: 0, y: 0 };
  let fpsTimer = 0;
  /** The view's layout (a rotated phone turns the plaza's camera and the build's page). */
  let layout = initial;
  /** The case the fly build shows, and the one loading. */
  let buildSlug: ProjectSlug = FIRST_CASE;
  let loadingBuild: string | null = null;
  /** The paper page's case and layout (`slug:layout`), once asked for. */
  let paperKey = '';
  /** The camera's fly to a stall or back (FLY_S): where it left from, and how far into it (s). */
  const flyFrom = { position: new Vector3(), target: new Vector3(), fov: 40 };
  /** The velocity a fly carries on from (fly.ts), of the camera and of its look point (per s). */
  const flyV = new Vector3();
  const flyLookV = new Vector3();
  /** The camera as drawn on the last two frames, and what it looked at (a point ahead): its velocity. */
  const seen = { position: new Vector3(), before: new Vector3(), look: new Vector3(), lookBefore: new Vector3(), dt: 0 };
  let seenAt = -1;
  const lookDir = new Vector3();
  /** Where the camera's view meets the ground (eye height), or a point ahead. */
  const lookAhead = (out: Vector3) => {
    camera.getWorldDirection(lookDir);
    const reach = lookDir.y < -0.05 ? (camera.position.y - 1.7) / -lookDir.y : 15;
    return out.copy(camera.position).addScaledVector(lookDir, Math.min(Math.max(reach, 2), 60));
  };
  const flyTo = new Vector3();
  const flyLook = new Vector3();
  /** The pond dive (Task 5f, Task 9): where the camera left from (and how it looked), where the water was struck, its move. */
  const diveFrom = { position: new Vector3(), look: new Vector3(), quaternion: new Quaternion() };
  const diveAt3 = new Vector3();
  const divePath = createDivePath();
  /** How long the lite tier's pixel ratio has waited for a still or veiled frame (s; -1 none due). */
  let dprDue = -1;
  /** The springs p, a story's q and the plaza's pan follow (progress.ts dampSpring), and whether the pan glides. */
  const pSpring = { x: 0, v: 0 };
  const qSpring = { x: 0, v: 0 };
  const panSx = { x: 0, v: 0 };
  const panSz = { x: 0, v: 0 };
  let panGlide = false;
  const panTo = { x: 0, z: 0 };
  /**
   * Task 9: the dive and its way back are two moves, each on its own clock: the dive (diveS, s since the water was
   * struck) and, once it is closed, the swim up from wherever it was (riseR, s into it; from the dive's clock riseFrom).
   */
  let diveMode: 'idle' | 'dive' | 'rise' = 'idle';
  let diveS = 0;
  let riseR = 0;
  let riseFrom = 0;
  const risePath = createRise();
  const riseAt3 = new Vector3();
  const riseBack = new Vector3();
  const riseQ = new Quaternion();
  const breakAt3 = new Vector3();
  const tmpQ = new Quaternion();
  const tmpV = new Vector3();
  const pondCentre = new Vector3(...POND.centre);
  const diveFrame = diveAt(0);
  /** The koi (Task 5f, school.ts): their own minds, stepped every frame. */
  const school = createSchool(13);
  /** How long the pond has been open off the plaza (s). */
  let offPlaza = 0;
  const ray = new Raycaster();
  const ndc = new Vector2();
  const hit = new Vector3();
  const pondPlane = new Plane(new Vector3(0, 1, 0), -POND.centre[1]);
  const forward = new Vector3();
  /** When the fly started (ms, wall clock: a slow frame never stretches it past its second). */
  let flyStart = 0;
  /** Whether the fly under way is into a story (its stall stays woken on the way). */
  let flyingIn = false;
  /** When the fly was asked for (ms): its wall-clock length is reported (filmState.shop.flyMs). */
  let flyBegan = 0;
  /** The story last drawn, and whether its camera was past the glass (in the build's own space). */
  let lastStory: Story | null = null;
  let lastInside = false;
  /** The cut's flash, s left (CUT_FLASH_S down to 0). */
  let cutFlash = 0;
  const facing = { position: [0, 0, 0] as [number, number, number], target: [0, 0, 0] as [number, number, number], fov: 40, roll: 0 };
  /** The fly build's shot: asked for once the plaza is on screen (or a story plays). */
  let shotAsked = false;
  const corner = new Vector3();
  const offset: [number, number] = [0, 0];
  const pan = { x: 0, z: 0 };
  /** When the plaza came up (ms), -1 while not on it. */
  let hubSince = -1;
  /** How far into the arrival's peek (s of frame time, so a janky frame never skips it), -1 when none is playing. */
  let peekAge = -1;
  const fpsBox = new URLSearchParams(location.search).has('fps') ? document.querySelector<HTMLElement>('[data-film-fps]') : null;

  /** The fly build's page for a case and a layout: its shot loaded (once), then the build made, or its page swapped. */
  const askBuild = (flySlug: ProjectSlug, wanted: Layout) => {
    const buildKey = `${flySlug}:${wanted}`;
    // A shot that failed is not asked for again this mount (forgetFailedShots on the next): the story plays without its page.
    if ((build && wanted === build.layout && flySlug === buildSlug) || loadingBuild === buildKey || failedShots.has(buildKey)) return;
    loadingBuild = buildKey;
    loadShot(flySlug, wanted)
      .then((s) => {
        if (filmState.layout !== wanted) return;
        gl.initTexture(s.texture);
        if (build) build.setLayout(wanted, s);
        else {
          build = createBuild(wanted, s);
          scene.add(build.group);
          build.resize(size.height, size.dpr, size.width / size.height);
          build.showAll(true);
          gl.compileAsync(scene, camera).catch(() => undefined);
          build.showAll(false);
          filmState.loaded.build = true;
        }
        buildSlug = flySlug;
        explore.setLayout(wanted);
      })
      .catch(() => undefined)
      .finally(() => {
        if (loadingBuild === buildKey) loadingBuild = null;
      });
  };

  return {
    update(time, rawDt) {
      const dt = Math.min(rawDt, 0.1);

      // The runtime monitor: ~2 s under 40 fps drops to lite (fewer effects, DPR 1).
      if (resumes !== filmState.resumes) {
        resumes = filmState.resumes;
        monitor.resume();
        rescue.resume();
      }
      // (from ready on, with its own warm-up then: the load's and the pipeline warm-up's slow frames are not a trend,
      // and would drop a cold-cache phone to lite on its first visit: re-review 6a-2, R-B1)
      if (ready && !monitorSince) {
        monitorSince = true;
        monitor.resume();
      }
      if (ready) monitor.sample(rawDt * 1000);
      filmState.fps = monitor.fps();
      if (!filmState.lite && !filmState.holdTier && monitor.shouldDowngrade()) {
        filmState.lite = true;
        dprDue = 0;
      }
      // The lighter pixel ratio is a resize of the drawing buffer: a frame of ~100-200 ms. Made where it cannot be
      // seen (Task 6c: it showed as a hitch mid-scroll): the view at rest, or veiled whole at the cut; at most
      // DPR_WAIT_S late.
      if (dprDue >= 0) {
        dprDue += dt;
        const still = pSpring.v === 0 && filmState.p === filmState.target && !filmState.shop.flying && panSx.v === 0 && panSz.v === 0 && (filmState.pond.clock === 0 || filmState.pond.open);
        if (still || atmo.veil >= 0.99 || dprDue > DPR_WAIT_S) {
          dprDue = -1;
          host.setDpr(1);
        }
      }
      // Its own window starts once lite is on and the world is in (a load's long frames are not a trend), with its
      // warm-up: the downgrade's first frames are not one either.
      if (ready && filmState.lite && !filmState.holdTier && !filmState.noRescue) {
        rescue.sample(rawDt * 1000);
        if (rescue.shouldDowngrade()) {
          hooks.onError();
          return;
        }
      }

      // A stall's story: which, and how its site builds (its data).
      const shop = filmState.shop;
      const story = shop.slug ? storyOf(shop.slug) : null;

      // The view's layout: the plaza's camera, and the fly build's page once its shot is in.
      layout = filmState.layout;
      shared.uPhone.value = layout === 'mobile' ? 1 : 0;
      const flySlug = story?.build === 'fly' ? story.slug : FIRST_CASE;
      // Asked for from the plaza's first frame on, or as a fly story starts.
      if (story?.build === 'fly' || shotAsked) askBuild(flySlug, layout);

      // A story that unfolds as paper: its sheet folded blank at once, its print as soon as its shot is in.
      // The layout a story's build is drawn in: the fly build's page as it is (a rotated phone swaps it once its shot is in).
      const storyLayout = build?.layout ?? layout;
      if (story?.build === 'paper') {
        const key = `${story.slug}:${storyLayout}`;
        if (paperKey !== key) {
          paperKey = key;
          const l = storyLayout;
          paper.setBlank(l, filmMedia(story.slug, l).slices);
          paper.showAll(true);
          gl.compileAsync(scene, camera).catch(() => undefined);
          paper.showAll(false);
          loadShot(story.slug, l)
            .then((s) => {
              if (paperKey !== key) return;
              gl.initTexture(s.texture);
              paper.setShot(l, s);
              filmState.loaded.story = story.slug;
            })
            .catch(() => undefined);
        }
      }

      // p, the only damped value: a deep link or the first frame snaps. (Placed from elsewhere, it starts again from
      // rest there.)
      if (filmState.snap) {
        filmState.p = filmState.target;
        filmState.snap = false;
        cutHold.jumped = true;
      }
      if (filmState.p !== pSpring.x) {
        pSpring.x = filmState.p;
        pSpring.v = 0;
      }
      filmState.p = dampSpring(pSpring, filmState.target, P_OMEGA, dt);
      // In a story, its own progress q is the damped one, and the frame is the story's.
      if (story) {
        if (shop.snap) {
          shop.q = shop.target;
          shop.snap = false;
        }
        if (shop.q !== qSpring.x) {
          qSpring.x = shop.q;
          qSpring.v = 0;
        }
        shop.q = dampSpring(qSpring, shop.target, STORY_OMEGA, dt);
        // A fly story waits at the end of its dive (the landing, on the washi) while its page's shot is on its
        // way: its site never pops in mid-build. A shot that failed holds nothing: the story plays without its page.
        shop.held = story.build === 'fly' && !build && !failedShots.has(`${story.slug}:${layout}`) && shop.q > SHOP_STORY.dive[1];
        if (shop.held) shop.q = qSpring.x = SHOP_STORY.dive[1];
        if (shop.held) qSpring.v = 0;
      }
      const frame = story ? shopFrameAt(story.slug, shop.q, storyLayout, filmState.frame) : frameAt(filmState.p, layout, filmState.frame);

      // Inside a build's own space its colour; in the ink world, the washi (its own background quad).
      scene.background = frame.crossed ? BUILD_BG : frame.paper ? PAPER_BG : null;
      // The journey: the hanging scroll until the push is done (or while the world is still loading), then
      // the ink path's camera, a pure function of the journey's progress.
      const journey = !story && !frame.plaza;
      const onScroll = !ready || (journey && frame.seq < SWAP);
      if (journey && path) path.pose(frame.seq, layout, frame.camera);

      // The plaza's first frame on screen: the fly build's shot is asked for from then on (never before it), once the
      // camera has come to rest on it (its upload and its programs' compile are a long frame: never mid-sink, Task 6c),
      // or as a story plays.
      if (ready && !onScroll && (frame.plaza || frame.shop)) {
        if (filmState.plazaAt < 0 && frame.plaza) filmState.plazaAt = performance.now();
        if (!shotAsked && (frame.shop || (pSpring.v === 0 && filmState.p === filmState.target))) {
          shotAsked = true;
          askBuild(story?.build === 'fly' ? story.slug : FIRST_CASE, layout);
        }
      }

      // The plaza's 2D pan: damped toward what the input asked, laid over the frame's camera as the hub comes in.
      const hubState = filmState.hub;
      // (Task 6c, motion audit 3) 1:1 under a dragging finger; let go, it glides on from the velocity it had and decays
      // (hub.ts glideStep: first order, never past its target, inside the bounds); otherwise a spring.
      if (hubState.pan.x !== panSx.x || hubState.pan.z !== panSz.x) {
        panSx.x = hubState.pan.x;
        panSz.x = hubState.pan.z;
        panSx.v = panSz.v = 0;
        panGlide = false;
      }
      if (hubState.dragging) {
        panSx.v = panSz.v = 0;
        panSx.x = hubState.target.x;
        panSz.x = hubState.target.z;
        panGlide = false;
      } else {
        if (hubState.fling) {
          panSx.v = hubState.fling.x;
          panSz.v = hubState.fling.z;
          hubState.fling = null;
          panGlide = true;
        } else if (hubState.target.x !== panTo.x || hubState.target.z !== panTo.z) panGlide = false; // the next input
      }
      panTo.x = hubState.target.x;
      panTo.z = hubState.target.z;
      if (!hubState.dragging) {
        if (panGlide) {
          glideStep(panSx, hubState.target.x, dt);
          glideStep(panSz, hubState.target.z, dt);
          if (panSx.v === 0 && panSz.v === 0) panGlide = false;
        } else {
          dampSpring(panSx, hubState.target.x, PAN_OMEGA, dt);
          dampSpring(panSz, hubState.target.z, PAN_OMEGA, dt);
        }
      }
      hubState.pan.x = panSx.x;
      hubState.pan.z = panSz.x;
      // The arrival's peek: once, if the visitor has not panned yet; any pan ends it.
      if (!hubState.hinted && !hubState.playing && !hubState.panned && hubSince >= 0 && frame.hub >= 0.5 && frame.plaza && filmState.live === null && time - hubSince > PEEK.after) {
        hubState.playing = true;
        peekAge = reducedMotion() ? -1 : 0;
      } else if (peekAge >= 0) peekAge += dt;
      // A pan during the peek never snaps it away: it eases out (~300 ms) under the finger, the pan on top.
      if (hubState.panned && peekAge >= 0) peekAge = -1;
      const peekT = peekAge < 0 ? 1 : peekAge / PEEK.length;
      if (peekT >= 1) peekAge = -1;
      hubState.peek = peekAge >= 0 ? PEEK_SIDE * PEEK.reach[layout] * Math.sin(Math.PI * peekT) ** 2 : damp(hubState.peek, 0, PEEK.release, dt);
      hubState.peekMax = Math.max(hubState.peekMax, Math.abs(hubState.peek));
      if (hubState.playing && peekAge < 0 && hubState.peek === 0) {
        hubState.playing = false;
        hubState.hinted = true;
      }
      // A fly asked for (into a story, or back over the plaza): it leaves from the camera as last drawn. Back
      // from inside a story's build, it leaves from in front of its stall instead (never through its walls),
      // the cut out to there hidden under a short warm flash, as a pass through its opening would be.
      if (shop.fly) {
        flyingIn = shop.fly === 'in';
        flyFrom.position.copy(camera.position);
        flyFrom.fov = camera.fov;
        // What it was looking at: where its view meets the ground (eye height), or a point ahead.
        lookAhead(flyFrom.target);
        // and how both were moving (a fly turned round, a story's end still drifting): carried on (fly.ts)
        carried(seen.position, seen.before, seen.dt, flyV);
        carried(seen.look, seen.lookBefore, seen.dt, flyLookV);
        if (shop.fly === 'out' && lastStory && lastInside) {
          facingPose(lastStory.slot, storyLayout, facing);
          flyFrom.position.fromArray(facing.position);
          flyFrom.target.fromArray(facing.target);
          flyV.set(0, 0, 0);
          flyLookV.set(0, 0, 0);
          cutFlash = reducedMotion() ? 0 : CUT_FLASH_S;
        }
        flyBegan = performance.now();
        // On the scene's own clock (the frames' timestamps, as the velocity it carries was measured), one frame in
        // already: its first frame moves on from the last one drawn, never shows it again.
        flyStart = time - (reducedMotion() ? FLY_S : seen.dt > 0 ? seen.dt : dt);
        shop.fly = null;
        shop.flying = true;
      }
      if (story) {
        lastStory = story;
        lastInside = frame.crossed || frame.paper;
      }
      pan.x = (hubState.pan.x + hubState.peek) * frame.hub;
      pan.z = hubState.pan.z * frame.hub;
      const [panX, panZ] = panOffset(pan, offset);
      applyCamera(camera, frame, layout, size.width / size.height, panX, panZ);
      if (shop.flying) {
        // Eased from where it left to where the frame (and the pan) put it now, on a gentle arc. What it looks
        // at travels on the ground ahead of it, a little earlier than the camera itself: it turns toward where
        // it is going, and never noses into a wall on the way.
        const t = Math.min((time - flyStart) / FLY_S, 1);
        const k = flyEase(t);
        const lift = Math.min(0.12 * flyFrom.position.distanceTo(camera.position), 1.4) * Math.sin(Math.PI * k);
        flyAt(t, k, flyFrom.position, flyV, camera.position, camera.position);
        camera.position.y += lift;
        flyTo.set(frame.camera.target[0] + panX, frame.camera.target[1], frame.camera.target[2] + panZ);
        const tl = Math.min(t * 1.3, 1);
        flyAt(tl, flyEase(tl), flyFrom.target, flyLookV, flyTo, flyLook, FLY_S / 1.3);
        camera.lookAt(flyLook);
        const fov = flyFrom.fov + (camera.fov - flyFrom.fov) * k;
        if (fov !== camera.fov) {
          camera.fov = fov;
          camera.updateProjectionMatrix();
        }
        if (t >= 1) {
          shop.flying = false;
          shop.flyMs = performance.now() - flyBegan;
        }
      }
      // What the camera shows now and showed the frame before: a fly asked for next carries its velocity on.
      seen.before.copy(seen.position);
      seen.lookBefore.copy(seen.look);
      seen.position.copy(camera.position);
      lookAhead(seen.look);
      seen.dt = seenGap(time, seenAt, dt);
      seenAt = time;
      filmState.frameTime = time;
      // The koi pond dive (Task 5b): an ink drop falls into the pond and spreads, the camera sinks after it,
      // through the surface, into the ink-wash under the water (uUnder); surfacing, it rises back to the plaza
      // at the pan it left. With reduced motion there is no scene at all (the calm page cross-fades, pond.ts).
      const pond = filmState.pond;
      const diving = pond.open && frame.hub > 0.5 && !story;
      // Open but off the plaza (it cannot dive there) for half a second: it surfaces, never stranding the page.
      offPlaza = pond.open && !diving ? offPlaza + dt : 0;
      if (offPlaza > 0.5) {
        offPlaza = 0;
        closePond();
      }
      const [cx, cy, cz] = POND.centre;
      // The pointer's point on the water (the koi's food; where a dive strikes it).
      let pointerOnPond: { x: number; z: number } | null = null;
      const pt = filmState.pointer;
      if (pt.active && frame.hub > 0.5 && !story && pond.clock === 0) {
        ray.setFromCamera(ndc.set(pt.x, pt.y), camera);
        if (ray.ray.intersectPlane(pondPlane, hit) && Math.hypot((hit.x - cx) / POND.ra, (hit.z - cz) / POND.rb) < 1.25) pointerOnPond = { x: hit.x, z: hit.z };
      }
      // Task 9: the dive, head first (diveTimeline.ts), from the camera where it was, through where the water was
      // struck (the pointer's point on it, else its middle; kept inside the pond, clear of the stones: entryPoint).
      if (diving && diveMode === 'idle') {
        diveFrom.position.copy(camera.position);
        diveFrom.quaternion.copy(camera.quaternion);
        camera.getWorldDirection(forward);
        diveFrom.look.copy(camera.position).addScaledVector(forward, Math.max(2, (camera.position.y - cy) / Math.max(0.2, -forward.y)));
        const at = pointerOnPond ?? { x: cx, z: cz };
        const e = entryPoint({ x: at.x - cx, z: at.z - cz }, POND.ra, POND.rb, KOI_POND.stones);
        diveAt3.set(cx + e.x, cy, cz + e.z);
        // the koi scatter from where it goes in
        scatter(school, e, reducedMotion());
        prepareDive(divePath, diveFrom.position, diveFrom.look, diveAt3, pondCentre);
        diveMode = 'dive';
        diveS = 0;
      }
      if (diveMode === 'dive') {
        if (diving) diveS = Math.min(DIVE.end, diveS + dt);
        else {
          // closed (Esc, the close, Back) wherever it was: the way back starts from the pose it has, at the speed it
          // carries, and is a swim up (it never runs the dive backwards)
          divePose(diveS, divePath, riseAt3, riseQ);
          divePose(Math.max(0, diveS - 1 / 240), divePath, riseBack, tmpQ);
          riseBack.subVectors(riseAt3, riseBack).multiplyScalar(240);
          // it breaks the surface a little toward the plaza from under where it is (inside the pond)
          tmpV.set(diveFrom.position.x - riseAt3.x, 0, diveFrom.position.z - riseAt3.z).normalize();
          let bx = riseAt3.x - cx + tmpV.x * 0.8, bz = riseAt3.z - cz + tmpV.z * 0.8;
          const be = Math.hypot(bx / POND.ra, bz / POND.rb);
          if (be > 0.75) {
            bx *= 0.75 / be;
            bz *= 0.75 / be;
          }
          breakAt3.set(cx + bx, cy, cz + bz);
          prepareRise(risePath, riseAt3, riseBack, riseQ, cy, breakAt3, diveFrom.position, diveFrom.quaternion);
          riseFrom = diveS;
          riseR = 0;
          diveMode = 'rise';
        }
      }
      if (diveMode === 'rise') {
        riseR += dt;
        if (riseR >= risePath.T) {
          diveMode = 'idle';
          // back on the plaza's own camera (where the swim up ended)
          camera.position.copy(diveFrom.position);
          camera.quaternion.copy(diveFrom.quaternion);
        }
      }
      if (diveMode === 'dive') divePose(diveS, divePath, camera.position, camera.quaternion);
      else if (diveMode === 'rise') risePose(riseR, risePath, camera.position, camera.quaternion);
      pond.clock = diveMode === 'dive' ? diveS : diveMode === 'rise' ? riseFrom * Math.max(0, 1 - riseR / risePath.T) : 0;
      pond.t = pond.clock / DIVE.end;
      const dv = diveAt(diveMode === 'dive' ? diveS : 0, diveFrame);
      const rising = diveMode === 'rise';
      // the way back breaks the surface only if the dive went under (re-review 2, D1): then its ring, drops and bubbles
      const broke = rising && risePath.under;
      const sinceBreak = broke ? riseR - risePath.T1 : -1;
      // Under the pond only in its dive (the climb's foot is far below the plaza's level too: never there), keyed on
      // the camera's side of the surface (the switch hidden by the impact's skin)
      const under = diveMode !== 'idle' && camera.position.y < cy ? 1 : 0;
      ink?.under(under);
      // the water's deep gradient follows the camera's pitch under the water (none at the settled view's own pitch:
      // that view is unchanged), so looking straight down on the way in, the view is the deep, not a level horizon
      if (under) {
        camera.getWorldDirection(forward);
        const pitch = Math.asin(Math.max(-1, Math.min(1, forward.y)));
        shared.uWaterTilt.value = Math.max(-1.5, Math.min(1, (pitch - SETTLED_PITCH) / ((camera.fov * Math.PI) / 180)));
      } else shared.uWaterTilt.value = 0;
      const rise = riseAt(sinceBreak);
      const rm = reducedMotion();
      // the ring: the strike's while diving; the break's once the way back came up through it; a dive closed before
      // going under keeps spreading the strike's own ring, forward (never restarting, never a rewind)
      const ripple = broke ? rise.ripple : rising ? rippleAt(riseFrom + riseR) : diveMode === 'dive' ? dv.ripple : 0;
      const burst = rm ? 0 : rising ? (broke && sinceBreak < 0 ? burstAt(riseR) : 0) : diveMode === 'dive' ? dv.burst : 0;
      const ringAt = broke ? breakAt3 : diveAt3;
      ink?.dive({
        ripple,
        at: [ringAt.x - cx, ringAt.z - cz],
        near: rising ? Math.max(0, 1 - riseR / risePath.T) : diveMode === 'dive' ? dv.near : 0,
        cross: 0,
        burst,
        burstT: rising ? riseR : diveS - DIVE.surface,
        drops: rm || !broke ? 0 : rise.drops,
        dropsT: Math.max(0, sinceBreak),
        shafts: filmState.lite ? 0 : 1,
        settled: rising ? (broke ? Math.max(0, 1 - riseR / risePath.T1) : 0) : Math.min(1, Math.max(0, dv.sink)),
      });
      // for checks: what the bubbles are drawn with
      pond.bubbles.burst = burst;
      pond.bubbles.drops = rm || !broke ? 0 : rise.drops;
      pond.ripple = ripple;
      // the crossing seen head-on (Impact.ts): going in, and coming up from below
      const impactT = diveMode === 'dive' ? diveS - DIVE.surface : broke ? sinceBreak : -1;
      impact.update(impactT, broke, time, camera);
      // for checks: whether the crossing's impact is on the view
      pond.impact = impactT > IMPACT_SPAN[0] && impactT < IMPACT_SPAN[1];
      // The koi (school.ts): their own minds; the food is the lit stall's side of the pond, else the pointer on it.
      const litStall = filmState.hub.lit >= 0 ? HUB.find((x) => x.index === filmState.hub.lit) : undefined;
      const aim = koiAim(POND_SHAPE, litStall && filmState.hub.glow > 0.3 ? litStall : null, pointerOnPond);
      // the school lives only while the pond can be seen (the plaza, its dive): no stepping or upload elsewhere
      if (frame.hub > 0.01 || pond.clock > 0) {
        stepSchool(school, Math.min(dt, 0.1), aim.w > 0.5 && pond.clock === 0 ? { x: aim.x, z: aim.z } : null, reducedMotion());
        ink?.koi(school.fish);
        // for checks: the fish feeding, and where they are on average (pond-relative)
        let n = 0, fx = 0, fz = 0;
        const where = pond.school.fish;
        school.fish.forEach((f, i) => {
          where[i * 2] = f.x;
          where[i * 2 + 1] = f.z;
        });
        for (const f of school.fish)
          if (f.mood === 'feed') {
            n++;
            fx += f.x;
            fz += f.z;
          }
        pond.school.feeding = n;
        pond.school.x = n ? fx / n : 0;
        pond.school.z = n ? fz / n : 0;
      }
      const html = document.documentElement;
      const pondState = pond.open ? (diveMode === 'dive' && dv.content ? 'open' : 'diving') : diveMode !== 'idle' ? 'surfacing' : '';
      if ((html.dataset.pond ?? '') !== pondState) {
        if (pondState) html.dataset.pond = pondState;
        else delete html.dataset.pond;
      }
      camera.updateMatrixWorld();
      camera.position.toArray(filmState.eye);
      camera.quaternion.toArray(filmState.view.quaternion);
      filmState.view.fov = camera.fov;
      // Scrolled past the end of a story (its way out played): back to the plaza.
      // (at 0.985 of the drawn q: the camera still drifting out, never a still half second before it goes: motion audit 8)
      if (story && !shop.returning && !shop.flying && shop.q >= 0.985 && shop.target >= 0.999) requestReturn();

      // On the plaza: each slot's front on screen (the tap, the hover, the overlay).
      if (frame.hub > 0) {
        for (let i = 0; i < FRONTS.length; i++) {
          const q = hubState.quads[i];
          let depth = 0;
          for (let c = 0; c < 4; c++) {
            corner.copy(FRONTS[i][c]);
            depth += corner.distanceTo(camera.position) / 4;
            corner.project(camera);
            q.pts[2 * c] = ((corner.x + 1) / 2) * size.width;
            q.pts[2 * c + 1] = ((1 - corner.y) / 2) * size.height;
            if (corner.z > 1) depth = -1e9;
          }
          q.depth = depth > 0 ? depth : -1;
        }
        // and the pond's outline (a tap there dives)
        const pts = filmState.pond.pts;
        pts.length = 0;
        let behind = false;
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          corner.set(POND.centre[0] + Math.cos(a) * POND.ra * 0.92, 0, POND.centre[2] + Math.sin(a) * POND.rb * 0.92).project(camera);
          if (corner.z > 1) behind = true;
          pts.push(((corner.x + 1) / 2) * size.width, ((1 - corner.y) / 2) * size.height);
        }
        if (behind) pts.length = 0;
      } else {
        for (const q of hubState.quads) q.depth = -1;
        filmState.pond.pts.length = 0;
      }
      // (only once the film is ready: on a deep link to the plaza the peek played behind the loader, unseen)
      if (frame.hub < 0.5 || !ready) hubSince = -1;
      // (on the scene's clock, as the peek runs: Task 6d, item 21)
      else if (hubSince < 0) hubSince = time;
      if (cutFlash > 0) {
        // As strong as the film's own crossings at its start (≥ 0.9), so the cut never shows.
        frame.passage = Math.max(frame.passage, 0.95 * Math.pow(cutFlash / CUT_FLASH_S, 1.5));
        cutFlash = Math.max(cutFlash - dt, 0);
      }
      dive.update(frame, time, camera, filmState.lite);

      // The disarm: interaction state, damped on the scene's clock (never story state).
      const target = disarmTarget({ hover: filmState.hover, held: filmState.hold, explore: frame.explore });
      const first = frame.exploreCase === 0;
      // Not explorable (or the site is open): 0, so a reverse scroll into the build is exact; it is reset only where
      // its gate already hides it (disarmShown), so it eases back with the scroll, never snapping (motion audit 9).
      filmState.disarm = filmState.live || frame.explore < DISARM_GATE[0] ? 0 : dampDisarm(filmState.disarm, target, dt);
      const rect = filmState.pageRect;
      const pointer = filmState.pointer;
      if (rect.width > 0 && pointer.active) {
        const px = ((pointer.x + 1) / 2) * size.width;
        const py = ((1 - pointer.y) / 2) * size.height;
        tilt.x = Math.max(-1, Math.min(1, (px - rect.x - rect.width / 2) / (rect.width / 2)));
        tilt.y = Math.max(-1, Math.min(1, (py - rect.y - rect.height / 2) / (rect.height / 2)));
      }
      // The disarm parts the fly build's page into its layers; on the paper page it lifts the flaps.
      const disarm = filmState.disarm * disarmShown(frame.explore);
      build?.update(frame, time, camera, filmState.lite, first ? disarm : 0, tilt);
      paper.update(frame, first ? 0 : disarm, time);
      outside.update(frame, time, camera, filmState.lite, story?.slot ?? null);
      explore.update(frame, time, filmState.hover, disarm, camera, size, filmState.pageRect);

      // The build's HUD: where its labels point, then the labels themselves (a DOM overlay).
      const hudDisarm = first ? disarm : 0;
      let hud = hudDisarm > 0.001;
      for (let i = 0; i < frame.hud.length; i++) hud ||= frame.hud[i] > 0;
      if (hud && build) build.anchors(camera, size, filmState.hudAnchors);
      else filmState.hudAnchors.fill(Number.NaN);
      applyHud(frame, hudDisarm, storyLayout, size, filmState.hudAnchors);

      // The chrome follows the frame (written only when it changes), and the plaza's overlay its fronts.
      applyChrome(frame);
      applyHubOverlay(frame.hub);

      // Draw: the hanging scroll (pushed into as the journey starts), or the world through the camera.
      if (onScroll) {
        // A resize or a rotation since the painting was made: paint it again for this view before it shows.
        // (a repaint that throws or rejects ends the film like any other failure: Task 6d, item 16)
        if (ready && paintedFor !== `${size.width}x${size.height}`)
          paintScroll().catch(() => {
            if (!disposed) hooks.onError();
          });
        // the world's objects drawn once each before the scroll can be left (warmUp); the scroll drawn over them
        if (warmDone) warmBatch(rawDt);
        if (openingCompiled) {
          opening.render(ready ? frame.seq / SWAP : 0, dt, path ? path.handover(layout) * SWAP : 0);
          if (gl.domElement.style.visibility) gl.domElement.style.visibility = '';
        }
      }
      else {
        // The cursor in ink (spec §8h): brush lines take more ink near the pointer or finger, and on the plaza
        // the stall under it sways its noren and lights its lantern (eased in and out).
        const pt = filmState.pointer;
        if (pt.active) shared.uPointer.value.set(((pt.x + 1) / 2) * shared.uBuf.value.x, ((pt.y + 1) / 2) * shared.uBuf.value.y);
        else shared.uPointer.value.set(-1e5, -1e5);
        shared.uPointerR.value = 140 * size.dpr;
        const hub = filmState.hub;
        // the stall woken (Task 5e, wake.ts): the keyboard's focus on its key, else the cursor or finger over it
        // (review 5e, M2: a tap or a key that flies keeps its stall woken while the camera flies to it; the finger lifting
        // never cuts the wake short)
        const chosen = story && shop.flying && flyingIn ? (HUB.find((x) => x.slug === story.slug)?.index ?? -1) : -1;
        const want = frame.hub > 0.5 && !story ? (hub.focus >= 0 ? hub.focus : hub.hover) : chosen;
        wakeStep(wake, want, dt, reducedMotion());
        hub.lit = wake.lit;
        hub.glow = wake.glow;
        hub.draw = wake.draw;
        const litSlot = hub.lit >= 0 ? HUB.find((x) => x.index === hub.lit) : undefined;
        ink?.light(litSlot ? { x: litSlot.x, z: litSlot.z, rotY: litSlot.rotY } : null, wake);
        // the pond woken (Task 5e): it ripples while hovered or its key has the focus
        const pondWant = frame.hub > 0.5 && !story && hub.pond ? 1 : 0;
        shared.uPondWake.value = reducedMotion() ? pondWant : damp(shared.uPondWake.value, pondWant, pondWant ? 14 : 9, dt);
        // E2E only (inlined away in the deploy build): what of the world is drawn, and a held clock.
        const check = process.env.NEXT_PUBLIC_E2E === '1' ? filmState.inkCheck : null;
        if (check) ink?.show(check);
        setUniforms(story || frame.plaza ? 1 : frame.seq, check && check.time >= 0 ? check.time : time, dt);
        gl.render(scene, camera);
        if (gl.domElement.style.visibility) gl.domElement.style.visibility = '';
      }
      filmState.onScroll = onScroll;
      filmState.opening.open = opening.open;
      filmState.opening.sway = opening.sway;
      filmState.opening.load = opening.load;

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
      size.dpr = dpr;
      build?.resize(height, dpr, width / height);
      opening.resize();
    },
    dispose() {
      disposed = true;
      opening.dispose();
      paperTex.dispose();
      scene.remove(outside.group, paper.group, explore.mesh, camera);
      if (build) {
        scene.remove(build.group);
        build.dispose();
      }
      dive.dispose();
      impact.dispose();
      paper.dispose();
      explore.dispose();
      outside.dispose();
    },
  };
}

export interface FilmSceneProps {
  tier: LiveTier;
  active: boolean;
  onReady: () => void;
  onError: () => void;
}

/** The tier's pixel ratio for this screen (the lite tier, or a downgrade, draws at 1). */
function dprFor(tier: LiveTier): number {
  if (filmState.lite) return 1;
  const [min, max] = TIER_SETTINGS[tier].dpr;
  return Math.min(Math.max(min, window.devicePixelRatio || 1), max);
}

/**
 * The film's canvas (Film.tsx mounts it lazily): one WebGLRenderer, one frame loop on the document timeline
 * and a ResizeObserver; the world (createWorld) draws itself each frame (the hanging scroll's scene, or the
 * world's). `active` false stops the loop (hidden tab). No React renderer in between (review 4d, M3).
 */
export default function FilmScene(props: FilmSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  /** Applies new props to the running scene (the loop on or off, the tier's pixel ratio). */
  const applyRef = useRef<((p: FilmSceneProps) => void) | null>(null);

  useEffect(() => {
    propsRef.current = props;
    applyRef.current?.(props);
  });

  // The loop starts drawing again (tab shown, film back in view): the perf monitor warms up anew.
  const { active } = props;
  useEffect(() => {
    if (active) filmState.resumes++;
  }, [active]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // A fresh canvas per mount (StrictMode mounts twice: each gets its own context, released on unmount).
    const canvas = document.createElement('canvas');
    // Hidden until the scene draws its first frame (the CSS wall shows until then).
    canvas.style.cssText = 'display:block;width:100%;height:100%;visibility:hidden';
    host.append(canvas);
    filmState.canvas = true;
    filmState.chrome.canvas = host.closest<HTMLElement>('[data-film-canvas]');
    // The ink world is all real time (spec §8i): this canvas is the film from the first frame (the hanging scroll).
    filmState.glShown = true;
    filmState.chrome.canvas?.setAttribute('data-shown', '');
    let failed = false;
    const fail = () => {
      if (failed) return;
      failed = true;
      stop();
      propsRef.current.onError();
    };
    // A lost GL context leaves a frozen frame: hand the page back to the calm version.
    canvas.addEventListener('webglcontextlost', fail);

    let gl: WebGLRenderer | null = null;
    let deadRenderer = false;
    try {
      gl = new WebGLRenderer({ canvas, antialias: TIER_SETTINGS[propsRef.current.tier].antialias, alpha: false, powerPreference: 'high-performance' });
      gl.outputColorSpace = SRGBColorSpace;
      gl.toneMapping = NeutralToneMapping;
      // E2E only (inlined away in the deploy build): draws issued on this renderer after it was torn down are counted
      // (window.__filmDeadDraws), so a test can see a paint that went on after an unmount (re-review 6a-2, B1).
      if (process.env.NEXT_PUBLIC_E2E === '1') {
        const r = gl;
        const render = r.render.bind(r);
        r.render = (...a: Parameters<typeof render>) => {
          if (deadRenderer) window.__filmDeadDraws = (window.__filmDeadDraws ?? 0) + 1;
          return render(...a);
        };
      }
    } catch {
      gl = null;
    }
    const scene = new Scene();
    const camera = new PerspectiveCamera(45, 1, 0.1, 20000);
    camera.position.set(0, 2, 20);
    camera.lookAt(0, 0, 0);
    const size = { width: 0, height: 0, dpr: 1 };
    let world: World | null = null;
    let readyFrame = 0;

    /** Sizes the drawing buffer, the camera and the world to the host (CSS px) at the tier's pixel ratio. */
    const resize = (dpr = dprFor(propsRef.current.tier)) => {
      if (!gl || size.width === 0) return;
      size.dpr = dpr;
      gl.setPixelRatio(dpr);
      gl.setSize(size.width, size.height, false);
      camera.aspect = size.width / size.height;
      camera.updateProjectionMatrix();
      world?.resize(size.width, size.height, dpr);
    };

    /* the frame loop: on the document timeline (the rAF timestamps, vsync-aligned), so every damp is even */
    let frame = 0;
    let running = false;
    let last = -1;
    let start = -1;
    let stepped = -1;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const now = document.timeline?.currentTime;
      const t = typeof now === 'number' ? now : performance.now();
      let dt = last >= 0 ? Math.min((t - last) / 1000, 0.1) : 1 / 60;
      last = t;
      if (start < 0) start = t;
      let time = (t - start) / 1000;
      // E2E only (inlined away in the deploy build): the scene's clock in fixed steps, whatever the frames' lengths
      // under load (Task 6d, item 21)
      if (process.env.NEXT_PUBLIC_E2E === '1') {
        const step = window.__filmStep;
        if (step) {
          stepped = stepped < 0 ? time : stepped + step;
          time = stepped;
          dt = step;
        } else stepped = -1;
      }
      try {
        // E2E only (inlined away in the deploy build): a thrown frame, the scene's failure path.
        if (process.env.NEXT_PUBLIC_E2E === '1' && window.__filmThrow) throw new Error('E2E: a thrown frame');
        world?.update(time, dt);
      } catch {
        fail();
      }
    };
    function stop() {
      running = false;
      cancelAnimationFrame(frame);
    }
    const setActive = (on: boolean) => {
      if (on && !running && !failed) {
        running = true;
        last = -1;
        frame = requestAnimationFrame(tick);
      } else if (!on && running) stop();
    };
    let tier = propsRef.current.tier;
    applyRef.current = (p) => {
      setActive(p.active);
      if (p.tier !== tier) {
        tier = p.tier;
        resize();
      }
    };

    /** The world, made once the host has a size: the hanging scroll shows while the ink world loads. */
    const build = () => {
      if (world || !gl || failed) return;
      try {
        world = createWorld(
          filmState.layout,
          {
            scene,
            gl,
            camera,
            setDpr: (dpr) => resize(dpr),
          },
          {
            // Ready on the next frame: the first one drawn with the world in.
            onLoaded: () => (readyFrame = requestAnimationFrame(() => !failed && propsRef.current.onReady())),
            onError: fail,
          },
        );
        world.resize(size.width, size.height, size.dpr);
      } catch {
        fail();
      }
    };

    const measure = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      size.width = rect.width;
      size.height = rect.height;
      resize();
      build();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    // A pixel ratio change alone (the window moved to another screen) resizes nothing: listen for it too.
    let dprQuery: MediaQueryList | null = null;
    const onDpr = () => {
      dprQuery?.removeEventListener('change', onDpr);
      resize();
      dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      dprQuery.addEventListener('change', onDpr);
    };
    if (typeof matchMedia === 'function') {
      dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      dprQuery.addEventListener('change', onDpr);
    }
    if (!gl) fail();
    else {
      measure();
      setActive(propsRef.current.active);
    }

    return () => {
      applyRef.current = null;
      stop();
      cancelAnimationFrame(readyFrame);
      canvas.removeEventListener('webglcontextlost', fail);
      observer.disconnect();
      dprQuery?.removeEventListener('change', onDpr);
      filmState.canvas = false;
      filmState.glShown = false;
      filmState.chrome.canvas?.removeAttribute('data-shown');
      filmState.chrome.canvas = null;
      world?.dispose();
      world = null;
      deadRenderer = true;
      if (gl) {
        gl.renderLists.dispose();
        gl.dispose();
        // the context is given back at once, not when the canvas is collected
        gl.forceContextLoss();
      }
      canvas.remove();
      forgetFailedShots();
      // The scene gone (a failure, an unmount) with the pond open: it surfaces, nothing left inert.
      if (filmState.pond.open) closePond();
    };
  }, []);

  return <div ref={hostRef} style={{ width: '100%', height: '100%' }} />;
}
